import { TypedEvents } from "@/types/TypedEvents";

export interface SilenceDetectionOptions {
	silenceThreshold: number;
	silenceDuration: number;
}

interface SilenceDetectionEvents {
	silenceDetected: () => void;
}

export class SilenceDetection extends TypedEvents<SilenceDetectionEvents> {
	private silenceThreshold: number;
	private silenceDuration: number;
	private silenceTimer: number | null = null;
	private frame?: number;
	private analyser: AnalyserNode | null = null;

	constructor(options: SilenceDetectionOptions) {
		super();
		this.silenceThreshold = options.silenceThreshold;
		this.silenceDuration = options.silenceDuration;
	}

	setAnalyser(analyser: AnalyserNode) {
		this.analyser = analyser;
	}

	start() {
		if (!this.analyser) {
			throw new Error("Analyser not set");
		}

		const bufferLength = this.analyser.frequencyBinCount;
		const dataArray = new Uint8Array(bufferLength);

		const checkSilence = () => {
			if (!this.analyser) return;

			this.analyser.getByteFrequencyData(dataArray);
			const average =
				dataArray.reduce((sum, value) => sum + value, 0) / bufferLength;
			const normalizedAverage = average / 255;

			if (normalizedAverage < this.silenceThreshold) {
				this.startSilenceTimer();
			} else {
				this.resetSilenceTimer();
			}

			this.frame = window.requestAnimationFrame(checkSilence);
		};

		this.frame = window.requestAnimationFrame(checkSilence);
	}

	stop() {
		if (this.frame !== undefined) window.cancelAnimationFrame(this.frame);
		this.analyser = null;
		this.resetSilenceTimer();
	}

	private startSilenceTimer() {
		if (this.silenceTimer) return;

		// Browser timers take a signed 32-bit delay. Longer delays wrap to zero.
		const schedule = (remaining: number) => {
			const delay = Math.min(remaining, 2 ** 31 - 1);
			this.silenceTimer = window.setTimeout(() => {
				if (remaining > delay) schedule(remaining - delay);
				else this.trigger("silenceDetected");
			}, delay);
		};
		schedule(this.silenceDuration);
	}

	private resetSilenceTimer() {
		if (this.silenceTimer) {
			window.clearTimeout(this.silenceTimer);
			this.silenceTimer = null;
		}
	}

	updateOptions(options: Partial<SilenceDetectionOptions>) {
		if (options.silenceThreshold !== undefined) {
			this.silenceThreshold = options.silenceThreshold;
		}
		if (options.silenceDuration !== undefined) {
			this.silenceDuration = options.silenceDuration;
		}
	}
}
