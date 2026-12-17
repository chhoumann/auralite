import * as z from "zod/mini";
import { logger } from "@/logging";
import { Action, type ActionContext } from "./Action";

export class NoopAction extends Action<typeof NoopAction.inputSchema> {
	readonly description =
		"This action does nothing and is used when no specific action is required.";
	override readonly usesLLM = false;

	static inputSchema = z.strictObject({});

	constructor() {
		super(
			"none",
			NoopAction.inputSchema,
			"This action does nothing and is used when no specific action is required.",
		);
	}

	override async execute(context: ActionContext): Promise<void> {
		context.abortSignal.throwIfAborted();
		await this.performAction({}, context);
	}

	protected async performAction(
		_input: z.infer<typeof NoopAction.inputSchema>,
		_context: ActionContext,
	): Promise<void> {
		// This action intentionally does nothing
		logger.debug("Noop action executed");
	}
}
