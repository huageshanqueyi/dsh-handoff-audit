import { sanitizeAndRedact } from './redact.js';

/** Error type used for expected, user-actionable handoff failures. */
export class HandoffError extends Error {
	readonly code: string;
	readonly details?: Record<string, unknown>;

	constructor(code: string, message: string, details?: Record<string, unknown>) {
		super(sanitizeAndRedact(message).text);
		this.name = 'HandoffError';
		this.code = code;
		this.details = details;
	}
}

/** Shared public error contract. Never expose arbitrary exceptions, causes,
 * parser excerpts, details, or stacks from a host/runtime/filesystem error. */
export function publicError(error: unknown): { ok: false; code: string; message: string } {
	if (error instanceof HandoffError && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)) {
		return { ok: false, code: error.code, message: sanitizeAndRedact(error.message).text.slice(0, 500) };
	}
	return { ok: false, code: 'OPERATION_FAILED', message: 'Operation failed or was cancelled; inspect the local workspace and retry.' };
}

/** Keep the DSH native thrown-error protocol without exposing the original. */
export function safeToolError(error: unknown): HandoffError {
	const safe = publicError(error);
	return new HandoffError(safe.code, `${safe.message} (${safe.code})`);
}

/** Convert an unknown thrown value into a safe user-facing message. */
export function errorMessage(error: unknown): string {
	const safe = publicError(error);
	return `${safe.message} (${safe.code})`;
}
