/** Error type used for expected, user-actionable handoff failures. */
export declare class HandoffError extends Error {
    readonly code: string;
    readonly details?: Record<string, unknown>;
    constructor(code: string, message: string, details?: Record<string, unknown>);
}
/** Shared public error contract. Never expose arbitrary exceptions, causes,
 * parser excerpts, details, or stacks from a host/runtime/filesystem error. */
export declare function publicError(error: unknown): {
    ok: false;
    code: string;
    message: string;
};
/** Keep the DSH native thrown-error protocol without exposing the original. */
export declare function safeToolError(error: unknown): HandoffError;
/** Convert an unknown thrown value into a safe user-facing message. */
export declare function errorMessage(error: unknown): string;
