import {
	type App,
	ConfirmationModal,
	Notice,
	PluginSettingTab,
	SecretComponent,
	Setting,
	SettingGroup,
	type TextComponent,
} from "obsidian";
import type AuralitePlugin from "./main";

export interface AuralitePluginSettings {
	OPENAI_SECRET_ID: string;
	telemetryData?: unknown[];
	OPENAI_MODEL: string;
	SILENCE_DETECTION_ENABLED: boolean;
	SILENCE_DURATION: number;
	SAVE_AUDIO_RECORDINGS: boolean;
	DEFAULT_NOTE_TEMPLATE_PATH: string;
	TELEMETRY_ENABLED: boolean;
	TRANSCRIPTION_MODEL: string;
	/**
	 * Per-action model selection. Keyed by action id (e.g., "edit", "write").
	 * If not set for an action, falls back to OPENAI_MODEL.
	 */
	actionModels?: Record<string, string>;
}

export const DEFAULT_SETTINGS: AuralitePluginSettings = {
	OPENAI_SECRET_ID: "",
	OPENAI_MODEL: "gpt-6-luna",
	SILENCE_DETECTION_ENABLED: false,
	SILENCE_DURATION: 2000,
	SAVE_AUDIO_RECORDINGS: false,
	DEFAULT_NOTE_TEMPLATE_PATH: "",
	TELEMETRY_ENABLED: true,
	TRANSCRIPTION_MODEL: "gpt-transcribe",
	actionModels: {},
};

// Match published IDs exactly so a custom or newer model survives upgrades.
// https://developers.openai.com/api/docs/deprecations
const retiredChat = new Set([
	"gpt-4.1",
	"gpt-4.1-2025-04-14",
	"gpt-4.1-mini",
	"gpt-4.1-mini-2025-04-14",
	"gpt-4.1-nano",
	"gpt-4.1-nano-2025-04-14",
	"gpt-4o",
	"gpt-4o-2024-05-13",
	"gpt-4o-2024-08-06",
	"gpt-4o-2024-11-20",
	"gpt-4o-mini",
	"gpt-4o-mini-2024-07-18",
	"o4-mini",
	"o4-mini-2025-04-16",
	"o3",
	"o3-2025-04-16",
	"o3-mini",
	"o3-mini-2025-01-31",
	"o1",
	"o1-2024-12-17",
	"o1-mini",
	"o1-mini-2024-09-12",
]);

const retiredTranscription = new Set([
	"whisper-1",
	"gpt-4o-transcribe",
	"gpt-4o-transcribe-diarize",
	"gpt-4o-mini-transcribe",
	"gpt-4o-mini-transcribe-2025-03-20",
	"gpt-4o-mini-transcribe-2025-12-15",
]);

export function migrateModels(data: Partial<AuralitePluginSettings>) {
	const changes: Partial<AuralitePluginSettings> = {};
	if (data.OPENAI_MODEL && retiredChat.has(data.OPENAI_MODEL))
		changes.OPENAI_MODEL = DEFAULT_SETTINGS.OPENAI_MODEL;
	if (
		data.TRANSCRIPTION_MODEL &&
		retiredTranscription.has(data.TRANSCRIPTION_MODEL)
	)
		changes.TRANSCRIPTION_MODEL = DEFAULT_SETTINGS.TRANSCRIPTION_MODEL;
	for (const [id, model] of Object.entries(data.actionModels ?? {})) {
		if (!retiredChat.has(model)) continue;
		changes.actionModels ??= { ...data.actionModels };
		changes.actionModels[id] = DEFAULT_SETTINGS.OPENAI_MODEL;
	}
	return changes;
}

export class AuraliteSettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: AuralitePlugin,
	) {
		super(app, plugin);
	}

	override display(): void {
		const { containerEl, plugin } = this;
		const { settings } = plugin;
		containerEl.empty();

		const openAI = new SettingGroup(containerEl).setHeading("OpenAI");
		openAI.addSetting((setting) => {
			setting.setName("OpenAI API key");
			if (!this.app.secretStorage) {
				setting.addDisplayValue((value) =>
					value.setValue("Secret storage unavailable"),
				);
				return;
			}
			new SecretComponent(this.app, setting.controlEl)
				.setValue(settings.OPENAI_SECRET_ID)
				.onChange(async (id) => {
					settings.OPENAI_SECRET_ID = id ?? "";
					await plugin.saveSettings();
				});
		});
		this.addModelSetting(openAI.listEl, "Assistant model", "OPENAI_MODEL");
		this.addModelSetting(
			openAI.listEl,
			"Transcription model",
			"TRANSCRIPTION_MODEL",
		);
		if (
			settings.OPENAI_MODEL !== DEFAULT_SETTINGS.OPENAI_MODEL ||
			Object.keys(settings.actionModels ?? {}).length
		)
			this.addPerActionModelSettings();

		const recording = new SettingGroup(containerEl).setHeading("Recording");
		let duration: TextComponent;
		new Setting(recording.listEl)
			.setName("Stop after silence")
			.addToggle((toggle) =>
				toggle
					.setValue(settings.SILENCE_DETECTION_ENABLED)
					.onChange(async (enabled) => {
						plugin.toggleSilenceDetection(enabled);
						duration.setDisabled(!enabled);
						await plugin.saveSettings();
					}),
			);
		new Setting(recording.listEl)
			.setName("Silence duration (seconds)")
			.addText((text) => {
				duration = text
					.setValue(String(settings.SILENCE_DURATION / 1000))
					.setDisabled(!settings.SILENCE_DETECTION_ENABLED);
				const input = text.inputEl;
				input.type = "number";
				input.min = "0.001";
				input.step = "0.001";
				input.addEventListener("change", async () => {
					const silenceDuration = Math.round(input.valueAsNumber * 1000);
					if (!Number.isSafeInteger(silenceDuration) || silenceDuration <= 0) {
						text.setValue(String(settings.SILENCE_DURATION / 1000));
						return;
					}
					text.setValue(String(silenceDuration / 1000));
					settings.SILENCE_DURATION = silenceDuration;
					plugin.updateSilenceDetectionOptions({ silenceDuration });
					await plugin.saveSettings();
				});
			});
		new Setting(recording.listEl)
			.setName("Save audio recordings")
			.setDesc(
				"Embed the recording as a vault attachment after each transcript.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(settings.SAVE_AUDIO_RECORDINGS)
					.onChange(async (value) => {
						settings.SAVE_AUDIO_RECORDINGS = value;
						await plugin.saveSettings();
					}),
			);

		new SettingGroup(containerEl).setHeading("Notes").addSetting((setting) =>
			setting.setName("Default note template").addText((text) =>
				text
					.setPlaceholder("path/to/template.md")
					.setValue(settings.DEFAULT_NOTE_TEMPLATE_PATH)
					.onChange(async (value) => {
						settings.DEFAULT_NOTE_TEMPLATE_PATH = value;
						await plugin.saveSettings();
					}),
			),
		);

		const usage = new SettingGroup(containerEl).setHeading("Token usage");
		new Setting(usage.listEl)
			.setName("Track token usage locally")
			.addToggle((toggle) =>
				toggle
					.setValue(settings.TELEMETRY_ENABLED)
					.onChange(async (enabled) => {
						plugin.toggleTelemetry(enabled);
						await plugin.saveSettings();
					}),
			);
		new Setting(usage.listEl)
			.setName("Statistics")
			.addButton((button) =>
				button.setButtonText("View").onClick(() => plugin.showTelemetryModal()),
			)
			.addButton((button) =>
				button
					.setButtonText("Clear data")
					.setDestructive()
					.onClick(() => this.confirmClear()),
			);
		new Setting(usage.listEl)
			.setName("Debug logging")
			.setDesc("Includes request and response content for this session.")
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.isTelemetryDebugMode())
					.onChange((enabled) => plugin.toggleTelemetryDebugMode(enabled)),
			);
	}

	private confirmClear() {
		new ConfirmationModal(this.app)
			.setTitle("Clear all token usage history?")
			.addButton((button) =>
				button
					.setButtonText("Clear data")
					.setDestructive()
					.setCta()
					.onClick(async () => {
						try {
							await this.plugin.clearTelemetryData();
						} catch {
							new Notice("Could not clear token usage history.");
							return true;
						}
					}),
			)
			.addCancelButton()
			.open();
	}

	private addModelSetting(
		containerEl: HTMLElement,
		name: string,
		key: "OPENAI_MODEL" | "TRANSCRIPTION_MODEL",
	) {
		const current = this.plugin.settings[key];
		const setting = new Setting(containerEl).setName(name);
		if (current === DEFAULT_SETTINGS[key]) {
			setting.addDisplayValue((value) => value.setValue(current));
			return;
		}
		setting.addDropdown((dropdown) =>
			dropdown
				.addOption(current, current)
				.addOption(DEFAULT_SETTINGS[key], DEFAULT_SETTINGS[key])
				.setValue(current)
				.onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.plugin.saveSettings();
					this.display();
				}),
		);
	}

	private addPerActionModelSettings() {
		const group = new SettingGroup(this.containerEl).setHeading(
			"Models by action",
		);
		for (const action of this.plugin.actionManager.getAllActions()) {
			if (!action.usesLLM) continue;
			const actionId = action.id;
			new Setting(group.listEl)
				.setName(action.description || actionId)
				.addDropdown((dropdown) => {
					dropdown.addOption(
						"",
						`Use global model (${this.plugin.settings.OPENAI_MODEL})`,
					);
					const current = this.plugin.settings.actionModels?.[actionId] || "";
					const model = DEFAULT_SETTINGS.OPENAI_MODEL;
					dropdown.addOption(model, model);
					if (current && current !== model)
						dropdown.addOption(current, current);
					dropdown.setValue(current);
					dropdown.onChange(async (value) => {
						if (!this.plugin.settings.actionModels)
							this.plugin.settings.actionModels = {};
						if (value === "") {
							delete this.plugin.settings.actionModels[actionId];
						} else {
							this.plugin.settings.actionModels[actionId] = value;
						}
						await this.plugin.saveSettings();
					});
				});
		}
	}
}
