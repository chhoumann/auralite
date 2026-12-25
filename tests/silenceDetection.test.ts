import { expect, test, vi } from "vitest";
import { SilenceDetection } from "../src/SilenceDetection";

test.each([30_000, 2 ** 31 + 1000])(
	"waits for %i ms of silence",
	(silenceDuration) => {
		vi.useFakeTimers();
		const requestAnimationFrame =
			vi.fn<(callback: FrameRequestCallback) => number>();
		vi.stubGlobal("window", {
			requestAnimationFrame,
			setTimeout,
			clearTimeout,
		});
		try {
			const detector = new SilenceDetection({
				silenceThreshold: 0.01,
				silenceDuration,
			});
			const detected = vi.fn();
			detector.on("silenceDetected", detected);
			detector.setAnalyser({
				frequencyBinCount: 1,
				getByteFrequencyData() {},
			} as unknown as AnalyserNode);
			detector.start();
			requestAnimationFrame.mock.calls[0][0](0);
			vi.advanceTimersByTime(silenceDuration - 1);
			expect(detected).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(detected).toHaveBeenCalledOnce();
		} finally {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	},
);
