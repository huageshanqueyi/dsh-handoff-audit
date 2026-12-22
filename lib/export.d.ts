import { type ExportResult } from './types.js';
export interface ExportOptions {
    now?: Date;
    signal?: AbortSignal;
}
/**
 * Export a handoff for the current workspace. Existing files are never
 * overwritten unless `overwrite: true` is supplied by the caller.
 */
export declare function exportHandoff(workspaceRoot: string, rawArgs: unknown, options?: ExportOptions): Promise<ExportResult>;
