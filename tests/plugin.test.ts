import { afterEach, expect, vi, test } from "vitest";
import { EventEmitter } from "node:events";
import { App, type CliHandler, TExternalFile } from "obsidian";
import manifest from "../manifest.json";

vi.mock("@/logging", () => ({
	logger: { debug() {}, info() {}, warn() {}, error() {} },
}));

vi.mock("obsidian", async () => ({
	...(await import("obsidian-test-kit/stub")),
	TExternalFile: class
		extends (await import("obsidian-test-kit/stub")).TFile {},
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
	const plugin = new AuralitePlugin(new App(), manifest);
	plugin.loadData = async () => data;
	const secrets = new Map<string, string>();
	Object.assign(plugin.app, {
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, value: string) => secrets.set(id, value),
			listSecrets: () => [...secrets.keys()],
		},
	});
	return plugin;
}

test("first run registers settings without an OpenAI API key", async () => {
	const plugin = pluginWithData(null);
	const addSettingTab = vi.fn(() => {});
	plugin.addSettingTab = addSettingTab;
	await plugin.onload();
	expect(addSettingTab).toHaveBeenCalledTimes(1);
});

test.each(["OPENAI_API_KEY", "openAiApiKey"])(
	"moves %s into secret storage before saving settings",
	async (field) => {
		const plugin = pluginWithData({ [field]: "legacy-key", unknown: 42 });
		const store = plugin.app.secretStorage;
		const write = vi.spyOn(store, "setSecret");
		const read = vi.spyOn(store, "getSecret");
		const save = vi.spyOn(plugin, "saveData");
		await plugin.onload();
		expect(
			save,
			"plaintext key was not migrated",
		).toHaveBeenCalledExactlyOnceWith({
			OPENAI_SECRET_ID: "auralite-openai-api-key",
			unknown: 42,
		});
		expect(write).toHaveBeenCalledBefore(read);
		expect(read).toHaveBeenCalledBefore(save);
		expect(plugin.settings).not.toHaveProperty(field);
		expect(store.getSecret("auralite-openai-api-key")).toBe("legacy-key");
	},
);

test.each(["missing", "throw", "mismatch"])(
	"keeps plaintext through model migration and unload if secret storage fails (%s)",
	async (mode) => {
		const plugin = pluginWithData({
			OPENAI_API_KEY: "legacy-key",
			OPENAI_MODEL: "gpt-4o",
		});
		if (mode === "missing") Reflect.deleteProperty(plugin.app, "secretStorage");
		else
			vi.spyOn(plugin.app.secretStorage, "setSecret").mockImplementation(() => {
				if (mode === "throw") throw new Error("storage failed");
			});
		const save = vi.spyOn(plugin, "saveData");
		await plugin.onload();
		await plugin.onunload();
		expect(save).toHaveBeenCalledTimes(2);
		for (const [data] of save.mock.calls) {
			expect(data).toMatchObject({
				OPENAI_API_KEY: "legacy-key",
				OPENAI_MODEL: "gpt-6-luna",
			});
		}
	},
);

test("retries after a settings write failure without overwriting an existing secret", async () => {
	const plugin = pluginWithData({ OPENAI_API_KEY: "legacy-key" });
	const store = plugin.app.secretStorage;
	store.setSecret("auralite-openai-api-key", "another-key");
	const save = vi
		.spyOn(plugin, "saveData")
		.mockRejectedValueOnce(new Error("read only"));
	await plugin.loadSettings();
	await plugin.loadSettings();
	expect(store.getSecret("auralite-openai-api-key")).toBe("another-key");
	expect(store.listSecrets()).toHaveLength(2);
	expect(save).toHaveBeenLastCalledWith({
		OPENAI_SECRET_ID: "auralite-openai-api-key-2",
	});
});

test("CLI reports live availability and models without exposing credentials", async () => {
	const plugin = pluginWithData({
		OPENAI_API_KEY: "legacy-key",
		actionModels: { edit: "custom" },
	});
	const register = vi.fn<typeof plugin.registerCliHandler>();
	plugin.registerCliHandler = register;
	await plugin.onload();
	expect(register).toHaveBeenCalledWith(
		"auralite:status",
		expect.any(String),
		null,
		expect.any(Function),
	);
	const status: CliHandler = register.mock.calls[0][3];
	expect(JSON.parse(await status({}))).toEqual({
		configured: true,
		busy: false,
		model: "gpt-6-luna",
		transcriptionModel: "gpt-transcribe",
		actionModels: { edit: "custom" },
	});
	vi.spyOn(plugin.app.secretStorage, "getSecret").mockImplementation(() => {
		throw new Error("storage failed");
	});
	expect(JSON.parse(await status({})).configured).toBe(false);
});

test("external notes are excluded before reading any editor context", async () => {
	const plugin = pluginWithData(null);
	await plugin.onload();
	const file = Object.create(TExternalFile.prototype);
	const cachedRead = vi.fn(async () => "outside the vault");
	Object.assign(plugin.app, {
		workspace: { getActiveFile: () => file, getActiveViewOfType: () => null },
		vault: { cachedRead },
	});
	await expect(
		plugin.contextBuilder.captureEditorState(),
		"external note context was captured",
	).rejects.toThrow("vault");
	expect(cachedRead).not.toHaveBeenCalled();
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
		new OpenAIClient(() => plugin.getOpenAIKey()),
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

test("OpenAI uses the migrated secret and picks up key rotation without reloading", async () => {
	const plugin = pluginWithData({ OPENAI_API_KEY: "original-key" });
	await plugin.onload();
	const client = new OpenAIClient(() => plugin.getOpenAIKey());
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(async () => structuredReply(note));
	const request = {
		model: "test",
		messages: [],
		signal: new AbortController().signal,
	};
	await client.complete(request);
	plugin.app.secretStorage.setSecret("auralite-openai-api-key", "rotated-key");
	await client.complete(request);
	expect(
		http.mock.calls.map(([, init]) =>
			new Headers(init?.headers).get("Authorization"),
		),
	).toEqual(["Bearer original-key", "Bearer rotated-key"]);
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
		new OpenAIClient(() => plugin.getOpenAIKey()),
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
