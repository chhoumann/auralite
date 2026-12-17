import { type Telemetry, telemetry } from "@/telemetry";

export interface TelemetryContext {
	sessionId?: string;
	actionId?: string;
	requestId?: string;
	fileName?: string;
	pluginVersion?: string;
	[key: string]: unknown;
}

export interface TelemetryRecordOptions {
	isStreaming?: boolean;
	editMode?: boolean;
	requestPayload?: unknown;
}

export async function withTelemetry<T>(
	operationName: string,
	model: string,
	context: TelemetryContext,
	fn: (requestId: string, context: TelemetryContext) => Promise<T>,
	getPayload: () => TelemetryRecordOptions = () => ({}),
	recorder: Telemetry = telemetry,
): Promise<T> {
	const requestId = recorder.startRecording(
		model,
		operationName,
		context,
		getPayload(),
	);
	try {
		return await fn(requestId, context);
	} catch (error) {
		if (recorder.hasActiveRequest(requestId)) {
			recorder.finishRecording(requestId, {
				promptTokens: 0,
				completionTokens: 0,
				error: error instanceof Error ? error : new Error(String(error)),
			});
		}
		throw error;
	} finally {
		recorder.cancelRecording(requestId);
	}
}
