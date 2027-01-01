import { type LoadedHandoff } from './load.js';
import type { ImportResult } from './types.js';
export interface LoadOptions {
    signal?: AbortSignal;
}
/** Validate a handoff file and build a clearly-labelled untrusted context for the current Agent. */
export declare function importHandoff(workspaceRoot: string, rawArgs: unknown, options?: LoadOptions): Promise<ImportResult>;
/** Internal rendering of an already validated snapshot. */
export declare function importLoadedHandoff(loaded: LoadedHandoff): ImportResult;
