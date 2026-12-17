import type * as z from "zod/mini";
import type { Action, ActionContext } from "./Action";

export class ActionManager {
	private actions: Map<string, Action<z.ZodMiniObject>> = new Map();

	registerAction<T extends z.ZodMiniObject>(action: Action<T>): void {
		this.actions.set(action.id, action);
	}

	getAction(id: string): Action<z.ZodMiniObject> | undefined {
		return this.actions.get(id);
	}

	getAllActionIds(): string[] {
		return Array.from(this.actions.keys());
	}

	getAllActions(): Action<z.ZodMiniObject>[] {
		return Array.from(this.actions.values());
	}

	async executeAction(id: string, context: ActionContext): Promise<void> {
		const action = this.getAction(id);
		if (!action) {
			throw new Error(`Action with id '${id}' not found`);
		}
		context.abortSignal.throwIfAborted();
		await action.execute(context);
	}

	async executeMultipleActions(
		actionIds: string[],
		context: ActionContext,
		parallel = false,
	): Promise<void> {
		if (parallel) {
			await Promise.all(actionIds.map((id) => this.executeAction(id, context)));
			return;
		}
		for (const id of actionIds) {
			context.abortSignal.throwIfAborted();
			await this.executeAction(id, context);
		}
	}
}
