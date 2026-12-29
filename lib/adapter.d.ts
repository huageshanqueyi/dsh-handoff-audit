export declare const VERSION: string;
export type Operation = 'export' | 'import' | 'verify' | 'checkpoint' | 'manifest';
export { publicError } from './errors.js';
export declare class LocalWorkspace {
    readonly directory: string;
    private readonly dev;
    private readonly ino;
    private constructor();
    static open(directory: string): Promise<LocalWorkspace>;
    private assertSameRoot;
    run(operation: Operation, args: unknown, signal?: AbortSignal): Promise<import("./types.js").ExportResult | import("./types.js").ImportResult | import("./types.js").VerifyResult | {
        ok: boolean;
        action: "status";
        owner: string | null;
        ids: string[];
        busy: boolean;
        id?: undefined;
        kind?: undefined;
        imported?: undefined;
        verification?: undefined;
        warning?: undefined;
        saved?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "recover";
        id: string;
        kind: string;
        imported: import("./types.js").ImportResult;
        verification: import("./types.js").VerifyResult;
        warning: string;
        owner?: undefined;
        ids?: undefined;
        busy?: undefined;
        saved?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "acquire";
        owner: string;
        ids?: undefined;
        busy?: undefined;
        id?: undefined;
        kind?: undefined;
        imported?: undefined;
        verification?: undefined;
        warning?: undefined;
        saved?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "takeover";
        owner: string;
        warning: string;
        ids?: undefined;
        busy?: undefined;
        id?: undefined;
        kind?: undefined;
        imported?: undefined;
        verification?: undefined;
        saved?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "release";
        owner: null;
        ids?: undefined;
        busy?: undefined;
        id?: undefined;
        kind?: undefined;
        imported?: undefined;
        verification?: undefined;
        warning?: undefined;
        saved?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "tick";
        saved: boolean;
        verification: "current" | "unverifiable";
        warning: string;
        owner?: undefined;
        ids?: undefined;
        busy?: undefined;
        id?: undefined;
        kind?: undefined;
        imported?: undefined;
        checkpoint?: undefined;
    } | {
        ok: boolean;
        action: "save" | "tick";
        id: string;
        saved: boolean;
        checkpoint: import("./types.js").ExportResult;
        owner?: undefined;
        ids?: undefined;
        busy?: undefined;
        kind?: undefined;
        imported?: undefined;
        verification?: undefined;
        warning?: undefined;
    } | {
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
}
