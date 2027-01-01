import type { GitSnapshot } from './types.js';
export interface GitInspection {
    snapshot: GitSnapshot;
    /** Canonical repository root; present only when a repository was inspected. */
    repoRoot?: string;
    repositoryName?: string;
    unavailableCode?: 'NOT_GIT_REPOSITORY' | 'GIT_UNAVAILABLE';
    gitExecutableMissing?: boolean;
    /** Repository-relative prefix of the canonical workspace (empty at root). */
    workspacePrefix?: string;
    /** Internal caller-selected directory has tracked entries; no filenames disclosed. */
    reservedDirectoryTracked?: boolean;
    /** Whole reserved directory and all caller-specified prospective paths are ignored. */
    reservedPathsIgnored?: boolean;
}
/**
 * Inspect the repository containing `cwd` without modifying it.
 * Absolute paths in `excludeAbsolutePaths` are omitted from the status file
 * list, so generated handoff files do not make their own snapshot stale.
 */
export declare function inspectGit(cwd: string, options?: {
    excludeAbsolutePaths?: readonly string[];
    reservedAbsoluteDirectory?: string;
    requiredIgnoredAbsolutePaths?: readonly string[];
    signal?: AbortSignal;
}): Promise<GitInspection>;
/** Whether `ancestor` is an ancestor of `descendant`; null when Git could not decide. */
export declare function isAncestor(repoRoot: string, ancestor: string, descendant: string): Promise<boolean | null>;
