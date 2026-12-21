import { expect, vi, test } from "vitest";
import { type ChatMessage, OpenAIClient } from "../src/openai";
import { telemetry } from "../src/telemetry";

const client = new OpenAIClient(() => "test-key");
const messages: ChatMessage[] = [{ role: "user", content: "Edit my note" }];
const chat = {
	model: "gpt-6-luna",
	messages,
	signal: new AbortController().signal,
};
const audio = {
	fileExtension: "webm",
	buffer: new Uint8Array([0, 5, 255]).buffer,
};

function completion(content: string) {
	return Response.json({ choices: [{ message: { content } }] });
}

test("no key means no HTTP request, and the next call uses the updated setting", async () => {
	let key = "  ";
	const api = new OpenAIClient(() => key);
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(completion("ok"));
	await expect(api.complete(chat)).rejects.toThrow("API key");
	expect(http).not.toHaveBeenCalled();
	key = "  updated  ";
	expect((await api.complete(chat)).content).toBe("ok");
	const [url, options] = http.mock.calls[0];
	expect(url).toBe("https://api.openai.com/v1/chat/completions");
	expect(options?.method).toBe("POST");
	expect(new Headers(options?.headers).get("Authorization")).toBe(
		"Bearer updated",
	);
	expect(new Headers(options?.headers).get("Content-Type")).toBe(
		"application/json",
	);
	expect(JSON.parse(String(options?.body))).toEqual({
		model: chat.model,
		messages,
	});
});

test("provider counts for a known model need no uncertainty labels", async () => {
	const usage = { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 };
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(
			Response.json({ choices: [{ message: { content: "new text" } }], usage }),
		);
	expect(await client.complete(chat)).toEqual({
		content: "new text",
		usage,
	});
	expect(telemetry.getRecentTokenUsage(1)[0]).toMatchObject({
		totalTokens: 5,
		estimatedUsage: false,
		fallbackPricing: false,
	});
	expect(JSON.parse(String(http.mock.calls[0][1]?.body))).toEqual({
		model: chat.model,
		messages,
	});
});

test("streams without provider counts flag estimated tokens", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		new Response(delta("hello") + "data: [DONE]\n\n"),
	);
	await Array.fromAsync(client.stream(chat));
	expect(telemetry.getRecentTokenUsage(1)[0]).toMatchObject({
		isStreaming: true,
		completionTokens: 2,
		estimatedUsage: true,
		fallbackPricing: false,
	});
});

test("chat without usage flags estimated tokens", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(completion("hello"));
	await client.complete(chat);
	expect(telemetry.getRecentTokenUsage(1)[0]).toMatchObject({
		completionTokens: 2,
		estimatedUsage: true,
	});
});

test("upload preserves filename, bytes and model and flags estimated transcription tokens", async () => {
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(Response.json({ text: "hello" }));
	expect(await client.transcribe("gpt-transcribe", audio, chat.signal)).toBe(
		"hello",
	);
	expect(telemetry.getRecentTokenUsage(1)[0]).toMatchObject({
		completionTokens: 2,
		estimatedUsage: true,
		fallbackPricing: false,
	});
	const [url, options] = http.mock.calls[0];
	expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
	expect(options?.signal).toBe(chat.signal);
	expect(new Headers(options?.headers).has("Content-Type")).toBe(false);
	const body = options?.body as FormData;
	expect(body.get("model")).toBe("gpt-transcribe");
	const file = body.get("file") as File;
	expect(file.name).toBe("audio.webm");
	expect(new Uint8Array(await file.arrayBuffer())).toEqual(
		new Uint8Array([0, 5, 255]),
	);
});

test("malformed transcription is not returned as text", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ text: 42 }));
	await expect(
		client.transcribe("whisper-1", audio, chat.signal),
	).rejects.toThrow("transcription");
});

test("authentication errors exclude server-supplied secrets", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({ error: { message: "test-key" } }, { status: 401 }),
	);
	await expect(client.complete(chat)).rejects.toThrow(
		/^OpenAI chat\/completions failed \(HTTP 401\) Check your API key$/,
	);
});

test("aborting an upload reaches fetch and preserves AbortError", async () => {
	const controller = new AbortController();
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockRejectedValue(new DOMException("cancelled", "AbortError"));
	const result = client.transcribe("whisper-1", audio, controller.signal);
	controller.abort();
	expect(http.mock.calls[0][1]?.signal?.aborted).toBe(true);
	await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

test.each([
	[{ message: { refusal: "no" } }, "refused"],
	[{ message: { content: "partial" }, finish_reason: "length" }, "truncated"],
	[{ finish_reason: "content_filter" }, "filtered"],
	[{ message: { content: 1 } }, "Missing"],
] as const)("rejects unusable completion %j", async (choice, reason) => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({ choices: [choice] }),
	);
	await expect(client.complete(chat)).rejects.toThrow(reason);
});

const delta = (content: string) =>
	`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\r\n\r\n`;

test("streams UTF-8 across split characters and frames, then closes the reader on DONE", async () => {
	const cancel = vi.fn(() => {});
	const bytes = new TextEncoder().encode(
		': keep-alive\r\n\r\ndata: {"choices":[{"delta":{"role":"assistant"}}]}\n\n' +
			delta("Æ🎤") +
			delta(" note") +
			'data: {"choices":[],"usage":{}}\n\ndata: [DONE]\n\n',
	);
	const body = new ReadableStream({
		start(controller) {
			for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
		},
		cancel,
	});
	const http = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(body));
	expect(await Array.fromAsync(client.stream(chat))).toEqual(["Æ🎤", " note"]);
	expect(JSON.parse(String(http.mock.calls[0][1]?.body))).toEqual({
		model: chat.model,
		messages,
		stream: true,
	});
	expect(cancel).toHaveBeenCalledTimes(1);
});

test("abort stops even already buffered deltas", async () => {
	const controller = new AbortController();
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		new Response(`${delta("first")}${delta("second")}data: [DONE]\n\n`),
	);
	const stream = client.stream({ ...chat, signal: controller.signal });
	expect((await stream.next()).value).toBe("first");
	controller.abort();
	await expect(stream.next()).rejects.toMatchObject({ name: "AbortError" });
});

test.each([
	[delta("partial"), "ended before"],
	['data: {"error":{"message":"failed"}}\n\n', "streaming error"],
	['data: {"choices":[{"delta":{"content":42}}]}\n\n', "Invalid"],
	['data: {"choices":[{"delta":{"refusal":"no"}}]}\n\n', "refused"],
	[
		'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
		"truncated",
	],
])("rejects broken stream %j", async (body, reason) => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
	await expect(Array.fromAsync(client.stream(chat))).rejects.toThrow(reason);
});
