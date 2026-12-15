import type { AudioRecording } from "./AudioRecorder";

export interface ChatMessage {
	role: "system" | "user";
	content: string;
}

interface ChatRequest {
	model: string;
	messages: ChatMessage[];
	signal: AbortSignal;
}

interface CompletionOptions extends ChatRequest {
	prediction?: string;
	schema?: object;
}

interface Usage {
	prompt_tokens: number;
	completion_tokens: number;
	total_tokens: number;
}

function readUsage(usage: Usage | null | undefined): Usage | undefined {
	if (
		typeof usage?.prompt_tokens === "number" &&
		typeof usage.completion_tokens === "number" &&
		typeof usage.total_tokens === "number"
	)
		return usage;
}

function checkFinish(reason: unknown) {
	if (reason === "length") throw new Error("OpenAI truncated the response");
	if (reason === "content_filter")
		throw new Error("OpenAI filtered the response");
}

// Network chunks can split both UTF-8 characters and SSE event boundaries.
async function* events(body: ReadableStream<Uint8Array>) {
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
				if (data) yield JSON.parse(data);
			}
		}
	} finally {
		await reader.cancel();
	}
}

export class OpenAIClient {
	constructor(private readonly getApiKey: () => string) {}

	private async post(
		path: string,
		body: FormData | Record<string, unknown>,
		signal: AbortSignal,
	) {
		const key = this.getApiKey().trim();
		if (!key) throw new Error("Set an OpenAI API key in Auralite settings");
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
	): Promise<string> {
		const body = new FormData();
		body.append("model", model);
		body.append(
			"file",
			new Blob([audio.buffer]),
			`audio.${audio.fileExtension}`,
		);
		const response = await this.post("audio/transcriptions", body, signal);
		const result = await response.json();
		if (typeof result?.text !== "string")
			throw new Error("Missing OpenAI transcription");
		signal.throwIfAborted();
		return result.text;
	}

	async complete({
		model,
		messages,
		signal,
		prediction,
		schema,
	}: CompletionOptions) {
		const response = await this.post(
			"chat/completions",
			{
				model,
				messages,
				...(prediction && {
					prediction: { type: "content", content: prediction },
				}),
				...(schema && {
					response_format: {
						type: "json_schema",
						json_schema: { name: "response", strict: true, schema },
					},
				}),
			},
			signal,
		);
		const result = await response.json();
		const choice = result?.choices?.[0];
		checkFinish(choice?.finish_reason);
		if (choice?.message?.refusal) throw new Error("OpenAI refused the request");
		const content: unknown = choice?.message?.content;
		if (typeof content !== "string")
			throw new Error("Missing OpenAI completion");
		signal.throwIfAborted();
		return { content, usage: readUsage(result.usage) };
	}

	async *stream({
		model,
		messages,
		signal,
	}: ChatRequest): AsyncGenerator<string> {
		const response = await this.post(
			"chat/completions",
			{ model, messages, stream: true },
			signal,
		);
		if (!response.body) throw new Error("Missing OpenAI stream");
		for await (const event of events(response.body)) {
			signal.throwIfAborted();
			if (event?.error) throw new Error("OpenAI reported a streaming error");
			const choice = event?.choices?.[0];
			if (!choice && event?.usage) continue;
			checkFinish(choice?.finish_reason);
			if (choice?.delta?.refusal) throw new Error("OpenAI refused the request");
			const content: unknown = choice?.delta?.content;
			if (!choice?.delta || (content != null && typeof content !== "string")) {
				throw new Error("Invalid OpenAI stream event");
			}
			if (content) yield content;
		}
	}
}
