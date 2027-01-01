import { type LoadedHandoff } from './load.js';
import type { VerifyResult } from './types.js';
export interface VerifyOptions {
    signal?: AbortSignal;
}
/** Verify a handoff file against the current workspace without modifying anything. */
export declare function verifyHandoff(workspaceRoot: string, rawArgs: unknown, options?: VerifyOptions): Promise<VerifyResult>;
/** Internal verification of the exact validated snapshot used for rendering. */
export declare function verifyLoadedHandoff(loaded: LoadedHandoff, options?: VerifyOptions): Promise<VerifyResult>;
