import { beforeEach, describe, expect, test, vi } from "vitest";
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
const { RecordingSession } = await import("../src/RecordingSession");
const { telemetry } = await import("../src/telemetry");
const { withTelemetry } = await import("../src/utils/withTelemetry");

describe("Single-seam telemetry accuracy and leak prevention", () => {
	beforeEach(() => {
		telemetry.setEnabled(true);
		telemetry.setDebugMode(false);
		telemetry.clearTokenUsage();
	});

	test("a single AIManager.run records exactly one telemetry entry per OpenAI call without 3-4x duplication", async () => {
		const plugin = new AuralitePlugin(new App(), manifest);
		plugin.loadData = async () => ({
			OPENAI_API_KEY: "test",
			OPENAI_MODEL: "gpt-6-luna",
			actionModels: { "create-note": "custom-note-model" },
			TELEMETRY_ENABLED: true,
		});
		await plugin.onload();
		telemetry.clearTokenUsage();

		vi.spyOn(plugin.app.vault, "create").mockResolvedValue({
			path: "Plan.md",
			name: "Plan.md",
		} as never);
		vi.spyOn(plugin.app.workspace, "getLeaf").mockReturnValue({
			openFile: vi.fn(async () => {}),
			setViewState: vi.fn(async () => {}),
			view: {
				getViewType: () => "markdown",
				getState: () => ({}),
			},
		} as never);

		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(
				Response.json({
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
					usage: {
						prompt_tokens: 100,
						completion_tokens: 20,
						total_tokens: 120,
					},
				}),
			)
			.mockResolvedValueOnce(
				Response.json({
					choices: [
						{
							message: {
								content: JSON.stringify({
									noteName: "Plan",
									content: "Hello world",
									paneType: "tab",
									direction: null,
									mode: null,
									focus: false,
								}),
							},
						},
					],
					usage: {
						prompt_tokens: 200,
						completion_tokens: 50,
						total_tokens: 250,
					},
				}),
			);

		const ai = new AIManager(
			plugin,
			["create-note"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);

		const session = new RecordingSession("telemetry-run-session");
		await ai.run("create a note called Plan", {}, session);

		expect(fetchSpy).toHaveBeenCalledTimes(2);

		const records = telemetry.getTokenUsage();
		expect(records).toHaveLength(2);
		expect(records[0]).toMatchObject({
			model: "gpt-6-luna",
			operation: "action_planning",
			actionId: "action_planning",
			sessionId: "telemetry-run-session",
			promptTokens: 100,
			completionTokens: 20,
			totalTokens: 120,
		});
		expect(records[1]).toMatchObject({
			model: "custom-note-model",
			operation: "action_create-note",
			actionId: "create-note",
			sessionId: "telemetry-run-session",
			promptTokens: 200,
			completionTokens: 50,
			totalTokens: 250,
		});

		const summary = telemetry.getUsageSummary();
		expect(summary.totalPromptTokens).toBe(300);
		expect(summary.totalCompletionTokens).toBe(70);
		expect(summary.totalTokens).toBe(370);
		expect(telemetry.getActiveRequestCount()).toBe(0);
	});

	test("streaming action records a single streaming telemetry entry with zero leaked active requests", async () => {
		const plugin = new AuralitePlugin(new App(), manifest);
		plugin.loadData = async () => ({
			OPENAI_API_KEY: "test",
			OPENAI_MODEL: "gpt-6-luna",
			actionModels: { write: "custom-write-model" },
			TELEMETRY_ENABLED: true,
		});
		await plugin.onload();
		telemetry.clearTokenUsage();

		const replaceRange = vi.fn();
		const activeView = {
			file: { path: "Draft.md", name: "Draft.md" },
			editor: {
				getCursor: () => ({ line: 0, ch: 0 }),
				replaceRange,
			},
		};
		vi.spyOn(plugin.app.workspace, "getActiveViewOfType").mockReturnValue(
			activeView as never,
		);

		const sseBody =
			'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n' +
			'data: {"choices":[{"delta":{"content":"world"}}]}\n\n' +
			'data: {"choices":[],"usage":{"prompt_tokens":40,"completion_tokens":10,"total_tokens":50}}\n\n' +
			"data: [DONE]\n\n";
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(sseBody, {
				headers: { "Content-Type": "text/event-stream" },
			}),
		);

		const ai = new AIManager(
			plugin,
			["write"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);
		const session = new RecordingSession("telemetry-stream-session");
		await ai.executeAction(
			"write",
			new Map<string, unknown>([["userInput", "say hello"]]),
			{ currentFile: { name: "Draft.md", path: "Draft.md", content: "" } },
			session,
		);

		const records = telemetry.getTokenUsage();
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({
			model: "custom-write-model",
			operation: "action_write",
			actionId: "write",
			sessionId: "telemetry-stream-session",
			fileName: "Draft.md",
			isStreaming: true,
			promptTokens: 40,
			completionTokens: 10,
			totalTokens: 50,
		});
		expect(telemetry.getActiveRequestCount()).toBe(0);
	});

	test("withTelemetry cleans up leaked unfinished active requests on early return", async () => {
		expect(telemetry.getActiveRequestCount()).toBe(0);

		const value = await withTelemetry(
			"early_return_op",
			"gpt-6-luna",
			{
				sessionId: "sess-1",
				actionId: "test",
				requestId: "req-early-return",
			},
			async () => {
				expect(telemetry.hasActiveRequest("req-early-return")).toBe(true);
				return "done-without-finish";
			},
		);

		expect(value).toBe("done-without-finish");
		expect(telemetry.hasActiveRequest("req-early-return")).toBe(false);
		expect(telemetry.getActiveRequestCount()).toBe(0);
	});

	test("disabled telemetry does not leak activeRequests or record usage", async () => {
		telemetry.setEnabled(false);

		const reqId = telemetry.startRecording("gpt-6-luna", "chat_completion");
		expect(telemetry.hasActiveRequest(reqId)).toBe(false);
		expect(telemetry.getActiveRequestCount()).toBe(0);

		telemetry.finishRecording(reqId, {
			promptTokens: 10,
			completionTokens: 5,
		});
		expect(telemetry.getTokenUsage()).toHaveLength(0);
	});

	test("loadTokenUsage rotates logs exceeding maxLogSize and exportToCSV escapes dangerous cells", () => {
		const oversized = Array.from({ length: 1200 }, (_, i) => ({
			timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
			model: i === 1199 ? '=CMD("calc"),"evil"' : "gpt-6-luna",
			operation: i === 1199 ? "+sum(A1:A2)\nline2" : "chat_completion",
			promptTokens: 10,
			completionTokens: 5,
			totalTokens: 15,
		}));

		telemetry.loadTokenUsage(oversized);
		const loaded = telemetry.getTokenUsage();
		expect(loaded).toHaveLength(1000);
		expect(loaded[loaded.length - 1].model).toBe('=CMD("calc"),"evil"');

		const csv = telemetry.exportToCSV();
		expect(csv).toContain(`"'=CMD(""calc""),""evil"""`);
		expect(csv).toContain(`"'+sum(A1:A2)\nline2"`);
	});
});
