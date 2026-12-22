import { type ContextLike } from './runtime.js';
export declare const TOOL_NAMES: readonly ["handoff_export", "handoff_import", "handoff_verify"];
/** Build the three model-facing definitions for the current Host context. */
export declare function createToolDefinitions(ctx: ContextLike): Array<Record<string, unknown>>;
