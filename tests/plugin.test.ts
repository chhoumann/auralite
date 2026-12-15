import { afterEach, expect, vi, test } from "vitest";
import { EventEmitter } from "node:events";
import type { App, PluginManifest } from "obsidian";

vi.mock("@/logging", () => ({
	logger: { debug() {}, info() {}, warn() {}, error() {} },
}));

vi.mock("obsidian", async () => ({
	...(await import("obsidian-test-kit/stub")),
	// The kit requires a DOM for PluginSettingTab and does not export Events.
	PluginSettingTab: class {},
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

function pluginWithData(data: object | null) {
	const plugin = new AuralitePlugin(
		{ workspace: {} } as App,
		{} as PluginManifest,
	);
	plugin.loadData = async () => data;
	return plugin;
}

test("first run registers settings without an OpenAI API key", async () => {
	const plugin = pluginWithData(null);
	const addSettingTab = vi.fn(() => {});
	plugin.addSettingTab = addSettingTab;
	await plugin.onload();
	expect(addSettingTab).toHaveBeenCalledTimes(1);
});

const originalDevices = navigator.mediaDevices;
afterEach(() => {
	Object.assign(navigator, { mediaDevices: originalDevices });
	Reflect.deleteProperty(globalThis, "MediaRecorder");
	Reflect.deleteProperty(globalThis, "AudioContext");
});

async function microphone() {
	const plugin = pluginWithData({ OPENAI_API_KEY: "test" });
	await plugin.onload();
	const tracks = [{ stop: vi.fn(() => {}) }, { stop: vi.fn(() => {}) }];
	const stream = { getTracks: () => tracks };
	const getUserMedia = vi.fn(async () => stream);
	Object.assign(navigator, { mediaDevices: { getUserMedia } });
	const close = vi.fn(() => {});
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
	await Promise.resolve();
	expect(plugin.getCurrentTask()?.status).toBe("started");
	plugin.cancelOngoingOperation();
	expect(plugin.isBusy()).toBe(false);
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
	await Promise.resolve();
	for (const track of tracks)
		expect(
			track.stop,
			"Late stream left microphone active",
		).toHaveBeenCalledTimes(1);
});

test.each([
	"gpt-4o",
	"gpt-4o-mini",
	"gpt-4.1",
	"gpt-4.1-mini",
	"gpt-4.1-nano",
	"o4-mini",
	"o3",
	"o3-mini",
	"o1",
	"o1-mini",
	"gpt-4o-2024-08-06",
])(
	"persists retired chat model %s in global and action selections as Luna",
	async (model) => {
		const data = {
			OPENAI_MODEL: model,
			actionModels: { write: model, edit: "custom" },
			OPENAI_API_KEY: "key",
			unknown: 42,
		};
		const plugin = pluginWithData(data);
		const save = vi.spyOn(plugin, "saveData");
		await plugin.loadSettings();
		expect(plugin.settings.OPENAI_MODEL, "legacy global model survived").toBe(
			"gpt-6-luna",
		);
		expect(save).toHaveBeenCalledExactlyOnceWith({
			...data,
			OPENAI_MODEL: "gpt-6-luna",
			actionModels: { write: "gpt-6-luna", edit: "custom" },
		});
	},
);

test.each([
	"whisper-1",
	"gpt-4o-transcribe",
	"gpt-4o-mini-transcribe",
	"gpt-4o-mini-transcribe-2025-12-15",
])("persists retiring transcription model %s on its own", async (model) => {
	const plugin = pluginWithData({ TRANSCRIPTION_MODEL: model });
	const save = vi.spyOn(plugin, "saveData");
	await plugin.loadSettings();
	expect(
		plugin.settings.TRANSCRIPTION_MODEL,
		"retiring transcription model survived",
	).toBe("gpt-transcribe");
	expect(save).toHaveBeenCalledExactlyOnceWith({
		TRANSCRIPTION_MODEL: "gpt-transcribe",
	});
});

test("an action model alone triggers a single migration across reloads", async () => {
	const plugin = pluginWithData({ actionModels: { write: "gpt-4.1-mini" } });
	const save = vi.spyOn(plugin, "saveData").mockImplementation(async (data) => {
		plugin.loadData = async () => data;
	});
	await plugin.loadSettings();
	await plugin.loadSettings();
	expect(save).toHaveBeenCalledExactlyOnceWith({
		actionModels: { write: "gpt-6-luna" },
	});
});

test("a failed migration write still loads usable models", async () => {
	const plugin = pluginWithData({ OPENAI_MODEL: "gpt-4o" });
	vi.spyOn(plugin, "saveData").mockRejectedValue(new Error("read only"));
	await plugin.onload();
	expect(plugin.settings.OPENAI_MODEL).toBe("gpt-6-luna");
});

test.each([
	null,
	{ OPENAI_MODEL: "gpt-6-luna", TRANSCRIPTION_MODEL: "gpt-transcribe" },
	{ OPENAI_MODEL: "custom", TRANSCRIPTION_MODEL: "custom-stt" },
])("does not rewrite unaffected settings %j", async (data) => {
	const plugin = pluginWithData(data);
	const save = vi.spyOn(plugin, "saveData");
	await plugin.loadSettings();
	expect(save).not.toHaveBeenCalled();
	expect(plugin.settings).toMatchObject(data ?? {});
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
	await Promise.resolve();
	expect(plugin.isBusy()).toBe(false);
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
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(structuredReply(note));
	expect(
		await ai.createStructuredChatCompletion(
			CreateNoteAction.inputSchema,
			[{ role: "user", content: "new note" }],
			"custom-model",
		),
	).toEqual(note);
	const payload = JSON.parse(String(http.mock.calls[0][1]?.body));
	expect(payload.model).toBe("custom-model");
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
	vi.spyOn(globalThis, "fetch").mockResolvedValue(structuredReply(value));
	await expect(
		ai.createStructuredChatCompletion(CreateNoteAction.inputSchema, []),
	).rejects.toThrow();
});

test("migrated edit requests never send unsupported predictions", async () => {
	const plugin = pluginWithData({
		OPENAI_API_KEY: "test",
		actionModels: { edit: "gpt-4.1" },
		USE_EDIT_MODE_BY_DEFAULT: true,
	});
	await plugin.onload();
	const ai = new AIManager(
		plugin,
		["edit"],
		new OpenAIClient(() => plugin.settings.OPENAI_API_KEY),
		plugin.contextBuilder,
	);
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(structuredReply(note));
	await ai.createOpenAIChatCompletion([], ai.getModelForAction("edit"));
	expect(JSON.parse(String(http.mock.calls[0][1]?.body))).toEqual({
		model: "gpt-6-luna",
		messages: [],
	});
});
