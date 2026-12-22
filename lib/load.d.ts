import { type WorkspaceRoot } from './paths.js';
import { type ValidatedHandoff } from './schema.js';
export interface LoadedHandoff extends ValidatedHandoff {
    /** Path the user selected, relative to the workspace root. */
    selectedPath: string;
    /** JSON file actually parsed, relative to the workspace root. */
    sourcePath: string;
    root: WorkspaceRoot;
    pairWarnings: string[];
    pairUncertain: boolean;
    /** Actual companion Markdown, if found. */
    markdownPath?: string;
}
/**
 * Load a handoff JSON selected by the user. The input may be:
 * - a path to handoff.json (or another .json handoff file);
 * - a directory containing handoff.json;
 * - a path to HANDOFF.md, in which case its sibling handoff.json is used.
 */
export declare function loadHandoff(workspaceRoot: string, filePath: unknown, options?: {
    signal?: AbortSignal;
}): Promise<LoadedHandoff>;
