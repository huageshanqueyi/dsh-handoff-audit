import type { ContextLike } from './runtime.js';
import { TOOL_NAMES } from './tool-definitions.js';
export declare const name = "dsh-handoff-audit";
/** The tools service is required; working-directory and commands are optional. */
export declare const inject: string[];
export declare function apply(ctx: ContextLike): void;
export { TOOL_NAMES };
export * from './core.js';
