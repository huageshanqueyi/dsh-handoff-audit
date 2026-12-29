export declare const MAX_MANIFEST_FILES = 256;
export declare const MAX_MANIFEST_FILE_BYTES: number;
export declare const MAX_MANIFEST_TOTAL_BYTES: number;
export type WorkspaceManifestFile = {
    path: string;
} & ({
    state: 'hashed';
    sha256: string;
} | {
    state: 'missing' | 'unavailable';
    sha256: null;
});
export interface WorkspaceManifest {
    version: 1;
    algorithm: 'sha256';
    scope: 'explicit-files';
    files: WorkspaceManifestFile[];
}
export interface WorkspaceManifestVerification {
    verdict: 'current' | 'stale' | 'unverifiable';
    scope: 'explicit-files';
    matched: number;
    stale: number;
    unavailable: number;
}
/** Strictly validate data before it reaches any filesystem operation. */
export declare function validateWorkspaceManifest(input: unknown): WorkspaceManifest;
/** Only the explicitly approved relative file list is read. Unsafe paths are
 * refused as a whole, before any file IO. Unavailable files are not omitted. */
export declare function captureWorkspaceManifest(workspaceRoot: string, selectedFiles: unknown, signal?: AbortSignal): Promise<WorkspaceManifest>;
/** Verify only with a separately selected local file list. An imported manifest
 * cannot select files to read. A match compares bytes only, not source identity,
 * metadata or files outside this exact list. */
export declare function verifyWorkspaceManifest(workspaceRoot: string, expected: unknown, selectedFiles: unknown, signal?: AbortSignal): Promise<WorkspaceManifestVerification>;
