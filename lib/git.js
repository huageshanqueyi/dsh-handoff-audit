/** Read-only Git inspection used by export and verify. */
import { execFile } from 'node:child_process';
import { basename, delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { access, copyFile, lstat, mkdir, mkdtemp, open, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { constants } from 'node:fs';
import { isWithin } from './paths.js';
import { ABSENT_INDEX, createWorktreeFingerprinter, indexFingerprints, sensitiveMetadata, sensitivePath } from './fingerprint.js';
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
];
function gitEnvironment() {
    const env = {
        GIT_OPTIONAL_LOCKS: '0',
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
        GIT_ATTR_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '',
        GIT_PROTOCOL_FROM_USER: '0',
        GIT_NO_REPLACE_OBJECTS: '1',
        LC_ALL: 'C',
    };
    for (const key of ENV_ALLOWLIST) {
        const value = process.env[key];
        if (value !== undefined)
            env[key] = /^path$/i.test(key) ? value.split(delimiter).filter(isAbsolute).join(delimiter) : value;
    }
    return env;
}
async function runGit(cwd, args, extraEnv = {}, input, literalPathspecs = true) {
    const env = { ...gitEnvironment(), ...extraEnv };
    // Resolve the executable outside the repository, including on Windows
    // where searching the current directory for an executable is otherwise possible.
    let executable;
    for (const directory of (env.PATH ?? env.Path ?? '').split(delimiter).filter(isAbsolute)) {
        const candidate = join(directory, process.platform === 'win32' ? 'git.exe' : 'git');
        try {
            await access(candidate);
            if ((await lstat(candidate)).isDirectory())
                continue;
            executable = candidate;
            break;
        }
        catch { /* try next PATH entry */ }
    }
    if (!executable)
        return { stdout: '', stderr: '', code: null, errorCode: 'ENOENT', timedOut: false };
    return new Promise((resolvePromise) => {
        try {
            const child = execFile(executable, ['--no-optional-locks', '--no-pager', ...(literalPathspecs ? ['--literal-pathspecs'] : []), '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), '-c', 'protocol.allow=never', '-c', 'diff.external=', '-c', 'core.pager=', ...args], {
                cwd,
                env,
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
            if (input !== undefined && child.stdin) {
                child.stdin.on('error', () => { });
                child.stdin.end(input);
            }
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
            workspacePath: null,
        },
        unavailableCode: code,
    };
}
// Only the metadata-only config builtin may see the user's configuration
// locations. Never pass this environment to status, ls-files or merge-base.
function configDiscoveryEnvironment() {
    return {
        GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM,
        GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
        GIT_CONFIG_SYSTEM: process.env.GIT_CONFIG_SYSTEM,
        XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    };
}
function scopedConfig(run) {
    if (run.code !== 0 || run.errorCode || run.timedOut || (run.stdout && !run.stdout.endsWith('\0')))
        throw new Error('Git config unavailable');
    const fields = run.stdout ? run.stdout.slice(0, -1).split('\0') : [];
    if (fields.length % 2 !== 0)
        throw new Error('invalid scoped config');
    const records = [];
    for (let i = 0; i < fields.length; i += 2) {
        const scope = fields[i], row = fields[i + 1], n = row.indexOf('\n');
        const key = (n < 0 ? row : row.slice(0, n)).toLowerCase();
        if (!['system', 'global', 'local', 'worktree', 'command'].includes(scope) || !key || key.includes('\uFFFD'))
            throw new Error('unknown Git config scope');
        records.push({ scope, key, value: n < 0 ? 'true' : row.slice(n + 1) });
    }
    return records;
}
const filterKey = /^filter\..+\.(clean|process|smudge|required)$/;
const unsupportedKey = /^(includeif\.|core\.(attributesfile|sparsecheckout|splitindex|ignorestat)$|extensions\.(worktreeconfig|partialclone)$)/;
// Only system-scope, unconditional includes are expanded, and ONLY through
// the metadata-only config builtin. Their contents are not used as config
// files in the isolated repository. Local/global includes remain unsupported.
async function discoverConfig(cwd, run, env) {
    let rows = scopedConfig(run);
    const unsupported = (entry) => unsupportedKey.test(entry.key) ||
        (entry.key.startsWith('include.') && (entry.scope !== 'system' || entry.key !== 'include.path')) ||
        (filterKey.test(entry.key) && (entry.scope !== 'system' || !/^filter\.lfs\.(clean|process|smudge|required)$/.test(entry.key)));
    if (rows.some(unsupported))
        throw new Error('unsupported config');
    if (rows.some(row => row.scope === 'system' && row.key === 'include.path')) {
        const expanded = scopedConfig(await runGit(cwd, ['config', '--system', '--includes', '--null', '--show-scope', '--list'], env));
        if (expanded.some(row => row.scope !== 'system' || unsupported(row)))
            throw new Error('unsupported system include');
        rows = [...expanded, ...rows.filter(row => row.scope !== 'system')];
    }
    return rows;
}
async function noActiveFilters(cwd, options, pathspec, env) {
    const listed = await runGit(cwd, [...options, 'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...pathspec], env);
    if (listed.code !== 0 || listed.errorCode || listed.stderr.trim() || (listed.stdout && !listed.stdout.endsWith('\0')) || listed.stdout.includes('\uFFFD'))
        return false;
    const paths = [...new Set(listed.stdout.split('\0').filter(Boolean))];
    if (paths.length === 0)
        return true;
    const input = paths.join('\0') + '\0';
    for (const cached of [[], ['--cached']]) {
        const result = await runGit(cwd, [...options, 'check-attr', ...cached, '-z', '--stdin', 'filter'], env, input);
        if (result.code !== 0 || result.errorCode || result.stderr.trim() || !result.stdout.endsWith('\0'))
            return false;
        const tokens = result.stdout.slice(0, -1).split('\0');
        if (tokens.length !== paths.length * 3)
            return false;
        for (let i = 0; i < paths.length; i++) {
            if (tokens[i * 3] !== paths[i] || tokens[i * 3 + 1] !== 'filter' || tokens[i * 3 + 2] !== 'unspecified')
                return false;
        }
    }
    return true;
}
function xdgGitDirectory() {
    const xdg = process.env.XDG_CONFIG_HOME;
    const home = process.env.HOME || homedir();
    if (xdg && !isAbsolute(xdg))
        throw new Error('relative XDG config directory');
    if (!xdg && !isAbsolute(home))
        throw new Error('unknown home directory');
    return join(xdg || join(home, '.config'), 'git');
}
// Copy configured ignore patterns as inert bytes; never copy configuration or
// bind an original file into the sandbox. Refuse symlinks, special files,
// concurrent replacement, oversize data and unreadable rules.
async function copyIgnoreRules(source, dest, optional) {
    if (!isAbsolute(source) || /[\0\r\n]/.test(source))
        throw new Error('unsafe ignore path');
    const max = 8 * 1024 * 1024;
    let info;
    try {
        info = await lstat(source);
    }
    catch (error) {
        if (optional && error.code === 'ENOENT') {
            await writeFile(dest, '');
            return;
        }
        throw error;
    }
    if (!info.isFile() || info.isSymbolicLink() || info.size > max)
        throw new Error('unsafe ignore rules');
    const handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const before = await handle.stat();
        if (!before.isFile() || before.ino !== info.ino || before.dev !== info.dev || before.size > max)
            throw new Error('changed ignore rules');
        const buf = Buffer.alloc(max + 1);
        let length = 0;
        while (length < buf.length) {
            const { bytesRead } = await handle.read(buf, length, buf.length - length, null);
            if (!bytesRead)
                break;
            length += bytesRead;
        }
        const after = await handle.stat();
        const current = await lstat(source);
        if (length > max || length !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs ||
            after.ctimeMs !== before.ctimeMs || current.isSymbolicLink() || current.ino !== before.ino || current.dev !== before.dev)
            throw new Error('changed ignore rules');
        await writeFile(dest, buf.subarray(0, length));
    }
    finally {
        await handle.close();
    }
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
        return { ...unavailable(probe.errorCode === 'ENOENT'
                ? '系统中未找到 Git 可执行文件，无法核实 Git 信息。'
                : '无法启动 Git 可执行文件，无法核实 Git 信息。', 'GIT_UNAVAILABLE'), gitExecutableMissing: probe.errorCode === 'ENOENT' };
    }
    if (probe.timedOut) {
        throw new HandoffError('GIT_INSPECTION_FAILED', '检查 Git 仓库超时，请确认工作区状态后重试。');
    }
    if (probe.errorCode !== undefined || probe.code !== 0) {
        const stderr = probe.stderr.trim();
        if (/not a git repository/i.test(stderr)) {
            return unavailable('当前工作区不是 Git 仓库，无法核实分支、Commit 和改动文件。', 'NOT_GIT_REPOSITORY');
        }
        return unavailable('无法确认 Git 仓库；请确认本地 Git 可执行文件和工作区状态。', 'GIT_UNAVAILABLE');
    }
    if (probe.stdout.trim() !== 'true') {
        return unavailable('当前工作区不在 Git 工作树中，无法核实分支、Commit 和改动文件。', options.reservedAbsoluteDirectory ? 'GIT_UNAVAILABLE' : 'NOT_GIT_REPOSITORY');
    }
    const top = await runGit(cwd, ['rev-parse', '--show-toplevel']);
    if (top.code !== 0 || top.stdout.trim().length === 0) {
        throw new HandoffError('GIT_INSPECTION_FAILED', '无法定位 Git 仓库根目录；请确认工作区状态。');
    }
    const repoRoot = await realpath(resolve(top.stdout.trim()));
    const workspaceRoot = await realpath(cwd);
    if (!isWithin(repoRoot, workspaceRoot))
        return unavailable('Git 仓库根目录不包含当前工作区，已拒绝检查。', 'GIT_UNAVAILABLE');
    const workspacePrefix = toPosix(relative(repoRoot, workspaceRoot));
    if (workspacePrefix.length > 2048 || sensitiveMetadata(workspacePrefix) || workspacePrefix.includes('\\')) {
        return unavailable('工作区相对范围无法安全记录，未采集文件。', 'GIT_UNAVAILABLE');
    }
    const pathspec = workspacePrefix ? [workspacePrefix] : ['.'];
    // Discovery and metadata-only commands do not invoke Git's content filters.
    // Run index/status operations against an isolated Git directory with a
    // minimal allowlisted config, never the repository's executable configuration.
    if (process.env.GIT_CONFIG || (process.env.GIT_CONFIG_COUNT && process.env.GIT_CONFIG_COUNT !== '0') || process.env.GIT_CONFIG_PARAMETERS) {
        return unavailable('Git 环境含无法安全复现的配置覆盖，已拒绝检查。', 'GIT_UNAVAILABLE');
    }
    if ([process.env.GIT_CONFIG_GLOBAL, process.env.GIT_CONFIG_SYSTEM].some(path => path && !isAbsolute(path) && path !== 'NUL')) {
        return unavailable('Git 配置位置不是可确认的绝对路径，未采集文件。', 'GIT_UNAVAILABLE');
    }
    const discoveryEnv = configDiscoveryEnvironment();
    const [branchRun, commitRun, configRun, gitPaths, formatRun, ignoreRun] = await Promise.all([
        runGit(repoRoot, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
        runGit(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']),
        runGit(repoRoot, ['config', '--null', '--show-scope', '--list', '--no-includes'], discoveryEnv),
        runGit(repoRoot, ['rev-parse', '--path-format=absolute', '--git-path', 'index', '--git-path', 'objects', '--git-path', 'info/exclude', '--git-path', 'info/attributes']),
        runGit(repoRoot, ['rev-parse', '--show-object-format']),
        runGit(repoRoot, ['config', '--no-includes', '--null', '--type=path', '--get', 'core.excludesfile'], discoveryEnv),
    ]);
    if (configRun.code !== 0 || gitPaths.code !== 0 || formatRun.code !== 0 || (ignoreRun.code !== 0 && ignoreRun.code !== 1) || ignoreRun.errorCode) {
        return unavailable('无法安全读取 Git 配置或索引位置。', 'GIT_UNAVAILABLE');
    }
    let entries;
    try {
        entries = await discoverConfig(repoRoot, configRun, discoveryEnv);
    }
    catch {
        return unavailable('Git 配置含内容过滤器、外部配置或无法安全复现的设置；为避免执行外部命令，未检查工作区状态。', 'GIT_UNAVAILABLE');
    }
    const config = new Map(entries.map(row => [row.key, row.value]));
    const systemLfs = entries.some(row => filterKey.test(row.key));
    // A system LFS declaration is safe to omit only when no relevant file
    // actually uses a filter. Never restore any filter command, even Git LFS.
    if (systemLfs) {
        try {
            xdgGitDirectory();
        } // reject ambiguous default attribute location
        catch {
            return unavailable('无法安全确认系统或全局 Git 属性规则。', 'GIT_UNAVAILABLE');
        }
    }
    let ignoreSource;
    try {
        if (config.has('core.excludesfile')) {
            const effective = entries.filter(row => row.key === 'core.excludesfile').at(-1);
            const resolvedIgnore = effective?.scope === 'system'
                ? await runGit(repoRoot, ['config', '--system', '--includes', '--null', '--type=path', '--get', 'core.excludesfile'], discoveryEnv)
                : ignoreRun;
            if (resolvedIgnore.code !== 0 || resolvedIgnore.errorCode || !resolvedIgnore.stdout.endsWith('\0'))
                throw new Error('missing configured ignore');
            ignoreSource = resolvedIgnore.stdout.slice(0, -1);
            if (!ignoreSource || !isAbsolute(ignoreSource))
                throw new Error('relative ignore path');
        }
        else {
            if (ignoreRun.code !== 1)
                throw new Error('inconsistent ignore configuration');
            ignoreSource = join(xdgGitDirectory(), 'ignore');
        }
    }
    catch {
        return unavailable('无法安全确认 Git 全局忽略规则，未采集文件。', 'GIT_UNAVAILABLE');
    }
    const [indexPath, objectsPath, excludesPath, attributesPath] = gitPaths.stdout.trimEnd().split(/\r?\n/);
    const objectFormat = formatRun.stdout.trim();
    if (![indexPath, objectsPath, excludesPath, attributesPath].every(p => p && isAbsolute(p)) ||
        !['sha1', 'sha256'].includes(objectFormat))
        return unavailable('Git 元数据路径或对象格式无法安全确认。', 'GIT_UNAVAILABLE');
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
    if (!commit && !branch)
        return unavailable('无法确认 Git HEAD。', 'GIT_UNAVAILABLE');
    const sandbox = await mkdtemp(join(tmpdir(), 'dsh-handoff-git-'));
    let statusRun;
    let indexRun;
    let treeRun;
    let reservedPathsIgnored;
    try {
        await mkdir(join(sandbox, 'objects'));
        await mkdir(join(sandbox, 'refs'));
        await mkdir(join(sandbox, 'info'));
        await writeFile(join(sandbox, 'HEAD'), commit ? `${commit}\n` : 'ref: refs/heads/handoff-unborn\n');
        const core = ['[core]', `repositoryformatversion = ${objectFormat === 'sha256' ? 1 : 0}`, 'bare = false'];
        for (const key of ['filemode', 'ignorecase', 'symlinks', 'autocrlf', 'precomposeunicode']) {
            const value = config.get('core.' + key);
            if (value && /^(true|false|input|yes|no|on|off|0|1)$/i.test(value))
                core.push(`${key} = ${value}`);
        }
        if (objectFormat === 'sha256')
            core.push('[extensions]', 'objectformat = sha256');
        await writeFile(join(sandbox, 'config'), core.join('\n') + '\n');
        const isolatedIgnore = join(sandbox, 'global-ignore');
        try {
            await copyIgnoreRules(ignoreSource, isolatedIgnore, !config.has('core.excludesfile'));
        }
        catch {
            return unavailable('无法安全读取 Git 全局忽略规则，未采集文件。', 'GIT_UNAVAILABLE');
        }
        for (const [source, dest] of [[indexPath, join(sandbox, 'index')], [excludesPath, join(sandbox, 'info', 'exclude')], [attributesPath, join(sandbox, 'info', 'attributes')]]) {
            try {
                const info = await lstat(source);
                if (!info.isFile() || info.isSymbolicLink() || info.size > 128 * 1024 * 1024)
                    throw new Error('unsafe Git metadata');
                await copyFile(source, dest);
                // Preserve Git's racy-index detection: a newer copied index could
                // incorrectly hide a same-size, same-timestamp worktree edit.
                if (source === indexPath)
                    await utimes(dest, info.atime, info.mtime);
            }
            catch (e) {
                if (e.code !== 'ENOENT')
                    throw e;
            }
        }
        const env = { GIT_DIR: sandbox, GIT_WORK_TREE: repoRoot, GIT_OBJECT_DIRECTORY: objectsPath };
        const safeOptions = ['-c', 'core.excludesFile=' + isolatedIgnore];
        // A probe filename alone is insufficient: partially matching rules can
        // ignore the probe, yet expose the actual checkpoint pair or temp files.
        // Require the whole directory to be ignored (Git then cannot re-include
        // descendants) and independently confirm every planned write path.
        if (options.reservedAbsoluteDirectory !== undefined) {
            const reserved = options.reservedAbsoluteDirectory;
            if (!isWithin(workspaceRoot, reserved) || reserved === workspaceRoot)
                return unavailable('无法确认内部检查点目录范围。', 'GIT_UNAVAILABLE');
            const candidates = options.requiredIgnoredAbsolutePaths ?? [];
            if (candidates.some(path => !isWithin(reserved, path) || path === reserved))
                return unavailable('无法确认内部检查点写入路径范围。', 'GIT_UNAVAILABLE');
            // check-ignore does not support --literal-pathspecs. Prefix each
            // trusted, bounded repository-relative path with ./ so no pathspec
            // magic or option parsing can be triggered; pass a NUL-separated list.
            const paths = [...new Set(['./' + toPosix(relative(repoRoot, reserved)) + '/',
                    ...candidates.map(path => './' + toPosix(relative(repoRoot, path)))])];
            const checked = await runGit(repoRoot, [...safeOptions, 'check-ignore', '--no-index', '-z', '--stdin'], env, paths.join('\0') + '\0', false);
            if (checked.errorCode || checked.timedOut || (checked.code !== 0 && checked.code !== 1))
                return unavailable('无法安全确认 Git 检查点忽略规则。', 'GIT_UNAVAILABLE');
            const matched = new Set(checked.stdout.split('\0').filter(Boolean));
            reservedPathsIgnored = checked.code === 0 && paths.every(path => matched.has(path));
        }
        if (systemLfs) {
            // Restore ONLY native attribute-data discovery, not Git configuration.
            // Git handles platform-specific default paths and precedence. Explicit
            // core.attributesFile config is still rejected; no filter or external
            // command is present in the isolated config, even if attributes race.
            env.GIT_ATTR_NOSYSTEM = process.env.GIT_ATTR_NOSYSTEM;
            env.XDG_CONFIG_HOME = process.env.XDG_CONFIG_HOME;
        }
        const flags = await runGit(repoRoot, ['ls-files', '-v', '-z', '--', ...pathspec], env);
        if (flags.code !== 0 || flags.errorCode || flags.stdout.split('\0').some(row => row.length > 0 && (!/^[A-Z] /.test(row) || /^S /.test(row)))) {
            return unavailable('当前工作区含 assume-unchanged、skip-worktree 或无法确认的索引标记；未修改索引，无法完整核验。', 'GIT_UNAVAILABLE');
        }
        if (systemLfs && !(await noActiveFilters(repoRoot, safeOptions, pathspec, env))) {
            return unavailable('当前工作区启用了 Git 内容过滤器或无法安全确认属性；未执行过滤器，无法完整核验。', 'GIT_UNAVAILABLE');
        }
        [statusRun, indexRun, treeRun] = await Promise.all([
            runGit(repoRoot, [...safeOptions, '-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all', '--find-renames', '--', ...pathspec], env),
            runGit(repoRoot, ['ls-files', '--stage', '-z', '--', ...pathspec], env),
            commit ? runGit(repoRoot, ['ls-tree', '-r', '-z', commit, '--', ...pathspec], env) : Promise.resolve(undefined),
        ]);
        if (systemLfs && !(await noActiveFilters(repoRoot, safeOptions, pathspec, env))) {
            return unavailable('Git 内容过滤器属性在核验期间变化或无法确认；未执行过滤器，无法完整核验。', 'GIT_UNAVAILABLE');
        }
        if (statusRun.code !== 0 || statusRun.errorCode || indexRun.code !== 0 || indexRun.errorCode ||
            (treeRun !== undefined && (treeRun.code !== 0 || !!treeRun.errorCode || /^160000 /m.test(treeRun.stdout.replace(/\0/g, '\n')))) ||
            /^160000 /m.test(indexRun.stdout.replace(/\0/g, '\n'))) {
            return unavailable('隔离 Git 检查无法完整复现索引或子模块状态，未执行仓库外部命令。', 'GIT_UNAVAILABLE');
        }
    }
    catch {
        return unavailable('无法建立隔离的 Git 只读检查环境。', 'GIT_UNAVAILABLE');
    }
    finally {
        await rm(sandbox, { recursive: true, force: true }).catch(() => undefined);
    }
    const excluded = new Set();
    for (const absolute of options.excludeAbsolutePaths ?? []) {
        const rel = relative(repoRoot, absolute);
        if (rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !/^[A-Za-z]:/.test(rel)) {
            excluded.add(toPosix(rel));
        }
    }
    let reservedDirectoryTracked;
    if (options.reservedAbsoluteDirectory !== undefined) {
        if (!isWithin(workspaceRoot, options.reservedAbsoluteDirectory) || options.reservedAbsoluteDirectory === workspaceRoot)
            return unavailable('无法确认内部检查点目录范围。', 'GIT_UNAVAILABLE');
        const reserved = toPosix(relative(repoRoot, options.reservedAbsoluteDirectory));
        reservedDirectoryTracked = indexRun.stdout.split('\0').some(row => { const tab = row.indexOf('\t'); if (tab < 0)
            return false; const name = row.slice(tab + 1); return name === reserved || name.startsWith(reserved + '/'); });
    }
    const inScope = (path) => !workspacePrefix || path.startsWith(workspacePrefix + '/');
    const parsedFiles = parsePorcelainStatus(statusRun.stdout, excluded);
    if (parsedFiles.some(file => !inScope(file.path) || (file.originalPath !== undefined && !inScope(file.originalPath)))) {
        return unavailable('Git 返回跨工作区改名或越界路径，无法安全核验。', 'GIT_UNAVAILABLE');
    }
    const rawFiles = parsedFiles;
    const metadataRedacted = (branch !== null && sensitiveMetadata(branch)) ||
        rawFiles.some(file => sensitiveMetadata(file.path) || (file.originalPath !== undefined && sensitiveMetadata(file.originalPath)));
    const index = indexRun.code === 0 && !indexRun.timedOut && indexRun.errorCode === undefined
        ? indexFingerprints(indexRun.stdout) : null;
    const modeValue = config.get('core.filemode') ?? 'true';
    if (!/^(true|false|yes|no|on|off|0|1)$/i.test(modeValue))
        return unavailable('无法确认 Git 可执行位配置，未采集文件。', 'GIT_UNAVAILABLE');
    const trackFileMode = /^(true|yes|on|1)$/i.test(modeValue);
    const fingerprint = createWorktreeFingerprinter(await realpath(repoRoot), workspaceRoot, trackFileMode, options.signal);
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
                ...(skip ? { worktree: null, worktreeMode: null } : await fingerprint(file.path)),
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
            workspacePath: workspacePrefix || '.',
        },
        repoRoot,
        workspacePrefix,
        repositoryName: basename(repoRoot),
        ...(reservedDirectoryTracked === undefined ? {} : { reservedDirectoryTracked }),
        ...(reservedPathsIgnored === undefined ? {} : { reservedPathsIgnored }),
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
