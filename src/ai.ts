import * as z from "zod/mini";
import type { AudioRecording } from "@/AudioRecorder";
import type { EditorState } from "@/actions/Action";
import type AuralitePlugin from "@/main";
import { removeWhitespace } from "@/utils";
import { flattenQuickAddChoices } from "@/utils/quickadd";
import { generateRequestId, getOrCreateSessionId } from "@/utils/session";
import { type TelemetryContext, withTelemetry } from "@/utils/withTelemetry";
import type { ContextBuilder } from "./ContextBuilder";
import { logger } from "./logging";
import type { ChatMessage, OpenAIClient } from "./openai";
import { telemetry } from "./telemetry";
import { TypedEvents } from "./types/TypedEvents";

interface AIManagerEvents {
	processingStarted: () => void;
	transcriptionComplete: (transcription: string) => void;
	actionPlanned: (action: string, contexts: string[]) => void;
	actionExecutionStarted: (action: string) => void;
	actionExecutionComplete: (action: string) => void;
	processingComplete: () => void;
	error: (error: Error) => void;
}

export class AIManager extends TypedEvents<AIManagerEvents> {
	abortController: AbortController | null = null;

	constructor(
		private plugin: AuralitePlugin,
		private actionIds: string[],
		private oai: OpenAIClient,
		private contextBuilder: ContextBuilder,
	) {
		super();
	}

	async transcribeAudio(audioData: AudioRecording): Promise<string> {
		this.abortController = new AbortController();

		// Use the selected transcription model from settings
		const model = this.plugin.settings.TRANSCRIPTION_MODEL;
		const requestId = telemetry.startRecording(model, "transcription");

		try {
			const text = await this.oai.transcribe(
				model,
				audioData,
				this.abortController.signal,
			);
			telemetry.finishRecording(requestId, {
				promptTokens: 0,
				completionTokens: telemetry.estimateTokenCount(text),
				response: telemetry.isDebugMode() ? { text } : undefined,
			});
			this.trigger("transcriptionComplete", text);
			return text;
		} catch (error: unknown) {
			// Record error in telemetry
			if (error instanceof Error) {
				telemetry.finishRecording(requestId, {
					promptTokens: 0,
					completionTokens: 0,
					error: error,
				});
			}
			throw error;
		}
	}

	/**
	 * Get the model to use for a given action, falling back to global if not set.
	 */
	getModelForAction(actionId: string): string {
		return (
			this.plugin.settings.actionModels?.[actionId] ||
			this.plugin.settings.OPENAI_MODEL
		);
	}

	async executeAction(
		action: string,
		initialInput: Map<string, unknown>,
		editorState: Partial<EditorState>,
	) {
		this.abortController = new AbortController();
		const context = this.contextBuilder.build(this, initialInput, editorState);
		context.abortSignal = this.abortController.signal;

		// Attach the model to use for this action to the context
		context.model = this.getModelForAction(action);

		try {
			await this.plugin.actionManager.executeAction(action, context);
		} catch (error: unknown) {
			if (error instanceof Error && error.name === "AbortError") {
				logger.error("Action was cancelled", { error });
			} else {
				throw error;
			}
		}
	}

	async run(userInput: string, editorState: Partial<EditorState>) {
		this.trigger("processingStarted");

		const context: TelemetryContext = {
			sessionId: getOrCreateSessionId(),
			actionId: "run_operation",
			requestId: generateRequestId(),
			fileName: editorState?.currentFile?.name,
			pluginVersion: this.plugin.manifest?.version,
		};

		await withTelemetry(
			"run_operation",
			this.plugin.settings.OPENAI_MODEL,
			context,
			async (requestId, _ctx) => {
				const actionsList = this.actionIds.map(
					(actionId) =>
						` - ${actionId}: ${this.plugin.actionManager?.getAction(actionId)?.description}`,
				);

				// --- QuickAdd prompt enhancement ---
				const quickAddSection = buildQuickAddPromptSection(this.plugin);
				// --- End QuickAdd prompt enhancement ---

				const actionsPrompt = removeWhitespace(
					`The action to take. Here are the available actions:\n${actionsList.join("\n")}${quickAddSection}`,
				);

				const possibleContexts = {
					currentFile: "The current file, including name and contents",
					currentLine: "The current line",
					currentSelection: "The current selection",
				} as const;

				type PossibleContexts = keyof typeof possibleContexts;

				const actionSchema = z.strictObject({
					action: z
						.enum(this.actionIds as [string, ...string[]])
						.check(z.describe(actionsPrompt)),
					necessaryContexts: z
						.array(
							z.enum(
								Object.keys(possibleContexts) as [
									PossibleContexts,
									...PossibleContexts[],
								],
							),
						)
						.check(
							z.describe(
								`The necessary context to execute the action.\nOnly include the context that is necessary to execute the action.\nHere are the available contexts:\n${Object.entries(
									possibleContexts,
								)
									.map(([key, value]) => `- ${key}: ${value}`)
									.join("\n")}`,
							),
						),
					useEditMode: z
						.nullable(z.boolean())
						.check(
							z.describe(
								"Whether to use the edit mode for faster completions. Only set to true if this involves editing an existing file with moderate to substantial changes. Use null if unsure.",
							),
						),
				});

				const actionResult = await this.createStructuredChatCompletion(
					actionSchema,
					[
						{
							role: "system",
							content: "You are an assistant that can execute actions",
						},
						{
							role: "user",
							content: userInput,
						},
					],
				);

				const necessaryContexts = actionResult.necessaryContexts;

				this.trigger("actionPlanned", actionResult.action, necessaryContexts);

				const input = new Map<string, unknown>();

				// Filter contexts to those present in editorState
				const validContextKeys = necessaryContexts.filter(
					(key) => key in editorState,
				) as Array<keyof Partial<EditorState>>;

				// Add contexts to input
				for (const key of validContextKeys) {
					input.set(key, editorState[key]);
				}

				// Add additional inputs
				input.set("action", actionResult.action);
				input.set(
					"actionDescription",
					this.plugin.actionManager.getAction(actionResult.action)?.description,
				);
				input.set("userInput", userInput);

				input.set(
					"useEditMode",
					actionResult.useEditMode ??
						this.plugin.settings.USE_EDIT_MODE_BY_DEFAULT,
				);

				logger.debug("input", { input });

				// Execute the action
				this.trigger("actionExecutionStarted", actionResult.action);
				await this.executeAction(actionResult.action, input, editorState);
				this.trigger("actionExecutionComplete", actionResult.action);

				// Record successful completion of the entire run operation
				// We'll collect telemetry from the context results
				telemetry.finishRecording(requestId, {
					promptTokens: telemetry.estimateTokenCount(userInput),
					completionTokens: telemetry.estimateTokenCount(
						JSON.stringify(Object.fromEntries(input)),
					),
					response: telemetry.isDebugMode()
						? {
								action: actionResult.action,
								contexts: necessaryContexts,
							}
						: undefined,
				});

				this.trigger("processingComplete");
			},
			() => ({
				requestPayload: telemetry.isDebugMode() ? { userInput } : undefined,
			}),
		);
	}

	async createStructuredChatCompletion<TSchema extends z.ZodMiniObject>(
		schema: TSchema,
		messages: ChatMessage[],
		modelOverride?: string,
	): Promise<z.infer<TSchema>> {
		return this.complete(messages, modelOverride, {
			schema: z.toJSONSchema(schema, { target: "draft-7" }),
			parse: (text) => schema.parse(JSON.parse(text)),
		});
	}

	async createOpenAIChatCompletion(
		messages: ChatMessage[],
		predictedContent?: string,
		modelOverride?: string,
	) {
		return this.complete(messages, modelOverride, {
			prediction: predictedContent,
			parse: (text) => text,
		});
	}

	private async complete<T>(
		messages: ChatMessage[],
		modelOverride: string | undefined,
		options: {
			schema?: object;
			prediction?: string;
			parse: (content: string) => T;
		},
	): Promise<T> {
		this.abortController = new AbortController();
		const { signal } = this.abortController;
		const model = modelOverride || this.plugin.settings.OPENAI_MODEL;
		const operation = options.schema
			? "structured_completion"
			: "chat_completion";
		// Predicted outputs are only supported on the GPT-4o and GPT-4.1 families.
		const prediction = [
			"gpt-4o",
			"gpt-4o-mini",
			"gpt-4.1",
			"gpt-4.1-mini",
		].includes(model)
			? options.prediction
			: undefined;
		return withTelemetry(
			operation,
			model,
			{
				sessionId: getOrCreateSessionId(),
				actionId: operation,
				requestId: generateRequestId(),
				pluginVersion: this.plugin.manifest?.version,
			},
			async (requestId) => {
				const response = await this.oai.complete({
					messages,
					model,
					signal,
					schema: options.schema,
					prediction,
				});
				const parsed = options.parse(response.content);
				telemetry.finishRecording(requestId, {
					promptTokens:
						response.usage?.prompt_tokens ??
						telemetry.estimateTokenCount(JSON.stringify(messages)),
					completionTokens:
						response.usage?.completion_tokens ??
						telemetry.estimateTokenCount(response.content),
					totalTokens: response.usage?.total_tokens,
					response: telemetry.isDebugMode() ? response : undefined,
				});
				return parsed;
			},
			() => ({
				editMode: !!prediction,
				requestPayload: telemetry.isDebugMode() ? { messages } : undefined,
			}),
		);
	}

	async *createOpenAIChatCompletionStream(
		messages: ChatMessage[],
		model: string = this.plugin.settings.OPENAI_MODEL,
	) {
		this.abortController = new AbortController();
		const { signal } = this.abortController;
		const requestId = telemetry.startRecording(
			model,
			"chat_completion_stream",
			{
				sessionId: getOrCreateSessionId(),
				actionId: "chat_completion_stream",
				requestId: generateRequestId(),
				pluginVersion: this.plugin.manifest?.version,
			},
			{
				isStreaming: true,
				requestPayload: telemetry.isDebugMode() ? { messages } : undefined,
			},
		);
		let content = "";
		let error: Error | undefined;
		try {
			for await (const text of this.oai.stream({ messages, model, signal })) {
				content += text;
				yield text;
			}
		} catch (cause) {
			error = cause instanceof Error ? cause : new Error(String(cause));
			throw cause;
		} finally {
			telemetry.finishRecording(requestId, {
				promptTokens: telemetry.estimateTokenCount(JSON.stringify(messages)),
				completionTokens: telemetry.estimateTokenCount(content),
				error,
			});
		}
	}

	cancel() {
		this.abortController?.abort();
		this.abortController = null;
	}
}

function buildQuickAddPromptSection(plugin: AuralitePlugin): string {
	const quickAddAction = plugin.actionManager.getAction("quickadd");
	const quickAddPlugin = plugin.app.plugins?.plugins?.quickadd;
	if (!quickAddAction || !quickAddPlugin?.settings?.choices) return "";
	const allQuickAddChoices = flattenQuickAddChoices(
		quickAddPlugin.settings.choices,
	);
	if (allQuickAddChoices.length === 0) return "";
	return `\nYou can invoke the following QuickAdd actions by name:\n${allQuickAddChoices.map(({ fullPath }) => `- ${fullPath}`).join("\n")}\nIf the user's request matches or is best handled by one of these, select the QuickAdd action and specify the corresponding choice name.\nIf the user's request explicitly mentions a QuickAdd action, select the QuickAdd action and specify the corresponding choice name.`;
}
