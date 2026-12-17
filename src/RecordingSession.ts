import { generateRequestId } from "@/utils/session";

export function isAbortError(error: unknown): boolean {
	return (
		(error instanceof Error ||
			(typeof DOMException !== "undefined" && error instanceof DOMException)) &&
		error.name === "AbortError"
	);
}

export function getAbortError(signal: AbortSignal): Error {
	if (isAbortError(signal.reason)) {
		return signal.reason as Error;
	}
	return new DOMException("Operation aborted", "AbortError");
}

export class RecordingSession {
	readonly id: string;
	private readonly controller = new AbortController();

	constructor(id: string = generateRequestId()) {
		this.id = id;
	}

	get signal(): AbortSignal {
		return this.controller.signal;
	}

	get aborted(): boolean {
		return this.controller.signal.aborted;
	}

	abort(reason?: unknown): void {
		if (this.controller.signal.aborted) return;
		if (reason !== undefined) {
			this.controller.abort(reason);
		} else {
			this.controller.abort(
				new DOMException("Operation aborted", "AbortError"),
			);
		}
	}

	throwIfAborted(): void {
		this.controller.signal.throwIfAborted();
	}
}
