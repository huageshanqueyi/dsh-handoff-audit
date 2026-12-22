/**
 * Text sanitising and credential redaction shared by export, import and
 * verification. Everything in a handoff file is treated as untrusted text.
 */
/**
 * Redact common credentials and sensitive URL parts from arbitrary text.
 * The function is idempotent and deterministic.
 */
export declare function redactSecrets(text: string): string;
/**
 * Normalise line endings, strip terminal escape sequences and invisible
 * control characters, and remove a leading UTF-8 BOM.
 */
export declare function sanitizeText(text: string): string;
export interface SanitizedText {
    text: string;
    redacted: boolean;
}
/** Sanitise untrusted text, then redact credentials and note whether anything changed. */
export declare function sanitizeAndRedact(text: string): SanitizedText;
