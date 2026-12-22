export interface ContextLike {
    get?: (name: string, strict?: boolean) => unknown;
    effect?: (callback: () => (() => void) | void) => unknown;
    tools?: {
        register?: (definition: unknown) => () => void;
    };
    commands?: {
        register?: (definition: unknown) => () => void;
    };
    inject?: (deps: string[], callback: (scope: ContextLike) => void) => unknown;
}
export interface ExecutionLike {
    signal?: AbortSignal;
    agent?: unknown;
}
/**
 * Resolve the workspace directory for an Agent call. Uses the Host's
 * working-directory service first, then its filesystem provider, and finally
 * the process cwd only for standalone calls without an Agent (tests/CLI use).
 */
export declare function resolveWorkspaceDirectory(ctx: ContextLike, exec: ExecutionLike): Promise<{
    directory: string;
    signal: AbortSignal;
}>;
