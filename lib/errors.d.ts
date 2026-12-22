/** Error type used for expected, user-actionable handoff failures. */
export declare class HandoffError extends Error {
    readonly code: string;
    readonly details?: Record<string, unknown>;
    constructor(code: string, message: string, details?: Record<string, unknown>);
}
/** Convert an unknown thrown value into a clear message. */
export declare function errorMessage(error: unknown): string;
