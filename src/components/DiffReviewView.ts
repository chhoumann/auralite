import { MergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import type { WorkspaceLeaf as ObsidianWorkspaceLeaf } from "obsidian";
import { Component, ItemView, MarkdownRenderer, setIcon } from "obsidian";

export const DIFF_REVIEW_VIEW_TYPE = "auralite-diff-review-view";

export interface DiffReviewViewOptions {
	signal?: AbortSignal;
	onAbort?: () => void;
}

export class DiffReviewView extends ItemView {
	private original: string;
	private updated: string;
	private onAccept: () => void;
	private onReject: () => void;
	private onAbort?: () => void;
	private abortSignal?: AbortSignal;
	private settled = false;
	private mergeView: MergeView | null = null;
	private previewComponent: Component | null = null;
	private previewMode: boolean = false;

	constructor(
		leaf: ObsidianWorkspaceLeaf,
		original: string,
		updated: string,
		onAccept: () => void,
		onReject: () => void,
		options?: DiffReviewViewOptions,
	) {
		super(leaf);
		this.original = original;
		this.updated = updated;
		this.onAccept = onAccept;
		this.onReject = onReject;
		this.abortSignal = options?.signal;
		this.onAbort = options?.onAbort;
		if (this.abortSignal) {
			if (this.abortSignal.aborted) {
				this.handleAbort();
			} else {
				this.abortSignal.addEventListener("abort", this.handleAbort, {
					once: true,
				});
			}
		}
	}

	private cleanupAbortListener() {
		this.abortSignal?.removeEventListener("abort", this.handleAbort);
	}

	private handleAbort = () => {
		if (this.settled) return;
		this.settled = true;
		this.cleanupAbortListener();
		if (this.onAbort) {
			this.onAbort();
		} else {
			this.onReject();
		}
		this.leaf.detach();
	};

	getViewType() {
		return DIFF_REVIEW_VIEW_TYPE;
	}

	getDisplayText() {
		return "Review File Changes";
	}

	override async onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("auralite-diff-review");

		// Header and toggle
		const header = contentEl.createDiv({ cls: "auralite-diff-header" });
		header.createEl("h2", { text: "Review File Changes" });

		const toggle = header.createEl("button", { cls: "auralite-diff-toggle" });
		setIcon(toggle, this.previewMode ? "file-code" : "lucide-eye");
		toggle.title = this.previewMode
			? "Show Source Diff"
			: "Show Markdown Preview";
		toggle.onclick = () => {
			this.previewMode = !this.previewMode;
			setIcon(toggle, this.previewMode ? "file-code" : "lucide-eye");
			toggle.title = this.previewMode
				? "Show Source Diff"
				: "Show Markdown Preview";
			this.renderDiffOrPreview();
		};

		// Diff/preview container
		const diffContainer = contentEl.createDiv({
			cls: "auralite-diff-cm6-container",
		});
		this.diffContainer = diffContainer;
		this.renderDiffOrPreview();

		// Action buttons
		const actions = contentEl.createDiv({ cls: "auralite-diff-actions" });
		const acceptBtn = actions.createEl("button", {
			text: "Accept Changes",
			cls: "mod-cta",
		});
		const rejectBtn = actions.createEl("button", { text: "Reject Changes" });

		acceptBtn.onclick = () => {
			if (this.settled) return;
			this.settled = true;
			this.cleanupAbortListener();
			this.onAccept();
			this.leaf.detach();
		};
		rejectBtn.onclick = () => {
			if (this.settled) return;
			this.settled = true;
			this.cleanupAbortListener();
			this.onReject();
			this.leaf.detach();
		};
	}

	private diffContainer: HTMLElement | null = null;

	private resetPreviewComponent() {
		if (this.previewComponent) {
			this.removeChild(this.previewComponent);
			this.previewComponent = null;
		}
	}

	private renderDiffOrPreview() {
		if (!this.diffContainer) return;
		this.mergeView?.destroy();
		this.mergeView = null;
		this.resetPreviewComponent();
		this.diffContainer.empty();

		if (this.previewMode) {
			const previewComponent = this.addChild(new Component());
			this.previewComponent = previewComponent;
			const previewWrapper = this.diffContainer.createDiv({
				cls: "auralite-diff-preview-wrapper",
			});
			const beforeCol = previewWrapper.createDiv({
				cls: "auralite-diff-preview-col",
			});
			const afterCol = previewWrapper.createDiv({
				cls: "auralite-diff-preview-col",
			});
			beforeCol.createDiv({
				text: "Before",
				cls: "auralite-diff-preview-label",
			});
			afterCol.createDiv({
				text: "After",
				cls: "auralite-diff-preview-label",
			});
			void MarkdownRenderer.render(
				this.app,
				this.original,
				beforeCol,
				"",
				previewComponent,
			);
			void MarkdownRenderer.render(
				this.app,
				this.updated,
				afterCol,
				"",
				previewComponent,
			);

			// --- Scroll sync logic ---
			let isSyncing = false;
			const syncScroll = (source: HTMLElement, target: HTMLElement) => {
				if (isSyncing) return;
				isSyncing = true;
				target.scrollTop = source.scrollTop;
				isSyncing = false;
			};
			beforeCol.addEventListener("scroll", () =>
				syncScroll(beforeCol, afterCol),
			);
			afterCol.addEventListener("scroll", () =>
				syncScroll(afterCol, beforeCol),
			);
		} else {
			const extensions = [
				lineNumbers(),
				EditorState.readOnly.of(true),
				EditorView.editable.of(false),
				EditorView.lineWrapping,
			];
			this.mergeView = new MergeView({
				a: { doc: this.original, extensions },
				b: { doc: this.updated, extensions },
				highlightChanges: true,
				parent: this.diffContainer,
			});

			// Find the left and right editor scroll containers
			const left = this.mergeView.dom.querySelector(
				".cm-merge-a .cm-scroller",
			) as HTMLElement;
			const right = this.mergeView.dom.querySelector(
				".cm-merge-b .cm-scroller",
			) as HTMLElement;
			if (left && right) {
				let isSyncing = false;
				const syncScroll = (source: HTMLElement, target: HTMLElement) => {
					if (isSyncing) return;
					isSyncing = true;
					target.scrollTop = source.scrollTop;
					isSyncing = false;
				};
				left.addEventListener("scroll", () => syncScroll(left, right));
				right.addEventListener("scroll", () => syncScroll(right, left));
			}
		}
	}

	override async onClose() {
		this.cleanupAbortListener();
		if (!this.settled) {
			this.settled = true;
			this.onReject();
		}
		if (this.mergeView) {
			this.mergeView.destroy();
			this.mergeView = null;
		}
		this.resetPreviewComponent();
		this.diffContainer = null;
		this.contentEl.empty();
	}
}
