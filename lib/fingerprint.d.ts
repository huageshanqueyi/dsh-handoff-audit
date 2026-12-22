export declare function digest(value: string): string;
export declare function sensitivePath(path: string): boolean;
export declare function sensitiveMetadata(value: string): boolean;
export declare function indexFingerprints(output: string): Map<string, string>;
export declare const ABSENT_INDEX: string;
export declare function createWorktreeFingerprinter(repoRoot: string, workspaceRoot: string, signal?: AbortSignal): (path: string) => Promise<string | null>;
