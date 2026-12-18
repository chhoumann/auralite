import { type EventRef, type Events, Notice } from "obsidian";
import type AuralitePlugin from "@/main";
import { RecordingSession } from "@/RecordingSession";
import { TypedEvents } from "@/types/TypedEvents";
import type { AudioRecorder } from "../AudioRecorder";
import type { AIManager } from "../ai";
import type { ContextBuilder } from "../ContextBuilder";

interface TaskEventMap {
	taskStarted: () => void;
	taskFinished: () => void;
}

type EventProducer = Task | AudioRecorder | AIManager;

type Status =
	| "not started"
	| "started"
	| "stopped"
	| "finished"
	| "cancelled"
	| "error";

export abstract class Task extends TypedEvents<TaskEventMap> {
	public status: Status = "not started";
	public readonly session: RecordingSession;

	protected eventRefs: Map<EventProducer, EventRef[]> = new Map();

	constructor(
		protected plugin: AuralitePlugin,
		protected audioRecorder: AudioRecorder,
		protected contextBuilder: ContextBuilder,
		protected aiManager: AIManager,
		session: RecordingSession = new RecordingSession(),
	) {
		super();
		this.session = session;
		this.setupEventListeners();
	}

	async start(): Promise<void> {
		this.status = "started";
		this.trigger("taskStarted");
		this.addEvent(this.audioRecorder, "error", () => {
			new Notice(
				"Auralite could not record audio. Check microphone permissions.",
			);
			this.finish();
		});
		await this.audioRecorder.start();
	}

	stop(): void {
		if (this.status !== "started") return;
		if (!this.audioRecorder.isRecording()) {
			this.cancel();
			return;
		}
		this.status = "stopped";
		this.audioRecorder.stop();
	}

	cancel(): void {
		this.session.abort();
		try {
			this.audioRecorder.cancel();
		} finally {
			this.finish();
			this.status = "cancelled";
		}
	}

	finish(): void {
		if (this.status === "cancelled" || this.status === "finished") return;
		for (const [producer, refs] of this.eventRefs) {
			for (const ref of refs) {
				producer.offref(ref);
			}
		}
		this.eventRefs.clear();
		this.status = "finished";
		this.trigger("taskFinished");
	}

	protected abstract setupEventListeners(): void;

	protected addEvent<P extends EventProducer, E extends keyof P["__events"]>(
		producer: P,
		event: E,
		listener: P["__events"][E],
	): void {
		const ref = (producer as Events).on(
			String(event),
			listener as (...data: unknown[]) => void,
		);
		this._addEvent(ref, producer);
	}

	private _addEvent(ref: EventRef, producer: EventProducer): void {
		if (!this.eventRefs.has(producer)) {
			this.eventRefs.set(producer, []);
		}

		const refs = this.eventRefs.get(producer);

		if (!refs) {
			throw new Error(
				`EventRefs for producer not found. Producer: ${producer.constructor.name}`,
			);
		}

		refs.push(ref);
	}
}
