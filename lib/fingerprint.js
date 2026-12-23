/** Bounded, read-only fingerprints of changed paths. Never follows symbolic links. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isWithin } from './paths.js';
import { sanitizeAndRedact } from './redact.js';
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const CHUNK = 64 * 1024;
export function digest(value) {
    return createHash('sha256').update(value).digest('hex');
}
// Deny credential-like files even if explicitly changed in Git. This is
// conservative, not an exhaustive classification of all possible secrets.
export function sensitivePath(path) {
    return path.split('/').some(part => /^(?:\.git|\.ssh|\.aws|\.gnupg|\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?|authorized_keys|known_hosts)$/i.test(part) ||
        /(?:^|[._-])(?:credentials?|secrets?|passwords?|cookies?|tokens?|private[_-]?key|api[_-]?key)(?:[._-]|$)/i.test(part) ||
        /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(part));
}
export function sensitiveMetadata(value) {
    const clean = sanitizeAndRedact(value);
    return clean.redacted || clean.text !== value || /[\r\n\t\uFFFD]/.test(value);
}
export function indexFingerprints(output) {
    const entries = new Map();
    for (const entry of output.split('\0')) {
        const tab = entry.indexOf('\t');
        if (tab < 0)
            continue;
        const header = entry.slice(0, tab);
        if (!/^[0-7]{6} [a-f0-9]{40,64} [0-3]$/.test(header))
            continue;
        const path = entry.slice(tab + 1);
        const current = entries.get(path) ?? [];
        current.push(header);
        entries.set(path, current);
    }
    return new Map([...entries].map(([path, headers]) => [path, digest('index\0' + headers.sort().join('\0'))]));
}
export const ABSENT_INDEX = digest('index:absent');
export const ABSENT_WORKTREE = digest('worktree:absent');
export function createWorktreeFingerprinter(repoRoot, workspaceRoot, trackFileMode, signal) {
    let consumed = 0;
    return async (path) => {
        const unknown = { worktree: null, worktreeMode: null };
        signal?.throwIfAborted();
        if (sensitivePath(path) || sensitiveMetadata(path) || path.includes('\\'))
            return unknown;
        const segments = path.split('/');
        if (segments.some(p => !p || p === '.' || p === '..'))
            return unknown;
        const absolute = resolve(repoRoot, ...segments);
        if (!isWithin(repoRoot, absolute) || !isWithin(workspaceRoot, absolute))
            return unknown;
        let handle;
        try {
            // Check all ancestors, then verify the actual file again after opening.
            let current = repoRoot;
            for (const [i, part] of segments.entries()) {
                current = resolve(current, part);
                const info = await lstat(current);
                if (info.isSymbolicLink() || (i < segments.length - 1 && !info.isDirectory()))
                    return unknown;
            }
            const before = await lstat(absolute);
            if (!before.isFile() || before.nlink > 1 || before.size > MAX_FILE_BYTES || consumed + before.size > MAX_TOTAL_BYTES)
                return unknown;
            const canonical = await realpath(absolute);
            if (!isWithin(workspaceRoot, canonical) || !isWithin(repoRoot, canonical))
                return unknown;
            if (canonical !== absolute && process.platform !== 'win32')
                return unknown;
            handle = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
            const opened = await handle.stat();
            if (!opened.isFile() || opened.nlink > 1 || opened.ino !== before.ino || opened.dev !== before.dev ||
                opened.size > MAX_FILE_BYTES || consumed + opened.size > MAX_TOTAL_BYTES)
                return unknown;
            const hash = createHash('sha256');
            hash.update('worktree:file\0');
            const buffer = Buffer.allocUnsafe(CHUNK);
            let read = 0;
            while (true) {
                signal?.throwIfAborted();
                const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
                if (!bytesRead)
                    break;
                read += bytesRead;
                consumed += bytesRead;
                if (read > MAX_FILE_BYTES || consumed > MAX_TOTAL_BYTES)
                    return unknown;
                hash.update(buffer.subarray(0, bytesRead));
            }
            const after = await handle.stat();
            const final = await lstat(absolute);
            if (read !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs ||
                after.ctimeMs !== opened.ctimeMs || after.mode !== opened.mode || final.mode !== opened.mode || final.nlink > 1 || final.isSymbolicLink() || final.dev !== opened.dev || final.ino !== opened.ino)
                return unknown;
            const mode = !trackFileMode ? 'not-tracked' : process.platform === 'win32' ? null : (opened.mode & 0o100) !== 0 ? 'executable' : 'non-executable';
            return { worktree: hash.digest('hex'), worktreeMode: mode };
        }
        catch (error) {
            signal?.throwIfAborted();
            return error.code === 'ENOENT' ? { worktree: ABSENT_WORKTREE, worktreeMode: 'absent' } : unknown;
        }
        finally {
            await handle?.close().catch(() => undefined);
        }
    };
}
