import { beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "obsidian";
import manifest from "../manifest.json";

vi.mock("@/logging", () => ({
	logger: { debug() {}, info() {}, warn() {}, error() {} },
}));

const { default: AuralitePlugin } = await import("../src/main");
const { AIManager } = await import("../src/ai");
const { OpenAIClient } = await import("../src/openai");
const { RecordingSession } = await import("../src/RecordingSession");
const { TelemetryModal } = await import("../src/TelemetryModal");
const { telemetry } = await import("../src/telemetry");
const { withTelemetry } = await import("../src/utils/withTelemetry");

describe("Single-seam telemetry accuracy and leak prevention", () => {
	beforeEach(() => {
		telemetry.setEnabled(true);
		telemetry.setDebugMode(false);
		telemetry.clearTokenUsage();
	});

	test("retains all usage and totals across recording and reload", async () => {
		for (let i = 0; i < 1500; i++) {
			telemetry.recordTokenUsage({
				requestId: String(i),
				model: "gpt-4.1",
				operation: "write",
				promptTokens: 2,
				completionTokens: 1,
				totalTokens: 3,
			});
		}
		const checkHistory = () => {
			const history = telemetry.getTokenUsage();
			expect(history).toHaveLength(1500);
			expect(history[0]?.requestId).toBe("0");
			expect(telemetry.getUsageSummary()).toMatchObject({
				totalPromptTokens: 3000,
				totalCompletionTokens: 1500,
				totalTokens: 4500,
				estimatedCost: expect.closeTo(0.018, 6),
				usageByModel: { "gpt-4.1": { requestCount: 1500, totalTokens: 4500 } },
			});
		};
		checkHistory();
		await telemetry.saveTokenUsage(async (data) => {
			telemetry.clearTokenUsage();
			telemetry.loadTokenUsage(data);
		});
		checkHistory();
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

	test("streaming action keeps provider usage and marks only custom pricing as fallback", async () => {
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
			estimatedUsage: false,
			fallbackPricing: true,
		});
		expect(telemetry.getActiveRequestCount()).toBe(0);
	});

	const entry = {
		model: "gpt-6-luna",
		operation: "chat_completion",
		promptTokens: 1000,
		completionTokens: 500,
		totalTokens: 1500,
	};
	const timestamp = "2026-01-15T00:00:00.000Z";

	test.each(["gpt-4.1-2025-04-14", "custom", "default"])(
		"%s uses and flags fallback rates",
		(model) => {
			telemetry.recordTokenUsage({ ...entry, model });
			expect(telemetry.getTokenUsage()[0]).toMatchObject({
				estimatedCost: 0.002,
				fallbackPricing: true,
			});
		},
	);

	test("legacy fallback prices retain saved amounts and flag missing prices across saves", async () => {
		const model = "gpt-4.1-2025-04-14";
		const saved = {
			...entry,
			model,
			timestamp,
			estimatedCost: 0.007,
			requestId: "old",
		};
		telemetry.loadTokenUsage([saved, { ...entry, timestamp, model }]);
		expect(telemetry.getUsageSummary().usageByModel[model]).toMatchObject({
			estimatedCost: expect.closeTo(0.009, 8),
			fallbackPricing: true,
		});
		await telemetry.saveTokenUsage(async (data) => {
			expect(data[0]).toMatchObject(saved);
			telemetry.loadTokenUsage(data);
		});
		expect(telemetry.getUsageSummary()).toMatchObject({
			estimatedCost: expect.closeTo(0.009, 8),
			fallbackPricing: true,
			estimatedUsage: false,
		});
		expect(telemetry.exportToCSV()).toContain("0.007000,Unknown,Yes");
	});

	test("saved source flags survive changes to model pricing and legacy stream inference", () => {
		telemetry.loadTokenUsage([
			{
				...entry,
				timestamp,
				isStreaming: true,
				estimatedUsage: false,
				estimatedCost: 0,
				fallbackPricing: true,
			},
		]);
		expect(telemetry.getUsageSummary()).toMatchObject({
			estimatedCost: 0,
			estimatedUsage: false,
			fallbackPricing: true,
		});
	});

	test("summary labels only affected costs and includes both reasons across models", () => {
		const text: string[] = [];
		const container = {
			createDiv: () => container,
			createEl(_tag: string, options?: { text?: string }) {
				if (options?.text) text.push(options.text.replace(/\s+/g, " "));
				return container;
			},
		};
		function render() {
			text.length = 0;
			TelemetryModal.prototype["renderSummaryView"](
				container as unknown as HTMLElement,
			);
			return text.filter((value) =>
				/estimated tokens|fallback rates/i.test(value),
			);
		}

		telemetry.recordTokenUsage(entry);
		expect(render()).toEqual([]);
		telemetry.loadTokenUsage([
			{ ...entry, timestamp, isStreaming: true },
			{ ...entry, timestamp },
			{ ...entry, timestamp, model: "custom" },
		]);
		expect(render()).toEqual([
			"Estimated tokens · Fallback rates",
			"Estimated tokens",
			"Fallback rates",
			"Fallback rates",
			"Estimated tokens",
		]);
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

	test("loadTokenUsage preserves legacy history and exportToCSV escapes dangerous cells", () => {
		const history = Array.from({ length: 1200 }, (_, i) => ({
			timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
			model: i === 1199 ? '=CMD("calc"),"evil"' : "gpt-6-luna",
			operation: i === 1199 ? "+sum(A1:A2)\nline2" : "chat_completion",
			promptTokens: 10,
			completionTokens: 5,
			totalTokens: 15,
		}));

		telemetry.loadTokenUsage(history);
		const loaded = telemetry.getTokenUsage();
		expect(loaded).toHaveLength(history.length);
		expect(loaded[loaded.length - 1].model).toBe('=CMD("calc"),"evil"');

		const csv = telemetry.exportToCSV();
		expect(csv).toContain(`"'=CMD(""calc""),""evil"""`);
		expect(csv).toContain(`"'+sum(A1:A2)\nline2"`);
	});
});
