import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "obsidian";
import manifest from "../manifest.json";

vi.mock("@/logging", () => ({
	logger: { debug() {}, info() {}, warn() {}, error() {} },
}));

vi.mock("obsidian", async () => ({
	...(await import("obsidian-test-kit/stub")),
	PluginSettingTab: class {
		update() {}
	},
}));
vi.mock("@/components/FloatingBar", () => ({
	FloatingBar: class {
		show() {}
		hide() {}
		remove() {}
		setStatus() {}
	},
}));
vi.mock("@/components/WaveformVisualizer", () => ({
	WaveformVisualizer: class {
		start() {}
		stop() {}
	},
}));

const { default: AuralitePlugin } = await import("../src/main");
const { AIManager } = await import("../src/ai");
const { OpenAIClient } = await import("../src/openai");
const { RecordingSession } = await import("../src/RecordingSession");

function pluginWithData(data: object | null) {
	const plugin = new AuralitePlugin(new App(), manifest);
	plugin.loadData = async () => data;
	return plugin;
}

const originalDevices = navigator.mediaDevices;
afterEach(() => {
	Object.assign(navigator, { mediaDevices: originalDevices });
	Reflect.deleteProperty(globalThis, "MediaRecorder");
	Reflect.deleteProperty(globalThis, "AudioContext");
});

async function setupMicrophoneAndRibbon() {
	const plugin = pluginWithData({
		OPENAI_API_KEY: "test",
		TELEMETRY_ENABLED: false,
	});
	const domHandlers = new Map<string, Array<(event?: unknown) => void>>();
	vi.spyOn(plugin, "registerDomEvent").mockImplementation(((
		_el: unknown,
		event: string,
		handler: (e?: unknown) => void,
	) => {
		const list = domHandlers.get(event) ?? [];
		list.push(handler);
		domHandlers.set(event, list);
	}) as typeof plugin.registerDomEvent);

	await plugin.onload();

	const tracks = [{ stop: vi.fn(() => {}) }];
	const stream = { getTracks: () => tracks };
	Object.assign(navigator, {
		mediaDevices: { getUserMedia: vi.fn(async () => stream) },
	});
	Object.assign(globalThis, {
		MediaRecorder: class extends EventTarget {
			state = "inactive";
			start() {
				this.state = "recording";
			}
			stop() {
				this.state = "inactive";
			}
		},
		AudioContext: class {
			createMediaStreamSource() {
				return { connect() {} };
			}
			createAnalyser() {
				return {};
			}
			close() {}
		},
	});

	const dispatchRibbon = (event: string, payload?: unknown) => {
		for (const handler of domHandlers.get(event) ?? []) {
			handler(payload);
		}
	};

	return { plugin, dispatchRibbon };
}

describe("RecordingSession isolation and abort propagation", () => {
	test("overlapping sessions own independent AbortControllers and aborting one does not affect the other", async () => {
		const plugin = pluginWithData({
			OPENAI_API_KEY: "test",
			TELEMETRY_ENABLED: false,
		});
		await plugin.onload();
		const ai = new AIManager(
			plugin,
			["none"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);

		const pendingCalls: Array<{
			signal: AbortSignal;
			resolve: (response: Response) => void;
			reject: (error: unknown) => void;
		}> = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			const signal = init?.signal as AbortSignal;
			return new Promise<Response>((resolve, reject) => {
				if (signal.aborted) {
					reject(signal.reason);
					return;
				}
				signal.addEventListener(
					"abort",
					() =>
						reject(signal.reason ?? new DOMException("Aborted", "AbortError")),
					{ once: true },
				);
				pendingCalls.push({ signal, resolve, reject });
			});
		});

		const sessionA = new RecordingSession("session-a");
		const sessionB = new RecordingSession("session-b");

		const runA = ai.run("first command", {}, sessionA);
		const runB = ai.run("second command", {}, sessionB);

		expect(pendingCalls).toHaveLength(2);
		expect(pendingCalls[0].signal).toBe(sessionA.signal);
		expect(pendingCalls[1].signal).toBe(sessionB.signal);
		expect(pendingCalls[0].signal).not.toBe(pendingCalls[1].signal);

		sessionA.abort();
		await expect(runA).rejects.toMatchObject({ name: "AbortError" });
		expect(sessionB.aborted).toBe(false);

		pendingCalls[1].resolve(
			Response.json({
				choices: [
					{
						message: {
							content: JSON.stringify({
								action: "none",
								necessaryContexts: [],
							}),
						},
					},
				],
			}),
		);
		await expect(runB).resolves.toBeUndefined();
	});

	test("executeAction and run propagate AbortError without swallowing it into completion events", async () => {
		const plugin = pluginWithData({
			OPENAI_API_KEY: "test",
			TELEMETRY_ENABLED: false,
		});
		await plugin.onload();
		const ai = new AIManager(
			plugin,
			["create-note"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);

		const session = new RecordingSession("session-abort-action");
		const completed = vi.fn();
		const processingComplete = vi.fn();
		ai.on("actionExecutionComplete", completed);
		ai.on("processingComplete", processingComplete);

		let callCount = 0;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			callCount++;
			if (callCount === 1) {
				return Response.json({
					choices: [
						{
							message: {
								content: JSON.stringify({
									action: "create-note",
									necessaryContexts: [],
								}),
							},
						},
					],
				});
			}
			const signal = init?.signal as AbortSignal;
			expect(signal).toBe(session.signal);
			return new Promise<Response>((_resolve, reject) => {
				signal.addEventListener(
					"abort",
					() =>
						reject(signal.reason ?? new DOMException("Aborted", "AbortError")),
					{ once: true },
				);
				session.abort();
			});
		});

		await expect(ai.run("create a note", {}, session)).rejects.toMatchObject({
			name: "AbortError",
		});
		expect(completed).not.toHaveBeenCalled();
		expect(processingComplete).not.toHaveBeenCalled();
	});
});

describe("Ribbon push-to-talk mouseleave handling", () => {
	test("ribbon mouseleave and mouseup do not stop a hotkey-triggered recording", async () => {
		const { plugin, dispatchRibbon } = await setupMicrophoneAndRibbon();

		plugin.toggleTranscribe();
		await Promise.resolve();
		const transcribeTask = plugin.getCurrentTask();
		expect(transcribeTask?.status).toBe("started");

		dispatchRibbon("mouseleave");
		dispatchRibbon("mouseup");

		expect(plugin.getCurrentTask()).toBe(transcribeTask);
		expect(transcribeTask?.status).toBe("started");

		plugin.cancelOngoingOperation();

		plugin.toggleAssistant();
		await Promise.resolve();
		const assistantTask = plugin.getCurrentTask();
		expect(assistantTask?.status).toBe("started");

		dispatchRibbon("mouseleave");
		expect(plugin.getCurrentTask()).toBe(assistantTask);
		expect(assistantTask?.status).toBe("started");

		plugin.cancelOngoingOperation();
	});

	test("ribbon mousedown starts push-to-talk and mouseleave stops only that push-to-talk task", async () => {
		const { plugin, dispatchRibbon } = await setupMicrophoneAndRibbon();

		dispatchRibbon("mousedown", { button: 0 });
		await Promise.resolve();
		const pttTask = plugin.getCurrentTask();
		expect(pttTask?.status).toBe("started");

		dispatchRibbon("mouseleave");
		expect(pttTask?.status).toBe("stopped");

		// A new hotkey task started afterward is unaffected by subsequent ribbon mouseleave
		plugin.toggleTranscribe();
		await Promise.resolve();
		const hotkeyTask = plugin.getCurrentTask();
		expect(hotkeyTask?.status).toBe("started");

		dispatchRibbon("mouseleave");
		expect(hotkeyTask?.status).toBe("started");

		plugin.cancelOngoingOperation();
	});
});
