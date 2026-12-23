import type { WorktreeMode } from './types.js';
export declare function digest(value: string): string;
export declare function sensitivePath(path: string): boolean;
export declare function sensitiveMetadata(value: string): boolean;
export declare function indexFingerprints(output: string): Map<string, string>;
export declare const ABSENT_INDEX: string;
export declare const ABSENT_WORKTREE: string;
export declare function createWorktreeFingerprinter(repoRoot: string, workspaceRoot: string, trackFileMode: boolean, signal?: AbortSignal): (path: string) => Promise<{
    worktree: string | null;
    worktreeMode: WorktreeMode;
}>;
