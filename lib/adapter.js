/** Shared CLI/MCP adapter. The caller supplies the workspace at process launch,
 * never as part of tool arguments. All audit logic remains in core. */
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, parse } from 'node:path';
import { createRequire } from 'node:module';
import { exportHandoff, importHandoff, verifyHandoff, HandoffError, sanitizeAndRedact } from './core.js';
import { sensitivePath } from './fingerprint.js';
import { resolveWorkspaceRoot } from './paths.js';
import { MAX_HANDOFF_BYTES } from './types.js';
export const VERSION = createRequire(import.meta.url)('../package.json').version;
export function publicError(error) {
    if (error instanceof HandoffError) {
        return { ok: false, code: error.code, message: sanitizeAndRedact(error.message).text.slice(0, 500) };
    }
    return { ok: false, code: 'OPERATION_FAILED', message: 'Operation failed or was cancelled; inspect the local workspace and retry.' };
}
export class LocalWorkspace {
    directory;
    dev;
    ino;
    constructor(directory, dev, ino) {
        this.directory = directory;
        this.dev = dev;
        this.ino = ino;
    }
    static async open(directory) {
        // Refuse ambiguous drive-relative, device and network paths on Windows.
        if (!isAbsolute(directory) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(directory))) {
            throw new HandoffError('WORKSPACE_REQUIRED', 'Provide an explicit absolute path to a local workspace.');
        }
        const root = await resolveWorkspaceRoot(directory);
        if (root.absolute === parse(root.absolute).root || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(root.absolute))) {
            throw new HandoffError('WORKSPACE_REQUIRED', 'Select a project directory, not a filesystem root or network path.');
        }
        const info = await lstat(root.absolute, { bigint: true });
        if (!info.isDirectory() || info.isSymbolicLink())
            throw new HandoffError('WORKSPACE_UNAVAILABLE', 'Workspace is not a regular directory.');
        return new LocalWorkspace(root.absolute, info.dev, info.ino);
    }
    async assertSameRoot() {
        try {
            const info = await lstat(this.directory, { bigint: true });
            if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== this.dev || info.ino !== this.ino ||
                await realpath(this.directory) !== this.directory)
                throw new Error('root replaced');
        }
        catch {
            throw new HandoffError('WORKSPACE_CHANGED', 'Workspace root was moved, replaced or became inaccessible; restart the adapter.');
        }
    }
    async run(operation, args, signal) {
        signal?.throwIfAborted();
        // Bound adapter input before processing. The SDK also limits wire buffers.
        if (Buffer.byteLength(JSON.stringify(args ?? null), 'utf8') > MAX_HANDOFF_BYTES) {
            throw new HandoffError('ARGUMENT_TOO_LARGE', 'Tool arguments exceed 1 MiB.');
        }
        await this.assertSameRoot();
        // Require portable relative file paths on both adapters; no drive letters,
        // UNC paths, ADS or device names. Core then enforces workspace boundaries.
        if (typeof args === 'object' && args !== null && !Array.isArray(args)) {
            const key = operation === 'export' ? 'outputDir' : 'filePath';
            const path = args[key];
            if (typeof path === 'string') {
                const clean = path.trim();
                if (clean !== path || sensitivePath(clean.replace(/\\/g, '/')) || /^[\\/]|[:\x00-\x1f]/.test(clean) || clean.split(/[\\/]/).some(p => p !== '.' &&
                    (p === '..' || /[. ]$/.test(p) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p)))) {
                    throw new HandoffError('INVALID_PATH', 'Use a portable path relative to the selected workspace.');
                }
            }
        }
        signal?.throwIfAborted();
        switch (operation) {
            case 'export': return exportHandoff(this.directory, args, { signal });
            case 'import': return importHandoff(this.directory, args, { signal });
            case 'verify': return verifyHandoff(this.directory, args, { signal });
        }
    }
}
