import type { AudioRecording } from "@/AudioRecorder";
import { FloatingBar } from "@/components/FloatingBar";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import { logger } from "@/logging";
import { isAbortError } from "@/RecordingSession";
import { Task } from "@/tasks/Task";
import { delay } from "@/utils";

declare const __IS_DEV__: boolean;

export class AssistantTask extends Task {
	private floatingBar: FloatingBar | null = null;
	private waveformVisualizer: WaveformVisualizer | null = null;

	override finish() {
		super.finish();
		this.waveformVisualizer?.stop();
		this.floatingBar?.remove();
	}

	protected setupEventListeners() {
		this.addEvent(
			this.audioRecorder,
			"recordingStarted",
			this.handleRecordingStarted.bind(this),
		);

		this.addEvent(this.audioRecorder, "recordingComplete", (data) => {
			void this.handleRecordingComplete(data);
		});

		this.addEvent(this.aiManager, "transcriptionComplete", (transcription) => {
			this.floatingBar?.setStatus(
				`Transcription: "${transcription.substring(0, 30)}..."`,
			);
		});

		this.addEvent(this.aiManager, "processingStarted", () => {
			this.floatingBar?.setStatus("Assistant is thinking...");
		});

		this.addEvent(this.aiManager, "actionPlanned", (action, contexts) => {
			this.floatingBar?.setStatus(
				`Planning action: ${action}\nContexts: ${contexts.join(", ")}`,
			);
		});

		this.addEvent(this.aiManager, "actionExecutionStarted", (action) => {
			this.floatingBar?.setStatus(`Executing action: ${action}`);
		});

		this.addEvent(this.aiManager, "editReviewStarted", () => {
			this.floatingBar?.hide(true);
		});

		this.addEvent(this.aiManager, "actionExecutionComplete", (action) => {
			this.floatingBar?.setStatus(`Completed action: ${action}`);
		});

		this.addEvent(this.aiManager, "processingComplete", () => {
			this.floatingBar?.hide();
		});

		this.addEvent(this.aiManager, "error", (error) => {
			this.floatingBar?.setStatus(`Error: ${error.message}`);
			this.status = "error";
			window.setTimeout(() => this.floatingBar?.hide(), 5000);
		});
	}

	protected handleRecordingStarted() {
		this.floatingBar = new FloatingBar(this.plugin.app.workspace.containerEl);
		const analyser = this.audioRecorder.getAnalyser();
		if (!analyser) {
			throw new Error("Analyser is undefined");
		}

		this.waveformVisualizer = new WaveformVisualizer(
			this.floatingBar.waveformContainer,
			analyser,
		);

		this.waveformVisualizer.start();
		this.floatingBar.show();
	}

	protected async handleRecordingComplete(data: AudioRecording) {
		this.waveformVisualizer?.stop();
		this.floatingBar?.setStatus("Transcribing...");
		try {
			const editorState = await this.contextBuilder.captureEditorState();
			this.session.throwIfAborted();
			const transcription = await this.aiManager.transcribeAudio(
				data,
				this.session,
			);
			this.session.throwIfAborted();
			if (__IS_DEV__) {
				await this.plugin.saveTranscriptionForDev(transcription);
			}
			this.session.throwIfAborted();
			await this.aiManager.run(transcription, editorState, this.session);
		} catch (error) {
			if (
				this.session.aborted ||
				this.status === "cancelled" ||
				isAbortError(error)
			) {
				return;
			}
			logger.error("Assistant failed", { error });
			this.status = "error";
			this.floatingBar?.setStatus("Assistant failed");
		} finally {
			if (!this.session.aborted && this.status !== "cancelled") {
				await delay(3000);
			}
			this.finish();
		}
	}
}
