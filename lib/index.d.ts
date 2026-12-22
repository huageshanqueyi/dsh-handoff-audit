import type { ContextLike } from './runtime.js';
import { TOOL_NAMES } from './tool-definitions.js';
export declare const name = "dsh-handoff-audit";
/** The tools service is required; working-directory and commands are optional. */
export declare const inject: string[];
export declare function apply(ctx: ContextLike): void;
export { TOOL_NAMES };
export { exportHandoff } from './export.js';
export { importHandoff } from './import.js';
export { verifyHandoff } from './verify.js';
export { loadHandoff } from './load.js';
export { HandoffError } from './errors.js';
export { redactSecrets, sanitizeText, sanitizeAndRedact } from './redact.js';
export { renderHandoffMarkdown, renderImportedContext, renderVerifyReport } from './markdown.js';
export { normalizeExportArgs, validateHandoffDocument } from './schema.js';
export type * from './types.js';
