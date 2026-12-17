import type { ActionContext, EditorState } from "@/actions/Action";
import type { AIManager } from "@/ai";
import type AuralitePlugin from "@/main";
import { getVaultView, isVaultFile } from "@/obsidianUtils";
import type { RecordingSession } from "@/RecordingSession";

async function getActiveFileFormatted(plugin: AuralitePlugin) {
	const file = plugin.app.workspace.getActiveFile();

	if (!isVaultFile(file)) {
		return undefined;
	}

	return {
		name: file.name,
		path: file.path,
		content: await plugin.app.vault.cachedRead(file),
	};
}

export class ContextBuilder {
	constructor(private plugin: AuralitePlugin) {}

	async captureEditorState(): Promise<Partial<EditorState>> {
		const activeView = getVaultView(this.plugin.app);
		const cursor = activeView?.editor.getCursor();
		const line = cursor?.line;
		const currentSelection = activeView?.editor.getSelection();

		return {
			activeView: activeView,
			cursor: cursor,
			activeEditor: activeView?.editor,
			currentFile: await getActiveFileFormatted(this.plugin),
			currentLine:
				line !== undefined ? activeView?.editor.getLine(line) : undefined,
			currentSelection: currentSelection ? currentSelection : undefined,
		};
	}

	build(
		aiManager: AIManager,
		initialInput: Map<string, unknown>,
		editorState: Partial<EditorState>,
		session?: RecordingSession,
	): ActionContext {
		return {
			app: this.plugin.app,
			plugin: this.plugin,
			ai: aiManager,
			results: initialInput,
			abortSignal: session?.signal ?? new AbortController().signal,
			session,
			state: {
				editor: editorState,
			},
		};
	}
}
