import {
	type App,
	type PaneType,
	type SplitDirection,
	MarkdownView,
	TExternalFile,
	TFile,
} from "obsidian";

export function isExternalFile(file: unknown) {
	return typeof TExternalFile === "function" && file instanceof TExternalFile;
}

export function isVaultFile(file: unknown): file is TFile {
	return file instanceof TFile && !isExternalFile(file);
}

// The active note can change between recording and executing an action.
export function getVaultView(app: App) {
	const view = app.workspace.getActiveViewOfType(MarkdownView);
	if (
		isExternalFile(app.workspace.getActiveFile()) ||
		isExternalFile(view?.file)
	)
		throw new Error("Open a note in the vault to use Auralite");
	return view ?? undefined;
}

export type FileViewMode = "source" | "preview" | "default";

export async function openFile(
	app: App,
	file: TFile,
	optional: {
		paneType?: PaneType;
		direction?: SplitDirection;
		mode?: FileViewMode;
		focus?: boolean;
	} = {},
) {
	const { paneType = "tab", direction, mode, focus = true } = optional;

	const leaf =
		paneType === "split"
			? app.workspace.getLeaf(paneType, direction)
			: app.workspace.getLeaf(paneType);

	await leaf.openFile(file, { active: focus });

	if (mode) {
		await leaf.setViewState({
			type: leaf.view.getViewType(),
			state: { ...leaf.view.getState(), mode },
		});
	}
}
