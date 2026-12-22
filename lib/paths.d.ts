export interface WorkspaceRoot {
    /** Canonical absolute workspace root. */
    absolute: string;
    /** Basename of the workspace root. */
    name: string;
}
export declare function isWithin(root: string, target: string): boolean;
/** Resolve the canonical workspace root; it must already exist and be a directory. */
export declare function resolveWorkspaceRoot(directory: string): Promise<WorkspaceRoot>;
interface ResolvedPath {
    root: WorkspaceRoot;
    absolute: string;
    relative: string;
}
/** Resolve an existing regular file or directory selected by the user. */
export declare function resolveExisting(workspaceRoot: string, value: unknown, field: string, options: {
    allowDirectory: boolean;
}): Promise<ResolvedPath & {
    kind: 'file' | 'directory';
}>;
/** Resolve an output directory relative to the workspace root, without creating it. */
export declare function resolveOutputDirectory(workspaceRoot: string, value: string): Promise<ResolvedPath>;
/** Create the output directory after proving that no component is a symlink. */
export declare function ensureOutputDirectory(root: WorkspaceRoot, absolute: string): Promise<void>;
/** Display an absolute path relative to the workspace root, with forward slashes. */
export declare function displayRelative(root: WorkspaceRoot, absolute: string): string;
/** Build a child path with a fixed base name inside a directory. */
export declare function childPath(directory: string, name: string): string;
export {};
