import { rename } from 'node:fs/promises';
import { type ExportResult } from './types.js';
export interface ExportOptions {
    now?: Date;
    signal?: AbortSignal;
    /** Internal checkpoint writer only; not part of public tool arguments. */
    checkpointInternal?: boolean;
}
export declare function writePair(outputDir: string, files: Array<{
    name: string;
    content: string;
}>, overwrite: boolean, replace?: typeof rename): Promise<boolean>;
/**
 * Export a handoff for the current workspace. Existing files are never
 * overwritten unless `overwrite: true` is supplied by the caller.
 */
export declare function exportHandoff(workspaceRoot: string, rawArgs: unknown, options?: ExportOptions): Promise<ExportResult>;
