export declare function workspaceManifest(root: string, raw: unknown, signal?: AbortSignal): Promise<{
    ok: boolean;
    action: string;
    manifest: import("./workspace-manifest.js").WorkspaceManifest;
    comparison?: undefined;
} | {
    ok: boolean;
    action: string;
    comparison: import("./workspace-manifest.js").WorkspaceManifestVerification;
    manifest?: undefined;
}>;
