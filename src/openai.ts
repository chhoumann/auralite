import type { AudioRecording } from "./AudioRecorder";
import { type Telemetry, telemetry } from "./telemetry";
import { generateRequestId, getOrCreateSessionId } from "./utils/session";
import { withTelemetry } from "./utils/withTelemetry";

export interface ChatMessage {
	role: "system" | "user";
	content: string;
}

export interface RequestTelemetryMetadata {
	operation?: string;
	sessionId?: string;
	actionId?: string;
	fileName?: string;
	pluginVersion?: string;
}

interface ChatRequest {
	model: string;
	messages: ChatMessage[];
	signal: AbortSignal;
	telemetry?: RequestTelemetryMetadata;
}

interface CompletionOptions extends ChatRequest {
	schema?: object;
}

interface Usage {
	prompt_tokens: number;
	completion_tokens: number;
	total_tokens: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readUsage(usage: unknown): Usage | undefined {
	if (
		isRecord(usage) &&
		typeof usage["prompt_tokens"] === "number" &&
		typeof usage["completion_tokens"] === "number" &&
		typeof usage["total_tokens"] === "number"
	) {
		return {
			prompt_tokens: usage["prompt_tokens"],
			completion_tokens: usage["completion_tokens"],
			total_tokens: usage["total_tokens"],
		};
	}
}

function checkFinish(reason: unknown) {
	if (reason === "length") throw new Error("OpenAI truncated the response");
	if (reason === "content_filter")
		throw new Error("OpenAI filtered the response");
}

// Network chunks can split both UTF-8 characters and SSE event boundaries.
async function* events(
	body: ReadableStream<Uint8Array>,
): AsyncGenerator<unknown> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let pending = "";
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) throw new Error("OpenAI stream ended before [DONE]");
			const frames = (pending + decoder.decode(value, { stream: true })).split(
				/\r?\n\r?\n/,
			);
			pending = frames.pop() ?? "";
			for (const frame of frames) {
				const data = frame
					.split(/\r?\n/)
					.filter((line) => line.startsWith("data:"))
					.map((line) => line.slice(5).trimStart())
					.join("\n");
				if (data === "[DONE]") return;
				if (data) yield JSON.parse(data) as unknown;
			}
		}
	} finally {
		await reader.cancel();
	}
}

export class OpenAIClient {
	constructor(
		private readonly getApiKey: () => string,
		private readonly telemetryRecorder: Telemetry = telemetry,
	) {}

	private requireApiKey(): string {
		const key = this.getApiKey().trim();
		if (!key) throw new Error("Set an OpenAI API key in Auralite settings");
		return key;
	}

	private buildTelemetryContext(
		operation: string,
		meta?: RequestTelemetryMetadata,
	) {
		return {
			sessionId: meta?.sessionId ?? getOrCreateSessionId(),
			actionId: meta?.actionId ?? operation,
			requestId: generateRequestId(),
			fileName: meta?.fileName,
			pluginVersion: meta?.pluginVersion,
		};
	}

	private async post(
		path: string,
		body: FormData | Record<string, unknown>,
		signal: AbortSignal,
	) {
		const key = this.requireApiKey();
		const headers = new Headers({ Authorization: `Bearer ${key}` });
		if (!(body instanceof FormData))
			headers.set("Content-Type", "application/json");
		const response = await fetch(`https://api.openai.com/v1/${path}`, {
			method: "POST",
			headers,
			body: body instanceof FormData ? body : JSON.stringify(body),
			signal,
		});
		if (!response.ok) {
			// Server error messages can include parts of the API key. Keep them out of telemetry.
			const reason =
				response.status === 401 ? "Check your API key" : response.statusText;
			throw new Error(
				`OpenAI ${path} failed (HTTP ${response.status}) ${reason}`.trim(),
			);
		}
		return response;
	}

	async transcribe(
		model: string,
		audio: AudioRecording,
		signal: AbortSignal,
		telemetryMeta?: RequestTelemetryMetadata,
	): Promise<string> {
		signal.throwIfAborted();
		this.requireApiKey();
		const operation = telemetryMeta?.operation ?? "transcription";
		return withTelemetry(
			operation,
			model,
			this.buildTelemetryContext(operation, telemetryMeta),
			async (requestId) => {
				const body = new FormData();
				body.append("model", model);
				body.append(
					"file",
					new Blob([audio.buffer]),
					`audio.${audio.fileExtension}`,
				);
				const response = await this.post("audio/transcriptions", body, signal);
				const result: unknown = await response.json();
				const text = isRecord(result) ? result["text"] : undefined;
				if (typeof text !== "string")
					throw new Error("Missing OpenAI transcription");
				signal.throwIfAborted();
				this.telemetryRecorder.finishRecording(requestId, {
					estimatedUsage: true,
					promptTokens: 0,
					completionTokens: this.telemetryRecorder.estimateTokenCount(text),
					response: this.telemetryRecorder.isDebugMode() ? { text } : undefined,
				});
				return text;
			},
			undefined,
			this.telemetryRecorder,
		);
	}

	async complete({
		model,
		messages,
		signal,
		schema,
		telemetry: telemetryMeta,
	}: CompletionOptions) {
		signal.throwIfAborted();
		this.requireApiKey();
		const operation =
			telemetryMeta?.operation ??
			(schema ? "structured_completion" : "chat_completion");
		return withTelemetry(
			operation,
			model,
			this.buildTelemetryContext(operation, telemetryMeta),
			async (requestId) => {
				const response = await this.post(
					"chat/completions",
					{
						model,
						messages,
						...(schema && {
							response_format: {
								type: "json_schema",
								json_schema: { name: "response", strict: true, schema },
							},
						}),
					},
					signal,
				);
				const result: unknown = await response.json();
				const choices =
					isRecord(result) && Array.isArray(result["choices"])
						? result["choices"]
						: undefined;
				const choice = isRecord(choices?.[0]) ? choices[0] : undefined;
				checkFinish(choice?.["finish_reason"]);
				const message = isRecord(choice?.["message"])
					? choice["message"]
					: undefined;
				if (message?.["refusal"]) throw new Error("OpenAI refused the request");
				const content: unknown = message?.["content"];
				if (typeof content !== "string")
					throw new Error("Missing OpenAI completion");
				signal.throwIfAborted();
				const usage = readUsage(isRecord(result) ? result["usage"] : undefined);
				this.telemetryRecorder.finishRecording(requestId, {
					promptTokens:
						usage?.prompt_tokens ??
						this.telemetryRecorder.estimateTokenCount(JSON.stringify(messages)),
					completionTokens:
						usage?.completion_tokens ??
						this.telemetryRecorder.estimateTokenCount(content),
					totalTokens: usage?.total_tokens,
					estimatedUsage: !usage,
					response: this.telemetryRecorder.isDebugMode()
						? { content, usage }
						: undefined,
				});
				return { content, usage };
			},
			() => ({
				requestPayload: this.telemetryRecorder.isDebugMode()
					? { messages }
					: undefined,
			}),
			this.telemetryRecorder,
		);
	}

	async *stream({
		model,
		messages,
		signal,
		telemetry: telemetryMeta,
	}: ChatRequest): AsyncGenerator<string> {
		signal.throwIfAborted();
		this.requireApiKey();
		const operation = telemetryMeta?.operation ?? "chat_completion_stream";
		const requestId = this.telemetryRecorder.startRecording(
			model,
			operation,
			this.buildTelemetryContext(operation, telemetryMeta),
			{
				isStreaming: true,
				requestPayload: this.telemetryRecorder.isDebugMode()
					? { messages }
					: undefined,
			},
		);
		let content = "";
		let usage: Usage | undefined;
		let error: Error | undefined;
		try {
			const response = await this.post(
				"chat/completions",
				{ model, messages, stream: true },
				signal,
			);
			if (!response.body) throw new Error("Missing OpenAI stream");
			for await (const event of events(response.body)) {
				signal.throwIfAborted();
				const record = isRecord(event) ? event : undefined;
				if (record?.["error"])
					throw new Error("OpenAI reported a streaming error");
				const choices = Array.isArray(record?.["choices"])
					? record["choices"]
					: undefined;
				const choice = isRecord(choices?.[0]) ? choices[0] : undefined;
				if (!choice && record?.["usage"]) {
					usage = readUsage(record["usage"]) ?? usage;
					continue;
				}
				checkFinish(choice?.["finish_reason"]);
				const deltaRecord = isRecord(choice?.["delta"])
					? choice["delta"]
					: undefined;
				if (deltaRecord?.["refusal"])
					throw new Error("OpenAI refused the request");
				const delta: unknown = deltaRecord?.["content"];
				if (!deltaRecord || (delta != null && typeof delta !== "string")) {
					throw new Error("Invalid OpenAI stream event");
				}
				if (delta) {
					content += delta;
					yield delta;
				}
			}
		} catch (cause) {
			error = cause instanceof Error ? cause : new Error(String(cause));
			throw cause;
		} finally {
			if (this.telemetryRecorder.hasActiveRequest(requestId)) {
				const estimatedUsage = !usage && (!error || content.length > 0);
				this.telemetryRecorder.finishRecording(requestId, {
					estimatedUsage,
					promptTokens:
						usage?.prompt_tokens ??
						(estimatedUsage
							? this.telemetryRecorder.estimateTokenCount(
									JSON.stringify(messages),
								)
							: 0),
					completionTokens:
						usage?.completion_tokens ??
						(estimatedUsage
							? this.telemetryRecorder.estimateTokenCount(content)
							: 0),
					totalTokens: usage?.total_tokens,
					error,
				});
			}
		}
	}
}
