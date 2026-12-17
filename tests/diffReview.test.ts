import { describe, expect, test, vi } from "vitest";
import { App, MarkdownView, TFile, type WorkspaceLeaf } from "obsidian";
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
const { EditAction, EditActionStatus } =
	await import("../src/actions/EditAction");
const { DiffReviewView } = await import("../src/components/DiffReviewView");
const { RecordingSession } = await import("../src/RecordingSession");

function createEditHarness(originalContent: string, updatedContent: string) {
	const app = new App();
	const plugin = new AuralitePlugin(app, manifest);
	plugin.loadData = async () => ({
		OPENAI_API_KEY: "test",
		TELEMETRY_ENABLED: false,
	});

	const file = new TFile();
	file.path = "note.md";
	file.name = "note.md";

	const markdownView = new MarkdownView({} as WorkspaceLeaf);
	markdownView.file = file;
	markdownView.editor = {} as MarkdownView["editor"];

	vi.spyOn(app.workspace, "getActiveViewOfType").mockReturnValue(markdownView);
	vi.spyOn(app.vault, "cachedRead").mockResolvedValue(originalContent);
	const modifySpy = vi.spyOn(app.vault, "modify").mockResolvedValue();

	let openedView: InstanceType<typeof DiffReviewView> | null = null;
	const detach = vi.fn(() => {
		void openedView?.onClose();
	});
	const leaf = {
		detach,
		open: vi.fn(async (view: InstanceType<typeof DiffReviewView>) => {
			openedView = view;
		}),
	} as unknown as WorkspaceLeaf;

	vi.spyOn(app.workspace, "getLeaf").mockReturnValue(leaf);

	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({
			choices: [
				{
					message: {
						content: `<updated_content>${updatedContent}</updated_content>`,
					},
				},
			],
		}),
	);

	return {
		app,
		plugin,
		leaf,
		detach,
		modifySpy,
		getOpenedView: () => openedView,
	};
}

describe("DiffReviewView settlement on close and abort", () => {
	test("closing DiffReviewView without clicking Accept or Reject resolves EditAction immediately as rejected", async () => {
		const { plugin, modifySpy, getOpenedView } = createEditHarness(
			"Original text",
			"Updated text",
		);
		await plugin.onload();

		const ai = new AIManager(
			plugin,
			["edit"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);
		const session = new RecordingSession("diff-close-session");
		const removeListenerSpy = vi.spyOn(session.signal, "removeEventListener");

		const editAction = new EditAction();
		const context = plugin.contextBuilder.build(
			ai,
			new Map<string, unknown>([["userInput", "update text"]]),
			{},
			session,
		);

		const pendingEdit = editAction.execute(context);

		// Wait until EditAction has opened DiffReviewView
		await vi.waitFor(() => {
			expect(getOpenedView()).not.toBeNull();
		});

		const view = getOpenedView()!;
		// Stub contentEl.empty for Node test environment without DOM
		view.contentEl = { empty: vi.fn() } as unknown as HTMLElement;

		// User closes the tab directly without clicking Accept or Reject
		await view.onClose();

		// Must settle immediately without hanging
		await expect(pendingEdit).resolves.toBeUndefined();
		expect(context.results.get("edit")).toEqual({
			status: EditActionStatus.REJECTED,
		});
		expect(modifySpy).not.toHaveBeenCalled();
		expect(removeListenerSpy).toHaveBeenCalledWith(
			"abort",
			expect.any(Function),
		);
	});

	test("aborting the session signal while DiffReviewView is open settles EditAction immediately with AbortError", async () => {
		const { plugin, detach, modifySpy, getOpenedView } = createEditHarness(
			"Original text",
			"Updated text",
		);
		await plugin.onload();

		const ai = new AIManager(
			plugin,
			["edit"],
			new OpenAIClient(() => plugin.getOpenAIKey()),
			plugin.contextBuilder,
		);
		const session = new RecordingSession("diff-abort-session");

		const editAction = new EditAction();
		const context = plugin.contextBuilder.build(
			ai,
			new Map<string, unknown>([["userInput", "update text"]]),
			{},
			session,
		);

		const pendingEdit = editAction.execute(context);

		await vi.waitFor(() => {
			expect(getOpenedView()).not.toBeNull();
		});

		const view = getOpenedView()!;
		view.contentEl = { empty: vi.fn() } as unknown as HTMLElement;

		session.abort();

		await expect(pendingEdit).rejects.toMatchObject({ name: "AbortError" });
		expect(detach).toHaveBeenCalledTimes(1);
		expect(modifySpy).not.toHaveBeenCalled();
	});

	test("DiffReviewView onClose invokes onReject once when unsettled and never after abort", async () => {
		const onAccept = vi.fn();
		const onReject = vi.fn();
		const onAbort = vi.fn();
		const detach = vi.fn();
		const leaf = { detach } as unknown as WorkspaceLeaf;
		const controller = new AbortController();

		const view = new DiffReviewView(
			leaf,
			"before",
			"after",
			onAccept,
			onReject,
			{ signal: controller.signal, onAbort },
		);
		view.contentEl = { empty: vi.fn() } as unknown as HTMLElement;

		await view.onClose();
		await view.onClose();
		controller.abort();

		expect(onReject).toHaveBeenCalledTimes(1);
		expect(onAccept).not.toHaveBeenCalled();
		expect(onAbort).not.toHaveBeenCalled();
	});
});
