import { Notice, Plugin } from "obsidian";
import type { AudioRecording } from "./AudioRecorder";
import { AudioRecorder } from "./AudioRecorder";
import {
	type AuralitePluginSettings,
	AuraliteSettingsTab,
	DEFAULT_SETTINGS,
	migrateModels,
} from "./AuraliteSettingsTab";
import { ActionManager } from "./actions/ActionManager";
import { CreateNoteAction } from "./actions/CreateNoteAction";
import { EditAction } from "./actions/EditAction";
import { NoopAction } from "./actions/NoopAction";
import { QuickAddAction } from "./actions/QuickAddAction";
import { TranscribeAction } from "./actions/TranscribeAction";
import { WriteAction } from "./actions/WriteAction";
import { AIManager } from "./ai";
import { ContextBuilder } from "./ContextBuilder";
import { registerCommands } from "./commands";
import { logger } from "./logging";
import { isExternalFile, isVaultFile } from "./obsidianUtils";
import { OpenAIClient } from "./openai";
import { createRecordingFilename } from "./recordings";
import { migrateApiKey } from "./secrets";
import {
	SilenceDetection,
	type SilenceDetectionOptions,
} from "./SilenceDetection";
import { TelemetryModal } from "./TelemetryModal";
import { AssistantTask } from "./tasks/AssistantTask";
import { TranscribeTask } from "./tasks/TranscribeTask";
import { telemetry } from "./telemetry";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default class AuralitePlugin extends Plugin {
	declare settings: AuralitePluginSettings;
	actionManager!: ActionManager;
	contextBuilder!: ContextBuilder;
	private audioRecorder: AudioRecorder = new AudioRecorder();
	private aiManager!: AIManager;
	private silenceDetection?: SilenceDetection;
	private currentTask?: TranscribeTask | AssistantTask;
	private pushToTalkTask?: AssistantTask;
	public TranscribeTaskConstructor: typeof TranscribeTask = TranscribeTask;

	override async onload() {
		await this.loadSettings();
		this.initializeComponents();
		this.setupPushToTalkEvents();
		registerCommands(this);
		this.addSettingTab(new AuraliteSettingsTab(this.app, this));

		// Initialize telemetry based on settings
		this.toggleTelemetry(this.settings.TELEMETRY_ENABLED);
	}

	private initializeComponents() {
		this.initializeActionManager();
		this.initializeAIManager();
		this.initializeSilenceDetection();
	}

	private initializeActionManager() {
		this.actionManager = new ActionManager();
		this.actionManager.registerAction(new CreateNoteAction());
		this.actionManager.registerAction(new NoopAction());
		this.actionManager.registerAction(new TranscribeAction());
		this.actionManager.registerAction(new WriteAction());
		this.actionManager.registerAction(new EditAction());
		// Only register QuickAddAction if the QuickAdd plugin is available
		if (this.app.plugins?.plugins?.quickadd) {
			this.actionManager.registerAction(new QuickAddAction());
		}
	}

	getOpenAIKey(): string {
		const id = this.settings.OPENAI_SECRET_ID;
		if (!id) return "";
		try {
			return this.app.secretStorage.getSecret(id)?.trim() ?? "";
		} catch {
			return "";
		}
	}

	private initializeAIManager() {
		this.contextBuilder = new ContextBuilder(this);
		this.aiManager = new AIManager(
			this,
			this.actionManager.getAllActionIds(),
			new OpenAIClient(() => this.getOpenAIKey()),
			this.contextBuilder,
		);
	}

	private initializeSilenceDetection() {
		if (this.settings.SILENCE_DETECTION_ENABLED) {
			this.silenceDetection = new SilenceDetection({
				silenceThreshold: 0.01,
				silenceDuration: this.settings.SILENCE_DURATION,
			});
			this.registerEvent(
				this.silenceDetection.on("silenceDetected", this.handleSilenceDetected),
			);
		}
	}

	private handleSilenceDetected = () => {
		if (this.currentTask && this.audioRecorder.isRecording()) {
			logger.debug("Silence detected, stopping recording");
			this.currentTask.stop();
		}
	};

	private setupPushToTalkEvents() {
		const ribbonIcon = this.addRibbonIcon("mic", "Push to talk", () => {});
		this.registerDomEvent(ribbonIcon, "mousedown", this.handlePushToTalkStart);
		this.registerDomEvent(ribbonIcon, "mouseup", this.handlePushToTalkEnd);
		this.registerDomEvent(ribbonIcon, "mouseleave", this.handlePushToTalkEnd);
	}

	private handlePushToTalkStart = (event?: MouseEvent) => {
		if (typeof event?.button === "number" && event.button !== 0) return;
		const task = new AssistantTask(
			this,
			this.audioRecorder,
			this.contextBuilder,
			this.aiManager,
		);
		this.pushToTalkTask = task;
		void this.setupCurrentTask(task);
	};

	private handlePushToTalkEnd = () => {
		const task = this.pushToTalkTask;
		if (!task) return;
		this.pushToTalkTask = undefined;
		if (this.currentTask === task) {
			task.stop();
		}
	};

	private async setupCurrentTask(task: TranscribeTask | AssistantTask) {
		this.currentTask?.cancel();
		if (this.pushToTalkTask && this.pushToTalkTask !== task) {
			this.pushToTalkTask = undefined;
		}
		if (isExternalFile(this.app.workspace.getActiveFile())) {
			if (this.pushToTalkTask === task) this.pushToTalkTask = undefined;
			task.finish();
			new Notice("Open a note in the vault to use Auralite");
			return;
		}
		if (!this.getOpenAIKey()) {
			if (this.pushToTalkTask === task) this.pushToTalkTask = undefined;
			task.finish();
			new Notice("Set an OpenAI API key in Auralite settings");
			return;
		}
		this.currentTask = task;
		task.on("taskFinished", () => {
			if (this.pushToTalkTask === task) {
				this.pushToTalkTask = undefined;
			}
			if (this.currentTask !== task) return;
			this.currentTask = undefined;
			this.silenceDetection?.stop();
		});
		await task.start();
		if (this.currentTask !== task) return;

		const analyser = this.audioRecorder.getAnalyser();
		if (analyser && this.silenceDetection) {
			this.silenceDetection.setAnalyser(analyser);
			this.silenceDetection.start();
		}

		return this.currentTask;
	}

	override onunload(): void {
		try {
			this.cancelOngoingOperation();

			// Save telemetry data before unloading
			if (this.settings.TELEMETRY_ENABLED) {
				void this.saveSettings().catch((error: unknown) => {
					logger.error("Error during plugin unload", { error });
				});
			}
		} catch (error) {
			logger.error("Error during plugin unload", { error });
		}
	}

	async loadSettings() {
		const raw: unknown = await this.loadData();
		const data: Record<string, unknown> = isRecord(raw) ? raw : {};
		const changes = migrateModels(data);
		const saved: Record<string, unknown> = { ...data, ...changes };
		const keyChanged = migrateApiKey(this.app, saved);
		const actionModels = isRecord(saved["actionModels"])
			? ({ ...saved["actionModels"] } as Record<string, string>)
			: {};
		this.settings = {
			...DEFAULT_SETTINGS,
			...(saved as Partial<AuralitePluginSettings>),
			actionModels,
		};
		if (keyChanged || Object.keys(changes).length) {
			try {
				// Persist only the migrated fields without rewriting telemetry or filling defaults.
				await this.saveData(saved);
			} catch {
				logger.warn(
					"Could not save migrated settings. Will retry on next load.",
				);
			}
		}

		// Load telemetry data if available
		if (data["telemetryData"]) {
			telemetry.loadTokenUsage(data["telemetryData"]);
		}
	}

	async saveSettings() {
		// Create a copy of settings for saving
		const dataToSave: Record<string, unknown> = { ...this.settings };

		// Add telemetry data to the settings object for persistence
		if (this.settings.TELEMETRY_ENABLED) {
			await telemetry.saveTokenUsage((telemetryData) => {
				dataToSave["telemetryData"] = telemetryData;
				return this.saveData(dataToSave);
			});
		} else {
			await this.saveData(dataToSave);
		}
	}

	async saveTranscriptionForDev(transcription: string) {
		const filePath = "dev/transcription.md";
		try {
			await this.saveTranscription(filePath, transcription);
		} catch (error) {
			logger.error("Error saving transcription", { error });
		}
	}

	async saveAudioRecording(
		recording: AudioRecording,
		sourcePath?: string,
	): Promise<string> {
		const filename = createRecordingFilename(recording, new Date());
		const attachmentPath =
			await this.app.fileManager.getAvailablePathForAttachment(
				filename,
				sourcePath,
			);
		const file = await this.app.vault.createBinary(
			attachmentPath,
			recording.buffer,
		);
		const link = this.app.fileManager.generateMarkdownLink(
			file,
			sourcePath ?? "",
		);

		return `!${link}`;
	}

	private async saveTranscription(filePath: string, transcription: string) {
		const file = this.app.vault.getAbstractFileByPath(filePath);
		if (isVaultFile(file)) {
			await this.app.vault.modify(file, transcription);
		} else {
			await this.app.vault.create(filePath, transcription);
		}
	}

	cancelOngoingOperation() {
		this.pushToTalkTask = undefined;
		this.currentTask?.cancel();
		this.currentTask = undefined;
	}

	public toggleTranscribe() {
		if (this.currentTask && this.currentTask instanceof TranscribeTask) {
			this.currentTask.stop();
			return;
		}

		void this.setupCurrentTask(
			new TranscribeTask(
				this,
				this.audioRecorder,
				this.contextBuilder,
				this.aiManager,
			),
		);
	}

	public toggleAssistant(): void {
		if (this.currentTask && this.currentTask instanceof AssistantTask) {
			this.currentTask.stop();
			return;
		}

		void this.setupCurrentTask(
			new AssistantTask(
				this,
				this.audioRecorder,
				this.contextBuilder,
				this.aiManager,
			),
		);
	}

	public toggleSilenceDetection(enabled: boolean) {
		this.settings.SILENCE_DETECTION_ENABLED = enabled;
		if (enabled && !this.silenceDetection) {
			this.initializeSilenceDetection();
		} else if (!enabled && this.silenceDetection) {
			this.silenceDetection.stop();
			this.silenceDetection = undefined;
		}
	}

	public updateSilenceDetectionOptions(
		options: Partial<SilenceDetectionOptions>,
	) {
		if (this.silenceDetection) {
			this.silenceDetection.updateOptions(options);
		}
	}

	/**
	 * Enable or disable telemetry collection
	 */
	public toggleTelemetry(enabled: boolean): void {
		telemetry.setEnabled(enabled);
		this.settings.TELEMETRY_ENABLED = enabled;
	}

	/**
	 * Enable or disable telemetry debug mode (detailed request/response logging)
	 */
	public toggleTelemetryDebugMode(enabled: boolean): void {
		telemetry.setDebugMode(enabled);
	}

	isTelemetryDebugMode() {
		return telemetry.isDebugMode();
	}

	/**
	 * Show the telemetry modal with usage statistics
	 */
	public showTelemetryModal(): void {
		new TelemetryModal(this.app).open();
	}

	/**
	 * Clear all collected telemetry data
	 */
	public async clearTelemetryData(): Promise<void> {
		await this.saveData({ ...this.settings, telemetryData: [] });
		telemetry.clearTokenUsage();
		this.settings.telemetryData = [];
	}

	public isBusy(): boolean {
		return !!this.currentTask;
	}

	public getCurrentTask(): TranscribeTask | AssistantTask | undefined {
		return this.currentTask;
	}

	public isAssistantActive(): boolean {
		return this.currentTask instanceof AssistantTask;
	}
}
