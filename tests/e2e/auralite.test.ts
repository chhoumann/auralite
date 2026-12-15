import { unlink } from "node:fs/promises";
import {
	createPluginHarness,
	resolveObsidianEnvOptions,
} from "obsidian-e2e/vitest";
import { expect, onTestFinished, test } from "vitest";

const env = resolveObsidianEnvOptions();
if (!env.expectedVaultPath || !process.env["OBSIDIAN_E2E_OBSIDIAN_HOME"])
	throw new Error("Start the isolated obsidian-e2e instance first");

const context = createPluginHarness({
	...env,
	pluginId: "auralite",
	beforeDataRestore: async (obsidian) => {
		await obsidian.dev.evalJson("window.auraliteTest?.restore() ?? true");
	},
	symlinkArtifacts: ["manifest.json", "main.js", "styles.css"],
	reload: { readyCommandId: "auralite:auralite-transcribe" },
})("auralite");

async function loadData(data: object | null) {
	const { plugin } = context();
	// Disable before seeding because Auralite flushes telemetry on unload.
	await plugin.disable();
	// Writing via the harness snapshots data.json for automatic restoration.
	await plugin.data().write(data ?? {});
	if (!data) await unlink(await plugin.dataPath());
	await plugin.reload({ waitUntilReady: true });
}

test("loading legacy data.json replaces retiring models on disk and in memory", async () => {
	const { obsidian, plugin } = context();
	const legacy = {
		OPENAI_MODEL: "gpt-4.1",
		TRANSCRIPTION_MODEL: "whisper-1",
		actionModels: { edit: "gpt-4o-mini", write: "o3", custom: "custom-model" },
		OPENAI_API_KEY: "test-key",
		SILENCE_DURATION: 3100,
		TELEMETRY_ENABLED: false,
		telemetryData: [{ timestamp: "2026-01-15T00:00:00Z", model: "gpt-4o" }],
	};
	await loadData(legacy);
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.settings.OPENAI_API_KEY",
		),
	).toBe("test-key");
	const expected = {
		...legacy,
		OPENAI_MODEL: "gpt-6-luna",
		TRANSCRIPTION_MODEL: "gpt-transcribe",
		actionModels: {
			edit: "gpt-6-luna",
			write: "gpt-6-luna",
			custom: "custom-model",
		},
	};
	expect(
		await plugin.data().read(),
		"retiring IDs remain in data.json after reload",
	).toEqual(expected);
	expect(
		await obsidian.dev.evalJson("app.plugins.plugins.auralite.settings"),
	).toMatchObject(expected);
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test("first run without a data file registers commands and asks for a key", async () => {
	const { obsidian } = context();
	await loadData(null);
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.settings.OPENAI_API_KEY",
		),
	).toBe("");
	await obsidian.command("auralite:auralite-transcribe").run();
	await obsidian.waitForNotice("Set an OpenAI API key in Auralite settings");
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test("settings display supported models and persist the template path across reload", async () => {
	const { obsidian, plugin } = context();
	await loadData({ TELEMETRY_ENABLED: false });
	const view = await obsidian.dev.evalJson(`(() => {
		app.setting.open();
		app.setting.openTabById("auralite");
		try {
			const tab = app.setting.pluginTabs.find(t => t.id === "auralite").containerEl;
			const input = tab.querySelector('input[placeholder="path/to/template.md"]');
			input.value = "Templates/Meeting.md";
			input.dispatchEvent(new Event("input", {bubbles:true}));
			return {
				masked: !!tab.querySelector('input[type="password"]'),
				models: Array.from(tab.querySelectorAll(".auralite-settings-section:nth-child(2) .setting-item-control"), el => el.textContent)
			};
		} finally { app.setting.close(); }
	})()`);
	expect(view).toEqual({
		masked: true,
		models: ["gpt-6-luna", "gpt-transcribe"],
	});
	await plugin.waitForData<{ DEFAULT_NOTE_TEMPLATE_PATH: string }>(
		(data) => data.DEFAULT_NOTE_TEMPLATE_PATH === "Templates/Meeting.md",
	);
	await plugin.reload({ waitUntilReady: true });
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.settings.DEFAULT_NOTE_TEMPLATE_PATH",
		),
	).toBe("Templates/Meeting.md");
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

async function startRecording(action: "cancel" | "write" | "edit") {
	const { obsidian } = context();
	await loadData({ OPENAI_API_KEY: "test", TELEMETRY_ENABLED: false });
	// Supply a real Chromium audio track, without accessing a physical microphone.
	await obsidian.dev.evalJson(`(() => {
		const action = "${action}";
		const audio = new AudioContext();
		const destination = audio.createMediaStreamDestination();
		const oscillator = audio.createOscillator();
		oscillator.connect(destination);
		oscillator.start();
		const {stream} = destination;
		const originalFetch = window.fetch;
		const getUserMedia = navigator.mediaDevices.getUserMedia;
		const requests = [];
		window.auraliteTest = {
			track: stream.getAudioTracks()[0], requests,
			restore() {
				app.workspace.detachLeavesOfType("auralite-diff-review-view");
				window.fetch = originalFetch;
				navigator.mediaDevices.getUserMedia = getUserMedia;
				stream.getTracks().forEach(t => t.stop());
				audio.close();
				delete window.auraliteTest;
			}
		};
		navigator.mediaDevices.getUserMedia = async () => stream;
		window.fetch = async (url, init) => {
			if (url === "https://api.openai.com/v1/audio/transcriptions") {
				requests.push(init.body.get("model"));
				return Response.json({text: action + " the note"});
			}
			if (url !== "https://api.openai.com/v1/chat/completions") throw new Error("Unexpected request");
			const body = JSON.parse(init.body);
			requests.push(body.model);
			if (body.prediction) throw new Error("Unexpected prediction");
			if (body.stream) {
				const frames = ["Streamed ", "text"].map(content =>
					"data: " + JSON.stringify({choices:[{delta:{content}}]}) + "\\n\\n");
				return new Response(frames.join("") + "data: [DONE]\\n\\n", {headers:{"Content-Type":"text/event-stream"}});
			}
			const content = body.response_format
				? JSON.stringify({action, necessaryContexts: []})
				: "<updated_content>Edited text</updated_content>";
			return Response.json({choices:[{message:{content}}]});
		};
		return true;
	})()`);
	const command = obsidian.command(
		action === "cancel"
			? "auralite:auralite-transcribe"
			: "auralite:toggle-ai-assistant-listening",
	);
	await command.run();
	await obsidian.waitFor(() =>
		obsidian.dev.evalJson<boolean>(
			'!!document.querySelector(".auralite-floating-bar-container.visible")',
		),
	);
	expect(
		await obsidian.dev.evalJson("window.auraliteTest.track.readyState"),
	).toBe("live");
	return command;
}

test("cancelling a recording ends its audio track and removes the floating bar", async () => {
	const { obsidian } = context();
	await startRecording("cancel");
	await obsidian.command("auralite:cancel-ongoing-operation").run();
	expect(
		await obsidian.dev.evalJson(`({
		state:window.auraliteTest.track.readyState, requests:window.auraliteTest.requests,
		busy:app.plugins.plugins.auralite.isBusy(), bar:!!document.querySelector(".auralite-floating-bar-container")
	})`),
	).toEqual({ state: "ended", requests: [], busy: false, bar: false });
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test.each(["write", "edit"] as const)(
	"assistant %s uses HTTP completions in the active note",
	async (action) => {
		const { obsidian, sandbox } = context();
		const note = action + ".md";
		const path = sandbox.path(note);
		await sandbox.write(note, action === "write" ? "" : "Original text", {
			waitForContent: true,
		});
		// Close each note before sandbox deletion can reopen a deleted history entry.
		await obsidian.open({ path, newTab: true });
		await obsidian.waitForActiveFile(path);
		onTestFinished(() => obsidian.command("workspace:close").run());
		const toggle = await startRecording(action);
		await toggle.run();
		if (action === "write") {
			await sandbox.waitForContent(note, (text) => text === "Streamed text");
		} else {
			await obsidian.waitFor(() =>
				obsidian.dev.evalJson<boolean>(
					'!!document.querySelector(".auralite-diff-actions .mod-cta")',
				),
			);
			expect(
				await obsidian.dev.evalJson(
					'!!document.querySelector(".auralite-floating-bar-container.visible")',
				),
				"recording status obscures the diff during review",
			).toBe(false);
			expect(await sandbox.read(note)).toBe("Original text");
			expect(
				await obsidian.dev.evalJson(
					`Array.from(document.querySelectorAll(".auralite-diff-review .cm-content"), el=>el.textContent)`,
				),
			).toEqual(["Original text", "Edited text"]);
			await obsidian.dev.evalJson(
				'document.querySelector(".auralite-diff-actions .mod-cta").click()',
			);
			await sandbox.waitForContent(note, (text) => text === "Edited text");
		}
		expect(await obsidian.dev.evalJson("window.auraliteTest.requests")).toEqual(
			["gpt-transcribe", "gpt-6-luna", "gpt-6-luna"],
		);
		expect(await obsidian.dev.runtimeErrors()).toEqual([]);
	},
);
