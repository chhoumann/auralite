import { type Command, Notice } from "obsidian";
import type AuralitePlugin from "./main";

declare const __IS_DEV__: boolean;

export function registerCommands(plugin: AuralitePlugin): void {
	plugin.registerCliHandler?.(
		"auralite:status",
		"Show OpenAI key availability, activity and configured models as JSON",
		null,
		() =>
			JSON.stringify({
				configured: Boolean(plugin.getOpenAIKey()),
				busy: plugin.isBusy(),
				model: plugin.settings.OPENAI_MODEL,
				transcriptionModel: plugin.settings.TRANSCRIPTION_MODEL,
				actionModels: plugin.settings.actionModels,
			}),
	);

	const commands: Array<Command> = [
		{
			id: "reload-auralite",
			name: `Reload ${plugin.manifest.name}${__IS_DEV__ ? " (dev)" : ""}`,
			checkCallback: (checking: boolean) => {
				if (checking) {
					return __IS_DEV__;
				}
				if (!checking && __IS_DEV__) {
					void (async () => {
						await plugin.app.plugins.disablePlugin(plugin.manifest.id);
						await plugin.app.plugins.enablePlugin(plugin.manifest.id);
						new Notice("Plugin reloaded");
					})();
				}
			},
		},
		{
			id: "toggle-ai-assistant-listening",
			name: "Toggle AI Assistant Listening",
			checkCallback: function (checking: boolean) {
				const isAssistantActive = plugin.isAssistantActive();

				if (plugin.isBusy() && !isAssistantActive) {
					return false;
				}

				this.name = isAssistantActive
					? "Auralite: Stop Assistant"
					: "Auralite: Start Assistant";

				if (!checking) {
					plugin.toggleAssistant();
				}
				return true;
			},
		},
		{
			id: "cancel-ongoing-operation",
			name: "Cancel Ongoing Operation",
			checkCallback: (checking: boolean) => {
				if (!plugin.isBusy()) return false;
				if (!checking) {
					plugin.cancelOngoingOperation();
				}
				return true;
			},
		},
		{
			id: "auralite-transcribe",
			name: "Transcribe",
			checkCallback: function (checking: boolean) {
				const currentTask = plugin.getCurrentTask();
				const isTranscribeTask =
					plugin.isBusy() &&
					currentTask instanceof plugin.TranscribeTaskConstructor;

				if (plugin.isBusy() && !isTranscribeTask) {
					return false;
				}

				this.name = isTranscribeTask
					? "Auralite: Stop Transcription"
					: "Auralite: Transcribe";

				if (!checking) {
					plugin.toggleTranscribe();
				}
				return true;
			},
		},
	];

	for (const cmd of commands) {
		plugin.addCommand(cmd);
	}
}
