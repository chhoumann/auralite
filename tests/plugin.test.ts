import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { App, PluginManifest } from "obsidian";

Object.assign(globalThis, { __IS_DEV__: false });
mock.module("@/logging", () => ({
	logger: { debug() {}, info() {}, warn() {}, error() {} },
}));

mock.module("obsidian", () => ({
	Plugin: class {
		app = { workspace: {} };
		manifest = { id: "auralite", name: "Auralite" };
		loadData() {
			return null;
		}
		addRibbonIcon() {}
		addCommand() {}
		registerDomEvent() {}
		registerEvent() {}
		addSettingTab() {}
	},
	Events: class {
		private emitter = new EventEmitter();
		on(event: string, listener: (...args: unknown[]) => void) {
			this.emitter.on(event, listener);
			return { event, listener };
		}
		offref(ref: { event: string; listener: (...args: unknown[]) => void }) {
			this.emitter.off(ref.event, ref.listener);
		}
		trigger(event: string, ...args: unknown[]) {
			this.emitter.emit(event, ...args);
		}
	},
	PluginSettingTab: class {},
	Modal: class {},
	ItemView: class {},
	MarkdownView: class {},
	Notice: class {},
	TFile: class {},
	Setting: class {},
	MarkdownRenderer: {},
	setIcon() {},
}));
mock.module("@/components/FloatingBar", () => ({
	FloatingBar: class {
		show() {}
		hide() {}
		remove() {}
		setStatus() {}
	},
}));
mock.module("@/components/WaveformVisualizer", () => ({
	WaveformVisualizer: class {
		start() {}
		stop() {}
	},
}));

const { default: AuralitePlugin } = await import("../src/main");

function pluginWithData(data: object | null) {
	const plugin = new AuralitePlugin({} as App, {} as PluginManifest);
	plugin.loadData = async () => data;
	return plugin;
}

test("first run registers settings without an OpenAI API key", async () => {
	const plugin = pluginWithData(null);
	const addSettingTab = mock(() => {});
	plugin.addSettingTab = addSettingTab;
	await plugin.onload();
	expect(addSettingTab).toHaveBeenCalledTimes(1);
});

const originalDevices = navigator.mediaDevices;
afterEach(() => {
	mock.restore();
	Object.assign(navigator, { mediaDevices: originalDevices });
	Reflect.deleteProperty(globalThis, "MediaRecorder");
	Reflect.deleteProperty(globalThis, "AudioContext");
});

async function microphone() {
	const plugin = pluginWithData({ OPENAI_API_KEY: "test" });
	await plugin.onload();
	const tracks = [{ stop: mock(() => {}) }, { stop: mock(() => {}) }];
	const stream = { getTracks: () => tracks };
	const getUserMedia = mock(async () => stream);
	Object.assign(navigator, { mediaDevices: { getUserMedia } });
	const close = mock(() => {});
	Object.assign(globalThis, {
		MediaRecorder: class extends EventTarget {
			state = "inactive";
			constructor(readonly stream: MediaStream) {
				super();
			}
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
			close = close;
		},
	});
	return { plugin, tracks, stream, getUserMedia, close };
}

test("cancelling Transcribe stops every microphone track and closes the audio context", async () => {
	const { plugin, tracks, close } = await microphone();
	plugin.toggleTranscribe();
	await Bun.sleep(0);
	expect(plugin.getCurrentTask()?.status).toBe("started");
	plugin.cancelOngoingOperation();
	expect(plugin.isBusy()).toBeFalse();
	for (const track of tracks)
		expect(
			track.stop,
			"Transcribe leaked a microphone track",
		).toHaveBeenCalledTimes(1);
	expect(close).toHaveBeenCalledTimes(1);
});

test("cancelling during permission prompt releases a late microphone stream", async () => {
	const { plugin, tracks, stream, getUserMedia } = await microphone();
	const permission = Promise.withResolvers<typeof stream>();
	getUserMedia.mockReturnValueOnce(permission.promise);
	plugin.toggleTranscribe();
	plugin.cancelOngoingOperation();
	permission.resolve(stream);
	await Bun.sleep(0);
	for (const track of tracks)
		expect(
			track.stop,
			"Late stream left microphone active",
		).toHaveBeenCalledTimes(1);
});

test("retired global and per-action chat models migrate while valid selections survive", async () => {
	const plugin = pluginWithData({
		OPENAI_MODEL: "o3",
		TRANSCRIPTION_MODEL: "whisper-1",
		actionModels: { write: "gpt-4.1-nano", edit: "gpt-4o-mini" },
	});
	await plugin.loadSettings();
	expect<string>(plugin.settings.OPENAI_MODEL, "retired global model").toBe(
		"gpt-6-luna",
	);
	expect<Record<string, string> | undefined>(
		plugin.settings.actionModels,
	).toEqual({ write: "gpt-6-luna", edit: "gpt-4o-mini" });
	expect(plugin.settings.TRANSCRIPTION_MODEL).toBe("whisper-1");
});

test("failed recorder construction releases tracks and clears the active task", async () => {
	const { plugin, tracks } = await microphone();
	Object.assign(globalThis, {
		MediaRecorder: class {
			constructor() {
				throw new Error("unsupported");
			}
		},
	});
	plugin.toggleTranscribe();
	await Bun.sleep(0);
	expect(plugin.isBusy()).toBeFalse();
	for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

const { AIManager } = await import("../src/ai");
const { OpenAIClient } = await import("../src/openai");
const { CreateNoteAction } = await import("../src/actions/CreateNoteAction");

async function assistant() {
	const plugin = pluginWithData({
		OPENAI_API_KEY: "test",
		TELEMETRY_ENABLED: false,
	});
	await plugin.onload();
	return new AIManager(
		plugin,
		["create-note"],
		new OpenAIClient(() => plugin.settings.OPENAI_API_KEY),
		plugin.contextBuilder,
	);
}

const note = {
	noteName: "Plan",
	content: null,
	paneType: "tab" as const,
	direction: null,
	mode: null,
	focus: false,
};
function structuredReply(value: unknown) {
	return Response.json({
		choices: [{ message: { content: JSON.stringify(value) } }],
	});
}

test("structured requests keep strict output schema, descriptions, nullable fields and model override", async () => {
	const ai = await assistant();
	const http = spyOn(globalThis, "fetch").mockResolvedValue(
		structuredReply(note),
	);
	expect(
		await ai.createStructuredChatCompletion(
			CreateNoteAction.inputSchema,
			[{ role: "user", content: "new note" }],
			"gpt-4o",
		),
	).toEqual(note);
	const payload = JSON.parse(String(http.mock.calls[0][1]?.body));
	expect(payload.model).toBe("gpt-4o");
	expect(payload.response_format).toMatchObject({
		type: "json_schema",
		json_schema: {
			name: "response",
			strict: true,
			schema: {
				type: "object",
				additionalProperties: false,
				required: Object.keys(note),
				properties: {
					noteName: {
						type: "string",
						description: expect.stringContaining("filename"),
					},
					content: { type: ["string", "null"] },
				},
			},
		},
	});
});

test.each([
	{ ...note, paneType: "wrong" },
	{ ...note, extra: "unexpected" },
	{ ...note, noteName: 42 },
	{ noteName: "missing fields" },
])("invalid structured model output is rejected locally %j", async (value) => {
	const ai = await assistant();
	spyOn(globalThis, "fetch").mockResolvedValue(structuredReply(value));
	await expect(
		ai.createStructuredChatCompletion(CreateNoteAction.inputSchema, []),
	).rejects.toThrow();
});

test("prediction is only sent for models that support it", async () => {
	const ai = await assistant();
	const http = spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(structuredReply(note))
		.mockResolvedValueOnce(structuredReply(note));
	await ai.createOpenAIChatCompletion([], "before");
	await ai.createOpenAIChatCompletion([], "before", "gpt-4.1");
	expect(JSON.parse(String(http.mock.calls[0][1]?.body))).not.toHaveProperty(
		"prediction",
	);
	expect(JSON.parse(String(http.mock.calls[1][1]?.body)).prediction).toEqual({
		type: "content",
		content: "before",
	});
});
