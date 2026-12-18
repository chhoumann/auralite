import type { AudioRecording } from "@/AudioRecorder";
import type { EditorState } from "@/actions/Action";
import { FloatingBar } from "@/components/FloatingBar";
import { WaveformVisualizer } from "@/components/WaveformVisualizer";
import { logger } from "@/logging";
import { isAbortError } from "@/RecordingSession";
import { appendRecordingEmbed } from "@/recordings";
import { delay } from "@/utils";
import { Task } from "./Task";

export class TranscribeTask extends Task {
	private editorState: Partial<EditorState> | undefined;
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

		this.addEvent(
			this.audioRecorder,
			"recordingStopped",
			this.handleRecordingStopped.bind(this),
		);

		this.addEvent(this.audioRecorder, "recordingComplete", (recording) => {
			void this.handleRecordingComplete(recording);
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

	protected handleRecordingStopped() {
		this.waveformVisualizer?.stop();
		this.floatingBar?.setStatus("Finished recording");
	}

	protected async handleRecordingComplete(recording: AudioRecording) {
		try {
			this.editorState = await this.contextBuilder.captureEditorState();
			this.session.throwIfAborted();
			if (!this.editorState.cursor || !this.editorState.activeEditor) {
				throw new Error("No cursor or active editor found");
			}

			let recordingEmbed: string | undefined;
			if (this.plugin.settings.SAVE_AUDIO_RECORDINGS) {
				recordingEmbed = await this.plugin.saveAudioRecording(
					recording,
					this.editorState.currentFile?.path,
				);
			}

			this.session.throwIfAborted();
			this.floatingBar?.setStatus("Transcribing...");
			const transcription = await this.aiManager.transcribeAudio(
				recording,
				this.session,
			);
			this.session.throwIfAborted();
			const content = appendRecordingEmbed(transcription, recordingEmbed);

			this.editorState.activeEditor.replaceRange(
				content,
				this.editorState.cursor,
			);
			this.floatingBar?.setStatus("Added to editor");
		} catch (error) {
			if (
				this.session.aborted ||
				this.status === "cancelled" ||
				isAbortError(error)
			) {
				return;
			}
			logger.error("Error handling completed recording:", { error });
			this.status = "error";
			this.floatingBar?.setStatus("Error transcribing");
		} finally {
			if (!this.session.aborted && this.status !== "cancelled") {
				await delay(3000);
			}
			this.finish();
		}
	}
}
