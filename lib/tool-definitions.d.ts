import { type ContextLike } from './runtime.js';
export { TOOL_NAMES } from './tool-spec.js';
/** Build the three model-facing definitions for the current Host context. */
export declare function createToolDefinitions(ctx: ContextLike): Array<Record<string, unknown>>;
