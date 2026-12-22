/** Error type used for expected, user-actionable handoff failures. */
export class HandoffError extends Error {
	readonly code: string;
	readonly details?: Record<string, unknown>;

	constructor(code: string, message: string, details?: Record<string, unknown>) {
		super(message);
		this.name = 'HandoffError';
		this.code = code;
		this.details = details;
	}
}

/** Convert an unknown thrown value into a clear message. */
export function errorMessage(error: unknown): string {
	if (error instanceof HandoffError) return `${error.message} (${error.code})`;
	if (error instanceof Error) return error.message;
	return String(error);
}
