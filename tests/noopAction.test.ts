import { describe, expect, test, vi } from "vitest";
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

const { default: AuralitePlugin } = await import("../src/main");
const { AIManager } = await import("../src/ai");
const { OpenAIClient } = await import("../src/openai");
const { NoopAction } = await import("../src/actions/NoopAction");
const { RecordingSession } = await import("../src/RecordingSession");
const { telemetry } = await import("../src/telemetry");

describe("NoopAction short-circuit", () => {
	test("NoopAction never calls OpenAIClient or fetch when executed directly", async () => {
		const plugin = new AuralitePlugin(new App(), manifest);
		plugin.loadData = async () => ({
			OPENAI_API_KEY: "test",
			TELEMETRY_ENABLED: true,
		});
		await plugin.onload();
		telemetry.clearTokenUsage();

		const oai = new OpenAIClient(() => plugin.getOpenAIKey());
		const completeSpy = vi.spyOn(oai, "complete");
		const streamSpy = vi.spyOn(oai, "stream");
		const transcribeSpy = vi.spyOn(oai, "transcribe");
		const fetchSpy = vi.spyOn(globalThis, "fetch");

		const ai = new AIManager(plugin, ["none"], oai, plugin.contextBuilder);
		const session = new RecordingSession("noop-direct");
		const context = plugin.contextBuilder.build(
			ai,
			new Map<string, unknown>([["userInput", "never mind"]]),
			{},
			session,
		);

		const noop = new NoopAction();
		await noop.execute(context);
		await plugin.actionManager.executeAction("none", context);

		expect(completeSpy).not.toHaveBeenCalled();
		expect(streamSpy).not.toHaveBeenCalled();
		expect(transcribeSpy).not.toHaveBeenCalled();
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(telemetry.getTokenUsage()).toHaveLength(0);
	});

	test("AIManager.run planning 'none' only makes the planning call and zero calls for NoopAction", async () => {
		const plugin = new AuralitePlugin(new App(), manifest);
		plugin.loadData = async () => ({
			OPENAI_API_KEY: "test",
			TELEMETRY_ENABLED: true,
		});
		await plugin.onload();
		telemetry.clearTokenUsage();

		const oai = new OpenAIClient(() => plugin.getOpenAIKey());
		const completeSpy = vi.spyOn(oai, "complete");
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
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
				usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
			}),
		);

		const ai = new AIManager(plugin, ["none"], oai, plugin.contextBuilder);
		await ai.run("just coughing", {}, new RecordingSession("noop-run"));

		expect(completeSpy).toHaveBeenCalledTimes(1);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(telemetry.getTokenUsage()).toHaveLength(1);
		expect(telemetry.getTokenUsage()[0]).toMatchObject({
			operation: "action_planning",
			totalTokens: 16,
		});
	});

	test("NoopAction respects an already-aborted signal", async () => {
		const plugin = new AuralitePlugin(new App(), manifest);
		plugin.loadData = async () => ({
			OPENAI_API_KEY: "test",
			TELEMETRY_ENABLED: false,
		});
		await plugin.onload();

		const oai = new OpenAIClient(() => plugin.getOpenAIKey());
		const ai = new AIManager(plugin, ["none"], oai, plugin.contextBuilder);
		const session = new RecordingSession("noop-aborted");
		session.abort();
		const context = plugin.contextBuilder.build(ai, new Map(), {}, session);

		await expect(new NoopAction().execute(context)).rejects.toMatchObject({
			name: "AbortError",
		});
	});
});
