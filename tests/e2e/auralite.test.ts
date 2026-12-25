import { unlink } from "node:fs/promises";
import {
	createPluginHarness,
	resolveObsidianEnvOptions,
} from "obsidian-e2e/vitest";
import { expect, onTestFinished, test } from "vitest";

const env = resolveObsidianEnvOptions();
if (!env.expectedVaultPath || !process.env["OBSIDIAN_E2E_OBSIDIAN_HOME"])
	throw new Error("Start the isolated obsidian-e2e instance first");

// Obsidian does not await asynchronous unload saves. Suppress the outgoing
// instance's telemetry flush before replacing or restoring its data.json.
const suppressFlush = "app.plugins.plugins.auralite?.toggleTelemetry(false)";

const context = createPluginHarness({
	...env,
	pluginId: "auralite",
	beforeDataRestore: async (obsidian) => {
		await obsidian.dev.evalJson(
			`window.auraliteTest?.restore(); ${suppressFlush}`,
		);
	},
	symlinkArtifacts: ["manifest.json", "main.js", "styles.css"],
	reload: { readyCommandId: "auralite:auralite-transcribe" },
})("auralite");

async function loadData(data: object | null) {
	const { obsidian, plugin } = context();
	await obsidian.dev.evalJson(suppressFlush);
	await plugin.disable();
	// Writing via the harness snapshots data.json for automatic restoration.
	await plugin.data().write(data ?? {});
	if (!data) await unlink(await plugin.dataPath());
	await plugin.reload({ waitUntilReady: true });
}

test("migrates the OpenAI key out of data.json into a verified Obsidian secret", async () => {
	const { obsidian, plugin } = context();
	await loadData({ OPENAI_API_KEY: "test", TELEMETRY_ENABLED: false });
	expect(
		await plugin.data().read(),
		"plaintext OpenAI key remained in data.json",
	).toEqual({
		OPENAI_SECRET_ID: "auralite-openai-api-key",
		TELEMETRY_ENABLED: false,
	});
	expect(
		await obsidian.dev.evalJson(
			'app.secretStorage.getSecret("auralite-openai-api-key") === "test"',
		),
	).toBe(true);
});

test("a failed secret write keeps the key through a settings save and reload", async () => {
	const { obsidian, plugin } = context();
	await obsidian.dev.evalJson(`(() => {
		const storage = app.secretStorage;
		const original = storage.setSecret;
		window.auraliteTest = {restore() {
			storage.setSecret = original;
			delete window.auraliteTest;
		}};
		storage.setSecret = () => { throw new Error("storage unavailable") };
	})()`);
	const data = { OPENAI_API_KEY: "unmigrated", TELEMETRY_ENABLED: false };
	await loadData(data);
	expect(await plugin.data().read()).toEqual(data);
	await obsidian.dev.evalJsonAsync(
		"app.plugins.plugins.auralite.saveSettings()",
	);
	await plugin.reload({ waitUntilReady: true });
	expect(await plugin.data().read()).toMatchObject(data);
	expect(
		JSON.parse((await obsidian.exec("auralite:status")).stdout).configured,
	).toBe(false);
});

test("usage statistics label legacy estimates and show saved prices consistently", async () => {
	const { obsidian } = context();
	const entry = {
		timestamp: "2026-01-15T00:00:00Z",
		operation: "action_write",
		promptTokens: 1000,
		completionTokens: 500,
		totalTokens: 1500,
	};
	await loadData({
		TELEMETRY_ENABLED: false,
		telemetryData: [
			{
				...entry,
				model: "gpt-4.1-2025-04-14",
				isStreaming: true,
				estimatedCost: 0.007,
			},
			{ ...entry, model: "gpt-6-luna", completionTokens: 0, totalTokens: 1000 },
			{
				...entry,
				model: "gpt-transcribe",
				operation: "transcription",
				promptTokens: 0,
				totalTokens: 500,
			},
		],
	});
	onTestFinished(async () => {
		await obsidian.dev.evalJson(`
			document.querySelector(".auralite-telemetry")?.closest(".modal-container").querySelector(".modal-bg").click();
			app.setting.close();
		`);
	});
	const costs = await obsidian.dev.evalJson(`(() => {
		app.setting.open();
		app.setting.openTabById("auralite");
		const tab = app.setting.pluginTabs.find(t => t.id === "auralite").containerEl;
		Array.from(tab.querySelectorAll("button")).find(b => b.textContent === "View").click();
		const modal = document.querySelector(".auralite-telemetry");
		return ["summary", "models", "recent"].map(section =>
			Array.from(modal.querySelectorAll(".telemetry-" + section + " td:last-child"))
				.map(cell => cell.innerText.replace(/\\s+/g, " ")).filter(text => text.startsWith("$"))
		);
	})()`);
	const both = "Estimated tokens · Fallback rates";
	expect(
		costs,
		"costs must retain saved amounts and label only uncertain rows",
	).toEqual([
		[`$0.0101 ${both}`],
		[`$0.0070 ${both}`, "$0.0001", "$0.0030 Estimated tokens"],
		["$0.003000 Estimated tokens", "$0.000100", `$0.007000 ${both}`],
	]);
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test("clearing usage requires confirmation and persists with tracking disabled", async () => {
	const { obsidian, plugin } = context();
	const legacy = {
		TELEMETRY_ENABLED: false,
		telemetryData: [{ timestamp: "2026-01-15T00:00:00Z" }],
	};
	await loadData(legacy);
	onTestFinished(async () => {
		await obsidian.dev.evalJson("app.setting.close()");
	});
	const result = await obsidian.dev.evalJson(`(() => {
		app.setting.open();
		app.setting.openTabById("auralite");
		const tab = app.setting.pluginTabs.find(t => t.id === "auralite").containerEl;
		Array.from(tab.querySelectorAll("button")).find(b => /^clear data$/i.test(b.textContent)).click();
		return document.querySelectorAll(".modal").length;
	})()`);
	expect(result, "clear data did not open a confirmation modal").toBe(2);
	await obsidian.dev.evalJson(
		'document.querySelector(".modal .mod-cancel").click()',
	);
	expect(await plugin.data().read()).toEqual(legacy);
	await obsidian.dev.evalJson(`
		document.querySelector(".mod-settings .mod-destructive").click();
		document.querySelector(".modal .mod-destructive.mod-cta").click();
	`);
	await plugin.waitForData<{ telemetryData: unknown[] }>(
		(data) => data.telemetryData.length === 0,
	);
});

test("silence duration accepts long pauses and persists milliseconds", async () => {
	const { obsidian, plugin } = context();
	await loadData({ SILENCE_DETECTION_ENABLED: true, TELEMETRY_ENABLED: false });
	onTestFinished(async () => {
		await obsidian.dev.evalJson("app.setting.close()");
	});
	const applied = await obsidian.dev.evalJson(`(() => {
		app.setting.open();
		app.setting.openTabById("auralite");
		const tab = app.setting.pluginTabs.find(t => t.id === "auralite").containerEl;
		const row = Array.from(tab.querySelectorAll(".setting-item")).find(el =>
			el.querySelector(".setting-item-name")?.textContent === "Silence duration (seconds)");
		const input = row.querySelector("input");
		return ["15.125", "", "-1", "0", "NaN"].map(value => {
			input.value = value;
			input.dispatchEvent(new Event("input"));
			input.dispatchEvent(new Event("change"));
			return app.plugins.plugins.auralite.silenceDetection.silenceDuration;
		});
	})()`);
	expect(applied).toEqual([15125, 15125, 15125, 15125, 15125]);
	await plugin.waitForData<{ SILENCE_DURATION: number }>(
		(data) => data.SILENCE_DURATION === 15125,
	);
	await obsidian.dev.evalJson("app.setting.close()");
	await plugin.reload({ waitUntilReady: true });
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.silenceDetection.silenceDuration",
		),
	).toBe(15125);
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test("loading legacy data.json replaces retiring models on disk and in memory", async () => {
	const { obsidian, plugin } = context();
	const legacy = {
		OPENAI_MODEL: "gpt-4.1",
		TRANSCRIPTION_MODEL: "whisper-1",
		actionModels: { edit: "gpt-4o-mini", write: "o3", custom: "custom-model" },
		SILENCE_DURATION: 3100,
		TELEMETRY_ENABLED: false,
		telemetryData: [{ timestamp: "2026-01-15T00:00:00Z", model: "gpt-4o" }],
	};
	await loadData({ ...legacy, openAiApiKey: "test" });
	const expected = {
		...legacy,
		OPENAI_SECRET_ID: "auralite-openai-api-key",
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
	const status = await obsidian.exec("auralite:status");
	expect(JSON.parse(status.stdout)).toEqual({
		configured: false,
		busy: false,
		model: "gpt-6-luna",
		transcriptionModel: "gpt-transcribe",
		actionModels: {},
	});
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.settings.OPENAI_SECRET_ID",
		),
	).toBe("");
	await obsidian.command("auralite:auralite-transcribe").run();
	await obsidian.waitForNotice("Set an OpenAI API key in Auralite settings");
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

test("settings link a native secret and persist the template path across reload", async () => {
	const { obsidian, plugin } = context();
	await loadData({ TELEMETRY_ENABLED: false });
	onTestFinished(async () => {
		await obsidian.dev.evalJson("app.setting.close()");
	});
	const view = await obsidian.dev.evalJson(`(() => {
		app.secretStorage.setSecret("auralite-test-link","fixture-key");
		app.setting.open();
		app.setting.openTabById("auralite");
		const tab = app.setting.pluginTabs.find(t => t.id === "auralite").containerEl;
		const input = tab.querySelector('input[placeholder="path/to/template.md"]');
		input.value = "Templates/Meeting.md";
		input.dispatchEvent(new Event("input", {bubbles:true}));
		tab.querySelector(".setting-group button").click();
		return {
			plaintextInput: !!tab.querySelector('input[type="password"]'),
			models: Array.from(tab.querySelectorAll(".setting-item-value"), el => el.textContent)
		};
	})()`);
	expect(view).toEqual({
		plaintextInput: false,
		models: ["gpt-6-luna", "gpt-transcribe"],
	});
	await plugin.waitForData<{ DEFAULT_NOTE_TEMPLATE_PATH: string }>(
		(data) => data.DEFAULT_NOTE_TEMPLATE_PATH === "Templates/Meeting.md",
	);
	await obsidian.dev.evalJson(`
		Array.from(document.querySelectorAll(".mod-secret .suggestion-title")).find(el=>el.textContent==="auralite-test-link").click();
		document.querySelector(".mod-secret .mod-cta").click();
		app.setting.close();
	`);
	await plugin.waitForData<{ OPENAI_SECRET_ID: string }>(
		(data) => data.OPENAI_SECRET_ID === "auralite-test-link",
	);
	expect(JSON.stringify(await plugin.data().read())).not.toContain(
		"fixture-key",
	);
	await plugin.reload({ waitUntilReady: true });
	expect(
		JSON.parse((await obsidian.exec("auralite:status")).stdout).configured,
	).toBe(true);
	expect(
		await obsidian.dev.evalJson(
			"app.plugins.plugins.auralite.settings.DEFAULT_NOTE_TEMPLATE_PATH",
		),
	).toBe("Templates/Meeting.md");
	expect(await obsidian.dev.runtimeErrors()).toEqual([]);
});

async function startRecording(action: "cancel" | "write" | "edit") {
	const { obsidian, plugin } = context();
	await loadData({ OPENAI_API_KEY: "test", TELEMETRY_ENABLED: false });
	expect(await plugin.data().read()).not.toHaveProperty("OPENAI_API_KEY");
	await plugin.reload({ waitUntilReady: true });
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
			if (init.headers.get("Authorization") !== "Bearer test") throw new Error("OpenAI did not receive the migrated key");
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
	expect(
		JSON.parse((await obsidian.exec("auralite:status")).stdout),
	).toMatchObject({ configured: true, busy: true });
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
		await sandbox.writeNote({
			path: note,
			body: action === "write" ? "" : "Original text",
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
