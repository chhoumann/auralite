import { type EventRef, Events } from "obsidian";

export class TypedEvents<T> extends Events {
	/**
	 * @private
	 * @deprecated This property is for internal typing purposes only.
	 * Do not access or use this property under any circumstances.
	 * It is not part of the public API and may be removed without notice.
	 * @internal
	 */
	readonly __events!: T;

	// @ts-expect-error Narrow Obsidian's stringly-typed Events.on to typed event maps.
	override on<K extends keyof T>(
		event: K,
		callback: T[K] extends (...args: never[]) => void ? T[K] : never,
		ctx?: unknown,
	): EventRef {
		return super.on(
			event as string,
			callback as (...data: unknown[]) => unknown,
			ctx,
		);
	}

	// @ts-expect-error Narrow Obsidian's stringly-typed Events.off to typed event maps.
	override off<K extends keyof T>(
		event: K,
		callback: T[K] extends (...args: never[]) => void ? T[K] : never,
	): void {
		super.off(event as string, callback as (...data: unknown[]) => unknown);
	}

	// @ts-expect-error Narrow Obsidian's stringly-typed Events.trigger to typed event maps.
	override trigger<K extends keyof T>(
		event: K,
		...args: T[K] extends (...args: infer P) => void ? P : never
	): void {
		super.trigger(event as string, ...args);
	}
}
