import { logger } from "./logging";
import { TypedEvents } from "./types/TypedEvents";

interface AudioRecorderEvents {
	dataAvailable: (data: Blob) => void;
	recordingComplete: (data: AudioRecording) => void;
	recordingStarted: () => void;
	recordingStopped: () => void;
	error: (error: unknown) => void;
}

export interface AudioRecording {
	buffer: ArrayBuffer;
	fileExtension: string;
}

export class AudioRecorder extends TypedEvents<AudioRecorderEvents> {
	private mediaRecorder: MediaRecorder | null = null;
	private audioChunks: Blob[] = [];
	private stream: MediaStream | null = null;
	private pendingStart: symbol | null = null;
	private audioContext: AudioContext | null = null;
	private analyser: AnalyserNode | null = null;

	private getMimeTypeExtension(mimeType: string): string {
		const mimeToExtMap: { [key: string]: string } = {
			"audio/webm": "webm",
			"audio/ogg": "ogg",
			"audio/wav": "wav",
			"audio/mpeg": "mp3",
			"audio/mp4": "mp4",
			"audio/x-m4a": "m4a",
			"audio/flac": "flac",
		};

		// Remove codecs information if present
		const baseMimeType = mimeType.split(";")[0];
		return mimeToExtMap[baseMimeType] || "webm"; // Default to 'webm' if unknown
	}

	private handleDataAvailable = (event: BlobEvent) => {
		this.audioChunks.push(event.data);
		this.trigger("dataAvailable", event.data);
	};

	private handleStop = () => {
		void this.completeStop();
	};

	private async completeStop() {
		const recorder = this.mediaRecorder;
		if (!recorder) return;
		const mimeType = recorder.mimeType || "audio/webm";
		const fileExtension = this.getMimeTypeExtension(mimeType);
		const audio = new Blob(this.audioChunks, { type: mimeType });
		this.releaseMicrophone();
		this.trigger("recordingStopped");
		try {
			const buffer = await audio.arrayBuffer();
			if (this.mediaRecorder !== recorder) return;
			this.reset();
			this.trigger("recordingComplete", { buffer, fileExtension });
		} catch (error) {
			if (this.mediaRecorder === recorder) this.handleError(error);
		}
	}

	private handleError = (error: unknown) => {
		this.reset();
		logger.error("Error recording audio", { error });
		this.trigger("error", error);
	};

	private releaseMicrophone() {
		for (const track of this.stream?.getTracks() ?? []) track.stop();
		this.stream = null;
		if (this.audioContext && this.audioContext.state !== "closed") {
			void this.audioContext.close();
		}
		this.audioContext = null;
		this.analyser = null;
	}

	private reset() {
		this.pendingStart = null;
		this.mediaRecorder?.removeEventListener(
			"dataavailable",
			this.handleDataAvailable,
		);
		this.mediaRecorder?.removeEventListener("stop", this.handleStop);
		this.mediaRecorder?.removeEventListener("error", this.handleError);
		this.mediaRecorder = null;
		this.audioChunks = [];
		this.releaseMicrophone();
	}

	async start(): Promise<void> {
		if (this.mediaRecorder || this.pendingStart) {
			throw new Error("Recording is already in progress");
		}

		const request = Symbol();
		this.pendingStart = request;
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			// A permission prompt can outlive the task that opened it.
			if (this.pendingStart !== request) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			this.stream = stream;
			this.mediaRecorder = new MediaRecorder(stream);
			this.mediaRecorder.addEventListener(
				"dataavailable",
				this.handleDataAvailable,
			);
			this.mediaRecorder.addEventListener("stop", this.handleStop);
			this.mediaRecorder.addEventListener("error", this.handleError);

			this.audioContext = new AudioContext();
			const source = this.audioContext.createMediaStreamSource(stream);
			this.analyser = this.audioContext.createAnalyser();
			this.analyser.fftSize = 256;
			source.connect(this.analyser);

			this.mediaRecorder.start();
			this.trigger("recordingStarted");
			this.pendingStart = null;
		} catch (error) {
			if (this.pendingStart === request) this.handleError(error);
		}
	}

	stop() {
		if (!this.isRecording()) return;
		try {
			this.mediaRecorder?.stop();
		} finally {
			this.releaseMicrophone();
		}
	}

	cancel() {
		try {
			if (this.isRecording()) this.mediaRecorder?.stop();
		} finally {
			this.reset();
		}
	}

	isRecording(): boolean {
		return (
			this.mediaRecorder !== null && this.mediaRecorder.state === "recording"
		);
	}

	getAnalyser(): AnalyserNode | null {
		return this.analyser;
	}
}
