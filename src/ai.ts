import * as z from "zod/mini";
import type { AudioRecording } from "@/AudioRecorder";
import type { EditorState } from "@/actions/Action";
import type AuralitePlugin from "@/main";
import { RecordingSession } from "@/RecordingSession";
import { removeWhitespace } from "@/utils";
import { flattenQuickAddChoices } from "@/utils/quickadd";
import type { ContextBuilder } from "./ContextBuilder";
import { logger } from "./logging";
import type {
	ChatMessage,
	OpenAIClient,
	RequestTelemetryMetadata,
} from "./openai";
import { TypedEvents } from "./types/TypedEvents";

interface AIManagerEvents {
	processingStarted: () => void;
	transcriptionComplete: (transcription: string) => void;
	actionPlanned: (action: string, contexts: string[]) => void;
	actionExecutionStarted: (action: string) => void;
	editReviewStarted: () => void;
	actionExecutionComplete: (action: string) => void;
	processingComplete: () => void;
	error: (error: Error) => void;
}

export class AIManager extends TypedEvents<AIManagerEvents> {
	constructor(
		private plugin: AuralitePlugin,
		private actionIds: string[],
		private oai: OpenAIClient,
		private contextBuilder: ContextBuilder,
	) {
		super();
	}

	async transcribeAudio(
		audioData: AudioRecording,
		session: RecordingSession = new RecordingSession(),
	): Promise<string> {
		session.throwIfAborted();
		const model = this.plugin.settings.TRANSCRIPTION_MODEL;
		const text = await this.oai.transcribe(model, audioData, session.signal, {
			operation: "transcription",
			sessionId: session.id,
			actionId: "transcription",
			pluginVersion: this.plugin.manifest?.version,
		});
		session.throwIfAborted();
		this.trigger("transcriptionComplete", text);
		return text;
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
		session: RecordingSession = new RecordingSession(),
	) {
		session.throwIfAborted();
		const context = this.contextBuilder.build(
			this,
			initialInput,
			editorState,
			session,
		);

		// Attach the model to use for this action to the context
		context.model = this.getModelForAction(action);

		await this.plugin.actionManager.executeAction(action, context);
	}

	async run(
		userInput: string,
		editorState: Partial<EditorState>,
		session: RecordingSession = new RecordingSession(),
	) {
		session.throwIfAborted();
		this.trigger("processingStarted");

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
			undefined,
			session.signal,
			{
				operation: "action_planning",
				sessionId: session.id,
				actionId: "action_planning",
				fileName: editorState?.currentFile?.name,
				pluginVersion: this.plugin.manifest?.version,
			},
		);

		session.throwIfAborted();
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

		logger.debug("input", { input });

		session.throwIfAborted();
		// Execute the action
		this.trigger("actionExecutionStarted", actionResult.action);
		await this.executeAction(actionResult.action, input, editorState, session);
		session.throwIfAborted();
		this.trigger("actionExecutionComplete", actionResult.action);
		this.trigger("processingComplete");
	}

	async createStructuredChatCompletion<TSchema extends z.ZodMiniObject>(
		schema: TSchema,
		messages: ChatMessage[],
		modelOverride?: string,
		signal?: AbortSignal,
		telemetryMeta?: RequestTelemetryMetadata,
	): Promise<z.infer<TSchema>> {
		return this.complete(messages, modelOverride, {
			schema: z.toJSONSchema(schema, { target: "draft-7" }),
			parse: (text) => schema.parse(JSON.parse(text)),
			signal,
			telemetry: telemetryMeta,
		});
	}

	async createOpenAIChatCompletion(
		messages: ChatMessage[],
		modelOverride?: string,
		signal?: AbortSignal,
		telemetryMeta?: RequestTelemetryMetadata,
	) {
		return this.complete(messages, modelOverride, {
			parse: (text) => text,
			signal,
			telemetry: telemetryMeta,
		});
	}

	private async complete<T>(
		messages: ChatMessage[],
		modelOverride: string | undefined,
		options: {
			schema?: object;
			parse: (content: string) => T;
			signal?: AbortSignal;
			telemetry?: RequestTelemetryMetadata;
		},
	): Promise<T> {
		const signal = options.signal ?? new AbortController().signal;
		signal.throwIfAborted();
		const model = modelOverride || this.plugin.settings.OPENAI_MODEL;
		const response = await this.oai.complete({
			messages,
			model,
			signal,
			schema: options.schema,
			telemetry: {
				pluginVersion: this.plugin.manifest?.version,
				...options.telemetry,
			},
		});
		signal.throwIfAborted();
		return options.parse(response.content);
	}

	async *createOpenAIChatCompletionStream(
		messages: ChatMessage[],
		model: string = this.plugin.settings.OPENAI_MODEL,
		signal: AbortSignal = new AbortController().signal,
		telemetryMeta?: RequestTelemetryMetadata,
	) {
		signal.throwIfAborted();
		for await (const text of this.oai.stream({
			messages,
			model,
			signal,
			telemetry: {
				pluginVersion: this.plugin.manifest?.version,
				...telemetryMeta,
			},
		})) {
			signal.throwIfAborted();
			yield text;
		}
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
