/** Read-only Git inspection used by export and verify. */
import { execFile } from 'node:child_process';
import { basename, relative, resolve, sep } from 'node:path';
import { realpath } from 'node:fs/promises';
import { ABSENT_INDEX, createWorktreeFingerprinter, indexFingerprints, sensitiveMetadata, sensitivePath } from './fingerprint.js';
import { sanitizeAndRedact } from './redact.js';
import { HandoffError } from './errors.js';
const GIT_TIMEOUT_MS = 20_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;
const ENV_ALLOWLIST = [
    'PATH',
    'Path',
    'SYSTEMROOT',
    'SystemRoot',
    'HOME',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'TEMP',
    'TMP',
    'GIT_EXEC_PATH',
];
function gitEnvironment() {
    const env = {
        GIT_OPTIONAL_LOCKS: '0',
        GIT_TERMINAL_PROMPT: '0',
        LC_ALL: 'C',
    };
    for (const key of ENV_ALLOWLIST) {
        const value = process.env[key];
        if (value !== undefined)
            env[key] = value;
    }
    return env;
}
function runGit(cwd, args) {
    return new Promise((resolvePromise) => {
        try {
            execFile('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
                cwd,
                env: gitEnvironment(),
                encoding: 'utf8',
                timeout: GIT_TIMEOUT_MS,
                maxBuffer: GIT_MAX_BUFFER,
                windowsHide: true,
                shell: false,
            }, (error, stdout, stderr) => {
                if (error === null) {
                    resolvePromise({
                        stdout: String(stdout ?? ''),
                        stderr: String(stderr ?? ''),
                        code: 0,
                        timedOut: false,
                    });
                    return;
                }
                const rawCode = error.code;
                resolvePromise({
                    stdout: String(stdout ?? ''),
                    stderr: String(stderr ?? ''),
                    code: typeof rawCode === 'number' ? rawCode : null,
                    errorCode: typeof rawCode === 'string' ? rawCode : undefined,
                    timedOut: Boolean(error.killed),
                });
            });
        }
        catch (error) {
            const rawCode = error.code;
            resolvePromise({
                stdout: '',
                stderr: error instanceof Error ? error.message : String(error),
                code: null,
                errorCode: typeof rawCode === 'string' ? rawCode : 'SPAWN_FAILED',
                timedOut: false,
            });
        }
    });
}
function unavailable(reason, code) {
    return {
        snapshot: {
            verification: 'unverified',
            isRepository: false,
            branch: null,
            commit: null,
            shortCommit: null,
            detached: false,
            dirty: null,
            files: [],
            reason,
            metadataRedacted: false,
        },
        unavailableCode: code,
    };
}
function toPosix(path) {
    return path.split(sep).join('/');
}
function parsePorcelainStatus(output, excluded) {
    const tokens = output.split('\0');
    const files = [];
    let index = 0;
    while (index < tokens.length) {
        const entry = tokens[index];
        index += 1;
        if (entry === undefined || entry.length < 4 || entry[2] !== ' ')
            continue;
        const indexStatus = entry[0];
        const worktreeStatus = entry[1];
        const path = entry.slice(3);
        let originalPath;
        if ('RC'.includes(indexStatus) || 'RC'.includes(worktreeStatus)) {
            const next = tokens[index];
            if (next !== undefined && next.length > 0) {
                originalPath = next;
                index += 1;
            }
        }
        if (excluded.has(path))
            continue;
        const untracked = indexStatus === '?' && worktreeStatus === '?';
        const conflicted = indexStatus === 'U' || worktreeStatus === 'U'
            || ['AA', 'DD'].includes(`${indexStatus}${worktreeStatus}`);
        const change = {
            path,
            status: `${indexStatus}${worktreeStatus}`,
            staged: !untracked && indexStatus !== ' ' && indexStatus !== '?',
            unstaged: !untracked && worktreeStatus !== ' ' && worktreeStatus !== '?',
            untracked,
            conflicted,
        };
        if (originalPath !== undefined)
            change.originalPath = originalPath;
        files.push(change);
    }
    return files;
}
/**
 * Inspect the repository containing `cwd` without modifying it.
 * Absolute paths in `excludeAbsolutePaths` are omitted from the status file
 * list, so generated handoff files do not make their own snapshot stale.
 */
export async function inspectGit(cwd, options = {}) {
    const probe = await runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
    if (probe.errorCode === 'ENOENT' || probe.errorCode === 'EPERM' || probe.errorCode === 'SPAWN_FAILED') {
        return unavailable(probe.errorCode === 'ENOENT'
            ? '系统中未找到 Git 可执行文件，无法核实 Git 信息。'
            : '无法启动 Git 可执行文件，无法核实 Git 信息。', 'GIT_UNAVAILABLE');
    }
    if (probe.timedOut) {
        throw new HandoffError('GIT_INSPECTION_FAILED', '检查 Git 仓库超时，请确认工作区状态后重试。');
    }
    if (probe.errorCode !== undefined || probe.code !== 0) {
        const stderr = probe.stderr.trim();
        if (probe.code === 128 || /not a git repository/i.test(stderr)) {
            return unavailable('当前工作区不是 Git 仓库，无法核实分支、Commit 和改动文件。', 'NOT_GIT_REPOSITORY');
        }
        throw new HandoffError('GIT_INSPECTION_FAILED', `无法检查 Git 仓库：${sanitizeAndRedact(stderr.split('\n')[0] ?? '').text || probe.errorCode || `exit ${String(probe.code)}`}`);
    }
    if (probe.stdout.trim() !== 'true') {
        return unavailable('当前工作区不在 Git 工作树中，无法核实分支、Commit 和改动文件。', 'NOT_GIT_REPOSITORY');
    }
    const top = await runGit(cwd, ['rev-parse', '--show-toplevel']);
    if (top.code !== 0 || top.stdout.trim().length === 0) {
        throw new HandoffError('GIT_INSPECTION_FAILED', `无法定位 Git 仓库根目录：${sanitizeAndRedact(top.stderr.trim()).text || 'git rev-parse failed'}`);
    }
    const repoRoot = resolve(top.stdout.trim());
    const [branchRun, commitRun, statusRun, indexRun] = await Promise.all([
        runGit(repoRoot, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
        runGit(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']),
        runGit(repoRoot, ['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all']),
        runGit(repoRoot, ['ls-files', '--stage', '-z']),
    ]);
    if (statusRun.timedOut || statusRun.errorCode !== undefined || statusRun.code !== 0) {
        const detail = statusRun.timedOut
            ? '超时'
            : sanitizeAndRedact(statusRun.stderr.trim().split('\n')[0] ?? '').text || statusRun.errorCode || `exit ${String(statusRun.code)}`;
        throw new HandoffError('GIT_INSPECTION_FAILED', `无法读取 Git 工作区状态：${detail}`);
    }
    if (commitRun.timedOut) {
        throw new HandoffError('GIT_INSPECTION_FAILED', '读取 Git HEAD Commit 超时。');
    }
    if (branchRun.timedOut) {
        throw new HandoffError('GIT_INSPECTION_FAILED', '读取 Git 分支超时。');
    }
    const rawBranch = branchRun.code === 0 ? branchRun.stdout.trim() : '';
    const branch = rawBranch.length > 0 ? rawBranch : null;
    const rawCommit = commitRun.code === 0 ? commitRun.stdout.trim() : '';
    const commit = /^[0-9a-f]{7,64}$/i.test(rawCommit) ? rawCommit.toLowerCase() : null;
    const detached = branch === null && commit !== null;
    const excluded = new Set();
    for (const absolute of options.excludeAbsolutePaths ?? []) {
        const rel = relative(repoRoot, absolute);
        if (rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !/^[A-Za-z]:/.test(rel)) {
            excluded.add(toPosix(rel));
        }
    }
    const rawFiles = parsePorcelainStatus(statusRun.stdout, excluded);
    const metadataRedacted = (branch !== null && sensitiveMetadata(branch)) ||
        rawFiles.some(file => sensitiveMetadata(file.path) || (file.originalPath !== undefined && sensitiveMetadata(file.originalPath)));
    const index = indexRun.code === 0 && !indexRun.timedOut && indexRun.errorCode === undefined
        ? indexFingerprints(indexRun.stdout) : null;
    const workspaceRoot = await realpath(cwd);
    const fingerprint = createWorktreeFingerprinter(await realpath(repoRoot), workspaceRoot, options.signal);
    const files = [];
    for (const [i, file] of rawFiles.entries()) {
        options.signal?.throwIfAborted();
        const redactPath = sensitiveMetadata(file.path);
        const redactOriginal = file.originalPath !== undefined && sensitiveMetadata(file.originalPath);
        const skip = redactPath || redactOriginal || sensitivePath(file.path) ||
            (file.originalPath !== undefined && sensitivePath(file.originalPath));
        files.push({
            ...file,
            path: redactPath ? `[REDACTED PATH ${i + 1}]` : file.path,
            ...(redactOriginal ? { originalPath: `[REDACTED ORIGINAL PATH ${i + 1}]` } : {}),
            fingerprints: {
                index: skip || index === null ? null : index.get(file.path) ?? ABSENT_INDEX,
                worktree: skip ? null : await fingerprint(file.path),
            },
        });
    }
    return {
        snapshot: {
            verification: 'verified',
            isRepository: true,
            branch: branch !== null && sensitiveMetadata(branch) ? '[REDACTED BRANCH]' : branch,
            commit,
            shortCommit: commit === null ? null : commit.slice(0, 7),
            detached,
            dirty: files.length > 0,
            files,
            reason: null,
            metadataRedacted,
        },
        repoRoot,
        repositoryName: basename(repoRoot),
    };
}
const COMMIT_PATTERN = /^[0-9a-f]{7,64}$/i;
/** Whether `ancestor` is an ancestor of `descendant`; null when Git could not decide. */
export async function isAncestor(repoRoot, ancestor, descendant) {
    if (!COMMIT_PATTERN.test(ancestor) || !COMMIT_PATTERN.test(descendant))
        return null;
    const result = await runGit(repoRoot, ['merge-base', '--is-ancestor', ancestor, descendant]);
    if (result.errorCode !== undefined || result.timedOut)
        return null;
    if (result.code === 0)
        return true;
    if (result.code === 1)
        return false;
    return null;
}
