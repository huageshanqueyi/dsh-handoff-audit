/** Error type used for expected, user-actionable handoff failures. */
export class HandoffError extends Error {
    code;
    details;
    constructor(code, message, details) {
        super(message);
        this.name = 'HandoffError';
        this.code = code;
        this.details = details;
    }
}
/** Convert an unknown thrown value into a clear message. */
export function errorMessage(error) {
    if (error instanceof HandoffError)
        return `${error.message} (${error.code})`;
    if (error instanceof Error)
        return error.message;
    return String(error);
}
