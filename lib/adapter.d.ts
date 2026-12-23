export declare const VERSION: string;
export type Operation = 'export' | 'import' | 'verify';
export { publicError } from './errors.js';
export declare class LocalWorkspace {
    readonly directory: string;
    private readonly dev;
    private readonly ino;
    private constructor();
    static open(directory: string): Promise<LocalWorkspace>;
    private assertSameRoot;
    run(operation: Operation, args: unknown, signal?: AbortSignal): Promise<import("./types.js").ExportResult | import("./types.js").ImportResult | import("./types.js").VerifyResult>;
}
