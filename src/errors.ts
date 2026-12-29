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
const PUBLIC_CODES = new Set([
	'CHECKPOINT_UNSAFE', 'CHECKPOINT_BUSY', 'CHECKPOINT_OWNED', 'CHECKPOINT_MISSING', 'CHECKPOINT_LIMIT', 'CHECKPOINT_NOT_IGNORED', 'CHECKPOINT_GIT_UNVERIFIED',
	'ARGUMENT_TOO_LARGE', 'GIT_INSPECTION_FAILED', 'GIT_UNAVAILABLE', 'NOT_GIT_REPOSITORY',
	'HANDOFF_JSON_MISSING', 'HANDOFF_PAIR_INCOMPLETE', 'HANDOFF_PAIR_MISMATCH', 'HANDOFF_READ_FAILED', 'HANDOFF_TOO_LARGE',
	'INVALID_ARGUMENT', 'INVALID_ENCODING', 'INVALID_HANDOFF', 'INVALID_HANDOFF_KIND', 'INVALID_HANDOFF_PATH',
	'INVALID_JSON', 'INVALID_PATH', 'OPERATION_FAILED', 'OUTPUT_DIR_FAILED', 'OUTPUT_EXISTS', 'OUTPUT_INSPECTION_FAILED',
	'OUTPUT_NOT_DIRECTORY', 'OUTPUT_NOT_REGULAR_FILE', 'OUTPUT_WRITE_FAILED', 'PATH_HARDLINK_REJECTED',
	'PATH_IS_DIRECTORY', 'PATH_MUST_BE_RELATIVE', 'PATH_NOT_DIRECTORY', 'PATH_NOT_FOUND', 'PATH_NOT_REGULAR_FILE',
	'PATH_OUTSIDE_WORKSPACE', 'PATH_SYMLINK_REJECTED', 'PATH_TRAVERSAL', 'PATH_UNREADABLE',
	'UNSUPPORTED_SCHEMA_VERSION', 'VERIFIED_REQUIRES_EVIDENCE', 'WORKSPACE_CHANGED', 'WORKSPACE_REQUIRED', 'WORKSPACE_UNAVAILABLE',
]);

export function publicError(error: unknown): { ok: false; code: string; message: string } {
	if (error instanceof HandoffError && PUBLIC_CODES.has(error.code)) {
		return { ok: false, code: error.code, message: sanitizeAndRedact(error.message).text.slice(0, 500) };
	}
	return { ok: false, code: 'OPERATION_FAILED', message: 'Operation failed or was cancelled; inspect the local workspace and retry.' };
}

/** Keep the DSH native thrown-error protocol without exposing the original. */
export function safeToolError(error: unknown): HandoffError {
	const safe = publicError(error);
	const failure = new HandoffError(safe.code, safe.message);
	// Append the already allowlisted code after redaction so a trailing
	// password-like value cannot swallow the user's diagnostic code.
	failure.message += ` (${safe.code})`;
	return failure;
}

/** Convert an unknown thrown value into a safe user-facing message. */
export function errorMessage(error: unknown): string {
	const safe = publicError(error);
	return `${safe.message} (${safe.code})`;
}
