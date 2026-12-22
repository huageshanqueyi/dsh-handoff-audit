/** Small adapter layer around the DSH Cordis context used by tools and slash commands. */
import { HandoffError } from './errors.js';

export interface ContextLike {
	get?: (name: string, strict?: boolean) => unknown;
	effect?: (callback: () => (() => void) | void) => unknown;
	tools?: { register?: (definition: unknown) => () => void };
	commands?: { register?: (definition: unknown) => () => void };
	inject?: (deps: string[], callback: (scope: ContextLike) => void) => unknown;
}

export interface ExecutionLike {
	signal?: AbortSignal;
	agent?: unknown;
}

function readService(ctx: ContextLike, name: string): any {
	try {
		if (typeof ctx.get === 'function') return ctx.get(name, false);
		return (ctx as Record<string, unknown>)[name];
	} catch {
		return undefined;
	}
}

/**
 * Resolve the workspace directory for an Agent call. Uses the Host's
 * working-directory service first, then its filesystem provider, and finally
 * the process cwd only for standalone calls without an Agent (tests/CLI use).
 */
export async function resolveWorkspaceDirectory(
	ctx: ContextLike,
	exec: ExecutionLike,
): Promise<{ directory: string; signal: AbortSignal }> {
	const signal = exec.signal ?? new AbortController().signal;
	const workingDirectory = readService(ctx, 'workingDirectory');
	if (exec.agent !== undefined && workingDirectory !== undefined && typeof workingDirectory.ensure === 'function') {
		const directory = await workingDirectory.ensure(exec.agent, signal);
		if (typeof directory === 'string' && directory.trim().length > 0) return { directory, signal };
	}
	const fsService = readService(ctx, 'fs');
	if (fsService !== undefined && typeof fsService.resolve === 'function') {
		try {
			const target = await fsService.resolve('.', { signal });
			const directory = typeof fsService.processPath === 'function' ? fsService.processPath(target) : target;
			if (typeof directory === 'string' && directory.trim().length > 0) return { directory, signal };
		} catch {
			// Fall through to the explicit failure below when an Agent is present.
		}
	}
	if (exec.agent === undefined) return { directory: process.cwd(), signal };
	throw new HandoffError('WORKSPACE_UNAVAILABLE', '无法确定当前 Agent 会话的工作区目录，请确认工作区仍然存在。');
}
