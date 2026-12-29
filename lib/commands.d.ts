import { type ContextLike } from './runtime.js';
export declare const COMMAND_NAMES: readonly ["handoff-export", "handoff-import", "handoff-verify", "handoff-checkpoint", "handoff-manifest"];
/** Build slash-command definitions bound to the plugin context. */
export declare function createCommandDefinitions(ctx: ContextLike, isActive?: () => boolean): Array<Record<string, unknown>>;
/** Register slash commands only when the Host provides the optional commands service. */
export declare function registerCommands(ctx: ContextLike, isActive?: () => boolean): void;
