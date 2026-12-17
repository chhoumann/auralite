import type { App, Editor, EditorPosition, View } from "obsidian";
import type * as z from "zod/mini";
import type { AIManager } from "@/ai";
import { logger } from "@/logging";
import type AuralitePlugin from "@/main";
import type { ChatMessage, RequestTelemetryMetadata } from "@/openai";
import type { RecordingSession } from "@/RecordingSession";
import { renderTemplate } from "@/TemplateEngine";

export type EditorState = {
	activeView: View;
	activeEditor: Editor;
	cursor: EditorPosition;
	currentSelection: string;
	currentLine: string;
	currentFile: {
		name: string;
		path: string;
		content: string;
	};
};

export interface ActionContext {
	plugin: AuralitePlugin;
	app: App;
	ai: AIManager;
	results: Map<string, unknown>;
	abortSignal: AbortSignal;
	session?: RecordingSession;
	state: {
		editor: Partial<EditorState>;
	};
	/**
	 * The model to use for this action, if overridden.
	 */
	model?: string;
}

export abstract class Action<TInput extends z.ZodMiniObject> {
	abstract readonly description: string;

	/**
	 * Whether this action uses an LLM.
	 * Used to determine if per-action model selection should be shown in settings.
	 */
	readonly usesLLM: boolean = true;

	constructor(
		readonly id: string,
		readonly inputSchema: TInput,
		readonly systemPrompt: string,
		readonly supportsStreaming: boolean = false,
		readonly structuredOutput: boolean = true,
	) {}

	protected buildTelemetryMetadata(
		context: ActionContext,
	): RequestTelemetryMetadata {
		return {
			operation: `action_${this.id}`,
			actionId: this.id,
			sessionId: context.session?.id,
			fileName: context.state.editor.currentFile?.name,
			pluginVersion: context.plugin.manifest?.version,
		};
	}

	async execute(context: ActionContext): Promise<void> {
		context.abortSignal.throwIfAborted();
		await this.preExecute(context);
		context.abortSignal.throwIfAborted();

		const prompt = renderTemplate(this.systemPrompt, context.results);

		const msgs: ChatMessage[] = [
			{ role: "system", content: prompt },
			{
				role: "system",
				content: `## Context:\n${JSON.stringify(Object.fromEntries(context.results))}`,
			},
		];

		logger.debug("messages:", { msgs });
		const telemetryMeta = this.buildTelemetryMetadata(context);

		if (this.structuredOutput) {
			const input = await context.ai.createStructuredChatCompletion(
				this.inputSchema,
				msgs,
				context.model,
				context.abortSignal,
				telemetryMeta,
			);
			context.abortSignal.throwIfAborted();
			await this.performAction(input, context);
		} else if (this.supportsStreaming) {
			const stream = context.ai.createOpenAIChatCompletionStream(
				msgs,
				context.model,
				context.abortSignal,
				telemetryMeta,
			);
			await this.performActionStream(stream, context);
		} else {
			const response = await context.ai.createOpenAIChatCompletion(
				msgs,
				context.model,
				context.abortSignal,
				telemetryMeta,
			);
			context.abortSignal.throwIfAborted();
			await this.performAction(response, context);
		}
	}

	protected async preExecute(_context: ActionContext): Promise<void> {}

	protected abstract performAction(
		input: z.infer<TInput> | string,
		context: ActionContext,
	): Promise<void>;

	protected async performActionStream(
		_stream: AsyncIterable<string>,
		_context: ActionContext,
	): Promise<void> {
		throw new Error("Streaming not implemented for this action");
	}
}
