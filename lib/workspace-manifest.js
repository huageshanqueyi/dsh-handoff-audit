/** Bounded opt-in byte comparison for explicitly selected non-Git files.
 * No recursive discovery, raw content, absolute paths or workspace identity claim. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HandoffError } from './errors.js';
import { sensitiveMetadata, sensitivePath } from './fingerprint.js';
import { resolveWorkspaceRoot } from './paths.js';
export const MAX_MANIFEST_FILES = 256;
export const MAX_MANIFEST_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_MANIFEST_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_PATH_BYTES = 1024;
const MAX_PATH_SEGMENTS = 64;
const CHUNK_BYTES = 64 * 1024;
function invalidSelection() {
    throw new HandoffError('INVALID_ARGUMENT', 'Select a nonempty, bounded list of unique, safe, workspace-relative file paths; hidden and credential-like paths are not allowed.');
}
function invalidManifest() {
    throw new HandoffError('INVALID_HANDOFF', 'Invalid explicit-file workspace manifest.');
}
/** Use portable, unambiguous paths. Hidden components are intentionally refused,
 * as are sensitiveMetadata/sensitivePath from the existing Git fingerprint policy. */
function safePath(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PATH_BYTES || Buffer.byteLength(value) > MAX_PATH_BYTES ||
        value.normalize('NFC') !== value || /[\\:<>"|?*\p{Cc}\p{Cf}\p{Cs}]/u.test(value) || sensitivePath(value) || sensitiveMetadata(value))
        return false;
    const parts = value.split('/');
    return parts.length <= MAX_PATH_SEGMENTS && parts.every(part => part.length > 0 && !part.startsWith('.') && part.trim() === part && !part.endsWith('.') &&
        Buffer.byteLength(part) <= 255 && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)$/i.test(part.split('.')[0]?.trimEnd() ?? '') &&
        !/^(?:auth\.json|xiumi\.json|local-key(?:\.|$)|credentials?(?:\.|$))/i.test(part));
}
function normalizeSelection(input) {
    if (!Array.isArray(input) || input.length === 0 || input.length > MAX_MANIFEST_FILES)
        return invalidSelection();
    const seen = new Set();
    const files = [];
    for (const file of input) {
        if (!safePath(file) || seen.has(file.toLowerCase()))
            return invalidSelection();
        seen.add(file.toLowerCase());
        files.push(file);
    }
    return files.sort();
}
function record(input, keys) {
    if (typeof input !== 'object' || input === null || Array.isArray(input) ||
        (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null))
        return false;
    const actual = Object.keys(input);
    return actual.length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(input, key));
}
/** Strictly validate data before it reaches any filesystem operation. */
export function validateWorkspaceManifest(input) {
    if (!record(input, ['version', 'algorithm', 'scope', 'files']) || input.version !== 1 || input.algorithm !== 'sha256' ||
        input.scope !== 'explicit-files' || !Array.isArray(input.files) || input.files.length === 0 || input.files.length > MAX_MANIFEST_FILES)
        return invalidManifest();
    const files = [];
    const seen = new Set();
    for (const file of input.files) {
        if (!record(file, ['path', 'state', 'sha256']) || !safePath(file.path) || seen.has(file.path.toLowerCase()))
            return invalidManifest();
        seen.add(file.path.toLowerCase());
        if (file.state === 'hashed' && typeof file.sha256 === 'string' && /^[a-f0-9]{64}$/.test(file.sha256)) {
            files.push({ path: file.path, state: file.state, sha256: file.sha256 });
        }
        else if ((file.state === 'missing' || file.state === 'unavailable') && file.sha256 === null) {
            files.push({ path: file.path, state: file.state, sha256: null });
        }
        else
            return invalidManifest();
    }
    files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    return { version: 1, algorithm: 'sha256', scope: 'explicit-files', files };
}
function sameObject(a, b) {
    return a.dev === b.dev && a.ino === b.ino && a.ino !== 0n;
}
function sameFile(a, b) {
    return a.isFile() && b.isFile() && a.nlink === 1n && b.nlink === 1n && sameObject(a, b) && a.size === b.size &&
        a.mode === b.mode && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function safeDirectory(info, root) {
    return info.isDirectory() && !info.isSymbolicLink() && info.dev === root.dev && info.ino !== 0n;
}
function safeRegular(info, root) {
    return info.isFile() && !info.isSymbolicLink() && info.dev === root.dev && info.ino !== 0n && info.nlink === 1n && info.size <= BigInt(MAX_MANIFEST_FILE_BYTES);
}
async function unchangedDirectories(dirs, root) {
    for (const dir of dirs) {
        const now = await lstat(dir.path, { bigint: true });
        if (!safeDirectory(now, root) || !sameObject(dir.stat, now) || await realpath(dir.path) !== dir.path)
            return false;
    }
    return true;
}
const openFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
/** Linux's mount ID catches same-device bind mounts that dev alone misses. */
async function mountId(handle) {
    const info = await readFile('/proc/self/fdinfo/' + handle.fd, 'utf8');
    return /^mnt_id:\s*(\d+)\s*$/m.exec(info)?.[1] ?? null;
}
function unavailable(path) { return { path, state: 'unavailable', sha256: null }; }
/** On Linux anchor the traversal to directory descriptors, never to mutable
 * intermediate names. Elsewhere recheck no-link/canonical-path and object IDs
 * before and after opening/reading; Node offers no portable openat primitive.
 * This detects ordinary changes but is not a sandbox against a process racing
 * the same user's filesystem on platforms without descriptor-relative opens. */
async function captureOne(root, rootStat, path, budget, signal) {
    const dirs = [{ path: root, stat: rootStat }];
    const handles = [];
    let file;
    try {
        signal?.throwIfAborted();
        if (!await unchangedDirectories(dirs, rootStat))
            return unavailable(path);
        const linux = process.platform === 'linux';
        let base = root;
        let rootMount = null;
        if (linux) {
            const handle = await open(root, openFlags | constants.O_DIRECTORY);
            handles.push(handle);
            const info = await handle.stat({ bigint: true });
            if (!safeDirectory(info, rootStat) || !sameObject(info, rootStat))
                return unavailable(path);
            rootMount = await mountId(handle);
            if (rootMount === null)
                return unavailable(path);
            base = '/proc/self/fd/' + handle.fd;
        }
        let absolute = root;
        const parts = path.split('/');
        for (let index = 0; index < parts.length - 1; index++) {
            signal?.throwIfAborted();
            const part = parts[index];
            absolute = join(absolute, part);
            const actual = join(base, part);
            let before;
            try {
                before = await lstat(actual, { bigint: true });
            }
            catch (error) {
                if (error.code === 'ENOENT' && await unchangedDirectories(dirs, rootStat))
                    return { path, state: 'missing', sha256: null };
                return unavailable(path);
            }
            if (!safeDirectory(before, rootStat) || await realpath(actual) !== absolute)
                return unavailable(path);
            dirs.push({ path: absolute, stat: before });
            if (linux) {
                const handle = await open(actual, openFlags | constants.O_DIRECTORY);
                handles.push(handle);
                const opened = await handle.stat({ bigint: true });
                if (!safeDirectory(opened, rootStat) || !sameObject(opened, before) || await mountId(handle) !== rootMount)
                    return unavailable(path);
                base = '/proc/self/fd/' + handle.fd;
            }
            else
                base = absolute;
        }
        const name = parts.at(-1);
        absolute = join(absolute, name);
        const actual = join(base, name);
        let before;
        try {
            before = await lstat(actual, { bigint: true });
        }
        catch (error) {
            if (error.code === 'ENOENT' && await unchangedDirectories(dirs, rootStat))
                return { path, state: 'missing', sha256: null };
            return unavailable(path);
        }
        if (!safeRegular(before, rootStat) || await realpath(actual) !== absolute || !await unchangedDirectories(dirs, rootStat) ||
            budget.consumed + Number(before.size) > MAX_MANIFEST_TOTAL_BYTES)
            return unavailable(path);
        file = await open(actual, openFlags);
        const opened = await file.stat({ bigint: true });
        if (!safeRegular(opened, rootStat) || !sameFile(opened, before) || (linux && await mountId(file) !== rootMount) || !await unchangedDirectories(dirs, rootStat))
            return unavailable(path);
        const hash = createHash('sha256').update('workspace-manifest:file:v1\0');
        const buffer = Buffer.alloc(CHUNK_BYTES);
        let remaining = Number(opened.size);
        while (remaining > 0) {
            signal?.throwIfAborted();
            const { bytesRead } = await file.read(buffer, 0, Math.min(remaining, buffer.length), null);
            if (bytesRead === 0)
                return unavailable(path);
            remaining -= bytesRead;
            budget.consumed += bytesRead;
            hash.update(buffer.subarray(0, bytesRead));
        }
        const after = await file.stat({ bigint: true });
        const byName = await lstat(absolute, { bigint: true });
        if (!sameFile(after, opened) || !sameFile(byName, opened) || await realpath(absolute) !== absolute || !await unchangedDirectories(dirs, rootStat))
            return unavailable(path);
        return { path, state: 'hashed', sha256: hash.digest('hex') };
    }
    catch {
        signal?.throwIfAborted();
        return unavailable(path);
    }
    finally {
        await file?.close().catch(() => undefined);
        for (const handle of handles.reverse())
            await handle.close().catch(() => undefined);
    }
}
/** Only the explicitly approved relative file list is read. Unsafe paths are
 * refused as a whole, before any file IO. Unavailable files are not omitted. */
export async function captureWorkspaceManifest(workspaceRoot, selectedFiles, signal) {
    const paths = normalizeSelection(selectedFiles);
    signal?.throwIfAborted();
    const root = await resolveWorkspaceRoot(workspaceRoot);
    let rootStat;
    try {
        rootStat = await lstat(root.absolute, { bigint: true });
        if (!safeDirectory(rootStat, rootStat) || await realpath(root.absolute) !== root.absolute)
            throw new Error();
    }
    catch {
        throw new HandoffError('WORKSPACE_UNAVAILABLE', 'Unable to establish a safe workspace root.');
    }
    const budget = { consumed: 0 };
    const files = [];
    for (const path of paths)
        files.push(await captureOne(root.absolute, rootStat, path, budget, signal));
    return { version: 1, algorithm: 'sha256', scope: 'explicit-files', files };
}
/** Verify only with a separately selected local file list. An imported manifest
 * cannot select files to read. A match compares bytes only, not source identity,
 * metadata or files outside this exact list. */
export async function verifyWorkspaceManifest(workspaceRoot, expected, selectedFiles, signal) {
    const manifest = validateWorkspaceManifest(expected);
    const paths = normalizeSelection(selectedFiles);
    if (paths.length !== manifest.files.length || paths.some((path, index) => path !== manifest.files[index]?.path)) {
        throw new HandoffError('INVALID_ARGUMENT', 'The independently selected local file list must exactly match the explicit-file manifest.');
    }
    const current = await captureWorkspaceManifest(workspaceRoot, paths, signal);
    let matched = 0, stale = 0, unavailable = 0;
    for (const [index, old] of manifest.files.entries()) {
        const actual = current.files[index];
        if (old.state !== 'hashed' || actual.state === 'unavailable')
            unavailable++;
        else if (actual.state === 'missing' || old.sha256 !== actual.sha256)
            stale++;
        else
            matched++;
    }
    return { verdict: stale > 0 ? 'stale' : unavailable > 0 ? 'unverifiable' : 'current', scope: 'explicit-files', matched, stale, unavailable };
}
