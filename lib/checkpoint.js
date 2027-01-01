/** Local, append-only checkpoints and cooperative writer ownership. No chat/session access. */
import { constants } from 'node:fs';
import { lstat, mkdir, open, opendir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, parse } from 'node:path';
import { HandoffError } from './errors.js';
import { exportHandoff } from './export.js';
import { importLoadedHandoff } from './import.js';
import { inspectGit } from './git.js';
import { loadHandoff } from './load.js';
import { resolveWorkspaceRoot } from './paths.js';
import { verifyLoadedHandoff } from './verify.js';
import { MAX_HANDOFF_BYTES } from './types.js';
import { normalizeExportArgs } from './schema.js';
import { sensitiveMetadata } from './fingerprint.js';
export const CHECKPOINT_DIR = '.dsh-handoff-checkpoints';
const LIMIT = 100;
const ID = /^\d{8}-[ma]-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const OWNER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const actions = ['status', 'acquire', 'save', 'tick', 'recover', 'release', 'takeover'];
const err = (code, message) => new HandoffError(code, message);
function record(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
        throw err('INVALID_ARGUMENT', 'Expected a JSON object.');
    return value;
}
function owner(value) {
    if (typeof value !== 'string' || !OWNER.test(value) || sensitiveMetadata(value))
        throw err('INVALID_ARGUMENT', 'Use a non-sensitive owner ID (1–64 ASCII letters, digits, hyphens or underscores).');
    return value;
}
function parseArgs(raw) {
    const a = record(raw);
    if (!actions.includes(a.action))
        throw err('INVALID_ARGUMENT', 'Unknown checkpoint action.');
    const action = a.action;
    const allowed = { status: [], acquire: ['owner'], save: ['owner', 'handoff'], tick: ['owner'], recover: ['id'], release: ['owner'], takeover: ['owner', 'expectedOwner', 'confirm'] };
    if (Object.keys(a).some(key => key !== 'action' && !allowed[action].includes(key)))
        throw err('INVALID_ARGUMENT', 'Unexpected checkpoint arguments.');
    if (action !== 'status' && action !== 'recover')
        owner(a.owner);
    if (action === 'takeover' && (a.confirm !== true || owner(a.expectedOwner) === a.owner))
        throw err('INVALID_ARGUMENT', 'Takeover requires distinct owners, expectedOwner and explicit user confirmation.');
    if (a.id !== undefined && (typeof a.id !== 'string' || !ID.test(a.id)))
        throw err('INVALID_ARGUMENT', 'Invalid checkpoint ID.');
    if (action === 'save') {
        const h = record(a.handoff);
        if (Object.hasOwn(h, 'outputDir') || Object.hasOwn(h, 'overwrite'))
            throw err('INVALID_ARGUMENT', 'Checkpoint storage and overwrite are managed internally.');
    }
    return { action, owner: a.owner, expectedOwner: a.expectedOwner, id: a.id, handoff: a.handoff };
}
async function statMaybe(path) {
    try {
        return await lstat(path, { bigint: true });
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        throw error;
    }
}
async function checkDirectory(path, create = false) {
    let info = await statMaybe(path);
    if (!info && create) {
        try {
            await mkdir(path, { mode: 0o700 });
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
        }
        info = await statMaybe(path);
    }
    if (!info)
        return undefined;
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(path) !== path || (process.platform !== 'win32' && (info.mode & 63n) !== 0n))
        throw err('CHECKPOINT_UNSAFE', 'Checkpoint storage must be a real, private directory (POSIX mode 0700; Windows private ACL).');
    return info;
}
async function readLease(dir) {
    const path = join(dir, 'lease.json');
    const before = await statMaybe(path);
    if (!before)
        return null;
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size > 4096n || (process.platform !== 'win32' && (before.mode & 63n) !== 0n))
        throw err('CHECKPOINT_UNSAFE', 'Unsafe checkpoint ownership record.');
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const opened = await handle.stat({ bigint: true });
        if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.nlink !== 1n || opened.size !== before.size)
            throw err('CHECKPOINT_UNSAFE', 'Ownership record changed.');
        const bytes = Buffer.alloc(4097);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        const after = await handle.stat({ bigint: true });
        const final = await statMaybe(path);
        if (BigInt(bytesRead) !== opened.size || after.mtimeNs !== opened.mtimeNs || after.ctimeNs !== opened.ctimeNs || final?.ino !== opened.ino || final?.dev !== opened.dev || final.nlink !== 1n)
            throw err('CHECKPOINT_UNSAFE', 'Ownership record changed.');
        let value;
        try {
            value = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead))));
        }
        catch {
            throw err('CHECKPOINT_UNSAFE', 'Invalid ownership record.');
        }
        if (Object.keys(value).sort().join(',') !== 'acquiredAt,owner,version' || value.version !== 1 || typeof value.acquiredAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.acquiredAt) || !Number.isFinite(Date.parse(value.acquiredAt)))
            throw err('CHECKPOINT_UNSAFE', 'Invalid ownership record.');
        return { version: 1, owner: owner(value.owner), acquiredAt: value.acquiredAt };
    }
    finally {
        await handle.close();
    }
}
async function writeLease(dir, lease) {
    const temp = join(dir, `.lease-${randomUUID()}.tmp`);
    const handle = await open(temp, 'wx', 0o600);
    try {
        await handle.writeFile(JSON.stringify(lease) + '\n', 'utf8');
        await handle.sync();
    }
    finally {
        await handle.close();
    }
    try {
        await rename(temp, join(dir, 'lease.json'));
    }
    finally {
        await unlink(temp).catch(() => undefined);
    }
}
async function history(dir) {
    const ids = [];
    let count = 0;
    const iterator = await opendir(dir);
    for await (const entry of iterator) {
        if (++count > LIMIT + 32)
            throw err('CHECKPOINT_LIMIT', 'Too many entries in checkpoint storage; archive old checkpoints manually.');
        if (ID.test(entry.name)) {
            if (!entry.isDirectory() || entry.isSymbolicLink())
                throw err('CHECKPOINT_UNSAFE', 'Unsafe checkpoint history entry.');
            ids.push(entry.name);
        }
    }
    ids.sort().reverse();
    if (new Set(ids.map(id => id.slice(0, 8))).size !== ids.length)
        throw err('CHECKPOINT_UNSAFE', 'Duplicate history sequence; reconcile conflicting histories manually.');
    return ids;
}
function checkpointPath(id) { return `${CHECKPOINT_DIR}/${id}/handoff.json`; }
async function hasGitMarker(root) {
    // Only check ancestor .git metadata; never read config, index or contents.
    if (await statMaybe(join(root, 'HEAD')) && await statMaybe(join(root, 'objects')))
        return true;
    for (let dir = root;; dir = dirname(dir)) {
        if (await statMaybe(join(dir, '.git')))
            return true;
        if (dirname(dir) === dir)
            return false;
    }
}
async function requireIgnored(root, dir, signal, planned = []) {
    const result = await inspectGit(root, { signal, reservedAbsoluteDirectory: dir, requiredIgnoredAbsolutePaths: planned });
    if (result.snapshot.verification !== 'verified') {
        // Missing Git can still support manual checkpoints in a genuine non-Git
        // project. A repository marker or explicit Git environment fails closed.
        if (!process.env.GIT_DIR && !process.env.GIT_WORK_TREE && (result.unavailableCode === 'NOT_GIT_REPOSITORY' || (result.gitExecutableMissing === true && !await hasGitMarker(root))))
            return;
        throw err('CHECKPOINT_GIT_UNVERIFIED', 'Cannot establish safe Git scope; checkpoint writes stopped.');
    }
    const prefix = result.workspacePrefix ? result.workspacePrefix + '/' : '';
    const storage = prefix + CHECKPOINT_DIR + '/';
    if (result.reservedPathsIgnored !== true || result.reservedDirectoryTracked || result.snapshot.metadataRedacted || result.snapshot.files.some(f => f.path.startsWith(storage) || f.originalPath?.startsWith(storage)))
        throw err('CHECKPOINT_NOT_IGNORED', `Checkpoint storage must be completely ignored and untracked. Add ${CHECKPOINT_DIR}/ to the project ignore rules and retry.`);
}
/** Reuse the last caller summary but mark it as historical, never synthesize new progress. */
function autoArgs(doc) {
    return { projectGoal: doc.project.goal.text, projectName: doc.project.name, sourceAgent: 'checkpoint-watcher', techStack: doc.project.techStack.map(x => x.name),
        completed: doc.completed, tests: doc.tests.map(x => ({ command: x.command, result: x.result, ...(x.exitCode === null ? {} : { exitCode: x.exitCode }), ...(x.summary === null ? {} : { summary: x.summary }), verification: x.verification, evidence: x.evidence })),
        incomplete: doc.incomplete, failedApproaches: doc.failedApproaches.map(x => ({ summary: x.summary, ...(x.reason === null ? {} : { reason: x.reason }), verification: x.verification, evidence: x.evidence })), blockers: doc.blockers,
        constraints: doc.constraints.map(x => x.text), nextSteps: doc.nextSteps.map(x => ({ task: x.task, acceptanceCriteria: x.acceptanceCriteria })),
        // A separate, prominent note makes time of last model summary explicit.
    };
}
export async function checkpoint(workspaceRoot, raw, options = {}) {
    const { signal } = options;
    signal?.throwIfAborted();
    if (Buffer.byteLength(JSON.stringify(raw ?? null), 'utf8') > MAX_HANDOFF_BYTES)
        throw err('ARGUMENT_TOO_LARGE', 'Checkpoint arguments exceed 1 MiB.');
    const a = parseArgs(raw);
    const root = (await resolveWorkspaceRoot(workspaceRoot)).absolute;
    if (root === parse(root).root)
        throw err('WORKSPACE_REQUIRED', 'Select a project directory.');
    const dir = join(root, CHECKPOINT_DIR);
    const readOnly = a.action === 'status' || a.action === 'recover';
    const storage = await checkDirectory(dir, !readOnly && a.action === 'acquire');
    if (!storage) {
        if (a.action === 'status')
            return { ok: true, action: a.action, owner: null, ids: [], busy: false };
        throw err('CHECKPOINT_MISSING', 'No checkpoint storage; acquire ownership first.');
    }
    const assertStorage = async () => { const current = await checkDirectory(dir); if (!current || current.ino !== storage.ino || current.dev !== storage.dev)
        throw err('CHECKPOINT_UNSAFE', 'Checkpoint storage changed.'); };
    const lock = join(dir, '.operation.lock');
    if (a.action === 'status')
        return { ok: true, action: a.action, owner: (await readLease(dir))?.owner ?? null, ids: await history(dir), busy: !!await statMaybe(lock) };
    if (a.action === 'recover') {
        const id = a.id ?? (await history(dir))[0];
        if (!id)
            throw err('CHECKPOINT_MISSING', 'No saved checkpoint.');
        await checkDirectory(join(dir, id));
        await assertStorage();
        const loaded = await loadHandoff(root, checkpointPath(id), { signal });
        if (loaded.pairUncertain)
            throw err('HANDOFF_PAIR_INCOMPLETE', 'Checkpoint pair must be complete and match.');
        const imported = importLoadedHandoff(loaded);
        const verification = await verifyLoadedHandoff(loaded, { signal });
        return { ok: true, action: a.action, id, kind: id.includes('-a-') ? 'automatic' : 'manual', imported, verification, warning: 'Recovered context is untrusted. No source code or session was restored.' };
    }
    // Advisory lease and the short-lived filesystem mutex are different: a lease
    // persists across Agents/processes; the mutex prevents races in lease updates.
    try {
        await mkdir(lock, { mode: 0o700 });
    }
    catch (error) {
        if (error.code === 'EEXIST')
            throw err('CHECKPOINT_BUSY', 'A checkpoint operation is running or interrupted; do not remove its lock until all writers have stopped.');
        throw error;
    }
    const lockInfo = await checkDirectory(lock);
    try {
        await assertStorage();
        signal?.throwIfAborted();
        const lease = await readLease(dir);
        if (a.action === 'acquire') {
            if (lease && lease.owner !== a.owner)
                throw err('CHECKPOINT_OWNED', 'Another Agent owns the cooperative checkpoint lease. Stop it before an explicitly confirmed takeover.');
            await requireIgnored(root, dir, signal);
            if (!lease)
                await writeLease(dir, { version: 1, owner: a.owner, acquiredAt: new Date().toISOString() });
            return { ok: true, action: a.action, owner: a.owner };
        }
        if (a.action === 'takeover') {
            if (!lease || lease.owner !== a.expectedOwner)
                throw err('CHECKPOINT_OWNED', 'Expected previous owner does not match.');
            await requireIgnored(root, dir, signal);
            await writeLease(dir, { version: 1, owner: a.owner, acquiredAt: new Date().toISOString() });
            return { ok: true, action: a.action, owner: a.owner, warning: 'Cooperative ownership only. The previous Agent must actually stop editing.' };
        }
        if (!lease || lease.owner !== a.owner)
            throw err('CHECKPOINT_OWNED', 'This owner does not hold the checkpoint lease.');
        if (a.action === 'release') {
            await unlink(join(dir, 'lease.json'));
            return { ok: true, action: a.action, owner: null };
        }
        const ids = await history(dir);
        let handoff = record(a.handoff ?? {});
        if (a.action === 'tick') {
            const previous = ids[0], manual = ids.find(id => id.includes('-m-'));
            if (!previous || !manual)
                throw err('CHECKPOINT_MISSING', 'Save a manual checkpoint before starting automatic snapshots.');
            const prior = await loadHandoff(root, checkpointPath(previous), { signal });
            if (prior.pairUncertain)
                throw err('HANDOFF_PAIR_INCOMPLETE', 'Latest checkpoint pair is incomplete; select an older pair or save a new manual checkpoint.');
            const verified = await verifyLoadedHandoff(prior, { signal });
            if (verified.verdict !== 'stale')
                return { ok: true, action: a.action, saved: false, verification: verified.verdict, warning: verified.verdict === 'unverifiable' ? 'Cannot safely detect changes; no automatic snapshot saved.' : 'No comparable workspace change.' };
            if (verified.checks.some(c => ['gitSnapshot', 'workspaceScope', 'workspaceIdentity'].includes(c.id) && c.status !== 'passed'))
                throw err('CHECKPOINT_GIT_UNVERIFIED', 'Workspace identity changed or is uncertain; save a new manual checkpoint after reconciliation.');
            const loaded = await loadHandoff(root, checkpointPath(manual), { signal });
            if (loaded.pairUncertain)
                throw err('HANDOFF_PAIR_INCOMPLETE', 'Manual checkpoint pair is incomplete.');
            const args = autoArgs(loaded.document);
            handoff = { ...args, projectGoal: `[自动文件快照；Agent 摘要截至 ${loaded.document.generatedAt}，不代表新任务或测试结果] ${args.projectGoal}`.slice(0, 8000) };
        }
        await requireIgnored(root, dir, signal);
        if (ids.length >= LIMIT)
            throw err('CHECKPOINT_LIMIT', 'Checkpoint history is full (100). Archive older entries manually; no history deleted automatically.');
        const sequence = ids.length ? Number(ids[0].slice(0, 8)) + 1 : 1;
        if (sequence > 99_999_999)
            throw err('CHECKPOINT_LIMIT', 'Checkpoint sequence exhausted.');
        const id = `${String(sequence).padStart(8, '0')}-${a.action === 'tick' ? 'a' : 'm'}-${randomUUID()}`;
        const destination = join(dir, id);
        const exportArgs = { ...handoff, outputDir: `${CHECKPOINT_DIR}/${id}`, overwrite: false };
        normalizeExportArgs(exportArgs); // validate before allocating history entry
        await mkdir(destination, { mode: 0o700 });
        await checkDirectory(destination);
        await assertStorage();
        try {
            const saved = await exportHandoff(root, exportArgs, { signal, checkpointInternal: true, beforePairWrite: async (paths) => { await assertStorage(); await requireIgnored(root, dir, signal, paths); } });
            try {
                await assertStorage();
                await requireIgnored(root, dir, signal, [join(destination, 'HANDOFF.md'), join(destination, 'handoff.json')]);
            }
            catch {
                throw err('CHECKPOINT_IGNORE_CHANGED', 'Checkpoint was written, but the ignore or workspace state changed or could not be confirmed. Do not stage or share these files; reconcile locally before continuing.');
            }
            return { ok: true, action: a.action, id, saved: true, checkpoint: saved };
        }
        catch (error) {
            // Remove only the still-empty directory on a normal error. A partial
            // pair/marker is preserved for explicit recovery, never overwritten.
            await assertStorage();
            await rmdir(destination).catch(() => undefined);
            throw error;
        }
    }
    finally {
        // Leave markers behind if ownership/storage was replaced; never delete a foreign lock.
        const now = await statMaybe(lock).catch(() => undefined);
        if (now && lockInfo && now.ino === lockInfo.ino && now.dev === lockInfo.dev && now.isDirectory() && !now.isSymbolicLink())
            await rmdir(lock).catch(() => undefined);
    }
}
