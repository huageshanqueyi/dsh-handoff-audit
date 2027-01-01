/** handoff_verify implementation: read-only comparison of a handoff with the current workspace. */
import { lstat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HandoffError } from './errors.js';
import { inspectGit, isAncestor } from './git.js';
import { loadHandoff } from './load.js';
import { isWithin } from './paths.js';
function parseVerifyArgs(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        throw new HandoffError('INVALID_ARGUMENT', '参数必须是对象。');
    }
    const record = raw;
    for (const key of Object.keys(record)) {
        if (key !== 'filePath')
            throw new HandoffError('INVALID_ARGUMENT', '参数包含未知字段（只允许 filePath，字段名已隐藏）。');
    }
    if (typeof record.filePath !== 'string' || record.filePath.trim().length === 0) {
        throw new HandoffError('INVALID_ARGUMENT', 'filePath 必须是非空的交接文件路径。');
    }
    return { filePath: record.filePath };
}
function fileSignature(file) {
    return JSON.stringify([file.path, file.status, file.staged, file.unstaged, file.untracked, file.conflicted, file.originalPath ?? null]);
}
function summarizeFiles(files) {
    if (files.length === 0)
        return '工作区干净（0 个改动文件）';
    const preview = files.slice(0, 5).map((file) => `${file.path} (${file.status})`).join('、');
    return `${files.length} 个改动文件：${preview}${files.length > 5 ? ' 等' : ''}`;
}
function compareFileSets(recorded, current) {
    const recordedMap = new Map(recorded.map((file) => [`${file.path}\0${file.status}`, file]));
    const currentMap = new Map(current.map((file) => [`${file.path}\0${file.status}`, file]));
    const recordedOnly = [];
    const currentOnly = [];
    const changed = [];
    for (const [path, file] of recordedMap) {
        const other = currentMap.get(path);
        if (other === undefined)
            recordedOnly.push(file.path);
        else if (fileSignature(file) !== fileSignature(other))
            changed.push(file.path);
    }
    for (const path of currentMap.keys()) {
        if (!recordedMap.has(path))
            currentOnly.push(path.split('\0')[0]);
    }
    const details = [];
    const limit = 5;
    const describe = (label, paths) => {
        if (paths.length === 0)
            return;
        details.push(`${label}：${paths.slice(0, limit).join('、')}${paths.length > limit ? ` 等 ${paths.length} 项` : ''}`);
    };
    describe('仅当前存在', currentOnly);
    describe('仅交接记录存在', recordedOnly);
    describe('状态发生变化', changed);
    return {
        equal: recordedOnly.length === 0 && currentOnly.length === 0 && changed.length === 0,
        details,
        recordedOnly,
        currentOnly,
        changed,
    };
}
function gitSummary(git) {
    if (git.verification === 'unverified')
        return `无法核实：${git.reason ?? '未知原因'}`;
    const branch = git.detached ? 'detached HEAD' : git.branch ?? '（未命名分支）';
    return `${branch} @ ${git.shortCommit ?? '（无提交）'}，${git.dirty ? `${git.files.length} 个改动文件` : '工作区干净'}`;
}
async function pathStateInside(repoRoot, relPath) {
    if (relPath.includes('\\'))
        return 'unsafe'; // Git records portable slash-delimited names.
    const segments = relPath.split('/').filter((part) => part.length > 0);
    if (segments.length === 0 || segments.some((part) => part === '.' || part === '..'))
        return 'unsafe';
    let current = repoRoot;
    for (let index = 0; index < segments.length; index++) {
        current = join(current, segments[index]);
        let info;
        try {
            info = await lstat(current);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return 'missing';
            return 'unsafe';
        }
        if (info.isSymbolicLink())
            return 'unsafe';
        const last = index === segments.length - 1;
        if (!last && !info.isDirectory() && !info.isSymbolicLink())
            return 'missing';
    }
    return 'present';
}
async function checkRecordedGit(document, inspection) {
    const prefix = inspection.workspacePrefix ?? '';
    const inScope = (path) => !prefix || path.startsWith(prefix + '/');
    const original = document.git;
    const scopedFiles = inspection.snapshot.verification !== 'verified' ? [] : original.files.filter(f => inScope(f.path) && (f.originalPath === undefined || inScope(f.originalPath)));
    const scopeUncertain = scopedFiles.length !== original.files.length;
    const recorded = { ...original, files: scopedFiles, dirty: original.dirty === null ? null : scopedFiles.length > 0 };
    const current = inspection.snapshot;
    const checks = [];
    const staleReasons = [];
    const warnings = [];
    const addCheck = (check) => {
        checks.push(check);
    };
    if (recorded.verification === 'unverified') {
        addCheck({
            id: 'gitSnapshot',
            title: 'Git 快照可用性',
            status: 'unverified',
            detail: `交接文件在导出时无法核实 Git 信息：${recorded.reason ?? '未提供原因'}`,
            expected: gitSummary(recorded),
            actual: gitSummary(current),
        });
        for (const [id, title] of [
            ['commit', 'HEAD Commit'],
            ['branch', '分支'],
            ['workingTree', '改动文件'],
            ['missingFiles', '记录文件是否存在'],
        ]) {
            addCheck({
                id,
                title,
                status: 'unverified',
                detail: '交接文件未记录可核实的 Git 快照，无法比较此项。',
                expected: '未记录',
                actual: current.verification === 'verified' ? gitSummary(current) : '无法核实',
            });
        }
        if (current.verification === 'verified') {
            if (current.dirty) {
                const message = `当前工作区存在未提交改动：${summarizeFiles(current.files)}`;
                warnings.push(message);
                addCheck({ id: 'uncommittedChanges', title: '未提交改动', status: 'warning', detail: message, expected: '交接文件未记录', actual: summarizeFiles(current.files) });
            }
            else {
                addCheck({ id: 'uncommittedChanges', title: '未提交改动', status: 'passed', detail: '当前工作区没有未提交改动。', expected: '交接文件未记录', actual: '工作区干净' });
            }
        }
        else {
            addCheck({ id: 'uncommittedChanges', title: '未提交改动', status: 'unverified', detail: '当前工作区无法核实 Git 状态。', expected: '交接文件未记录', actual: '无法核实' });
        }
        return Promise.resolve({ checks, staleReasons, warnings, verdict: 'unverifiable' });
    }
    // The handoff contains a verified Git snapshot.
    if (current.verification !== 'verified') {
        const isMissingRepo = inspection.unavailableCode === 'NOT_GIT_REPOSITORY';
        const detail = isMissingRepo
            ? '当前工作区不是 Git 仓库，无法匹配交接记录中的 Git 快照。'
            : `当前无法运行 Git：${current.reason ?? '未知原因'}`;
        addCheck({
            id: 'gitSnapshot',
            title: 'Git 快照可用性',
            status: isMissingRepo ? 'failed' : 'unverified',
            detail,
            expected: gitSummary(recorded),
            actual: '无法核实',
        });
        for (const [id, title] of [
            ['commit', 'HEAD Commit'],
            ['branch', '分支'],
            ['workingTree', '改动文件'],
        ]) {
            addCheck({
                id,
                title,
                status: isMissingRepo ? 'failed' : 'unverified',
                detail,
                expected: id === 'commit' ? recorded.commit ?? '（无提交）' : id === 'branch' ? (recorded.detached ? '(detached HEAD)' : recorded.branch ?? '（无）') : summarizeFiles(recorded.files),
                actual: '无法核实',
            });
        }
        addCheck({
            id: 'missingFiles',
            title: '记录文件是否存在',
            status: 'unverified',
            detail: '当前没有可用的 Git 仓库根目录，无法检查交接记录中的文件路径。',
            expected: `${recorded.files.length} 个记录文件`,
            actual: '无法核实',
        });
        addCheck({
            id: 'uncommittedChanges',
            title: '未提交改动',
            status: 'unverified',
            detail,
            expected: '无法核实',
            actual: '无法核实',
        });
        if (isMissingRepo)
            staleReasons.push('当前工作区不是 Git 仓库，与交接记录中的 Git 仓库不一致。');
        return Promise.resolve({
            checks,
            staleReasons,
            warnings,
            verdict: isMissingRepo ? 'stale' : 'unverifiable',
        });
    }
    const repoRoot = inspection.repoRoot;
    if (repoRoot === undefined) {
        throw new HandoffError('GIT_INSPECTION_FAILED', 'Git 检查结果缺少仓库根目录。');
    }
    const repoRootReal = await realpath(repoRoot).catch(() => repoRoot);
    const workspaceRoot = resolve(repoRootReal, prefix);
    if (!isWithin(repoRootReal, workspaceRoot))
        throw new HandoffError('GIT_INSPECTION_FAILED', '工作区范围无法确认。');
    if (recorded.workspacePath != null && current.workspacePath != null && recorded.workspacePath !== current.workspacePath) {
        const detail = '交接记录的仓库相对工作区与当前工作区不一致；请在原工作区核验或重新导出。';
        addCheck({ id: 'workspaceScope', title: '工作区范围', status: 'failed', detail, expected: '交接工作区', actual: '不同工作区' });
        staleReasons.push(detail);
        return { checks, staleReasons, warnings, verdict: 'stale' };
    }
    if (recorded.workspacePath == null || current.workspacePath == null) {
        const detail = '缺少可确认的仓库相对工作区范围（旧 Schema 或脱敏），不能确认工作区身份；请重新导出。';
        addCheck({ id: 'workspaceIdentity', title: '工作区身份', status: 'unverified', detail, expected: '可确认的相对工作区路径', actual: '无法确认' });
        warnings.push(detail);
    }
    else {
        addCheck({ id: 'workspaceIdentity', title: '工作区身份', status: 'passed', detail: '仓库相对工作区路径一致。', expected: '交接工作区', actual: '同一相对工作区' });
    }
    if (scopeUncertain) {
        addCheck({ id: 'workspaceScope', title: '工作区范围', status: 'unverified', detail: '交接记录含当前工作区之外的路径，已忽略且未读取；请在同一工作区重新导出。', expected: '当前工作区内路径', actual: '部分路径越界' });
        warnings.push('交接记录含工作区范围之外的路径，未读取或展示这些路径。');
    }
    // 1. Git snapshot availability
    addCheck({
        id: 'gitSnapshot',
        title: 'Git 快照可用性',
        status: 'passed',
        detail: '交接文件与当前工作区均包含可核实的 Git 快照。',
        expected: gitSummary(recorded),
        actual: gitSummary(current),
    });
    // 2. Commit
    let commitDetail = '';
    if (recorded.commit === current.commit) {
        commitDetail = recorded.commit === null ? '双方均无提交（空仓库）。' : 'HEAD Commit 与交接记录一致。';
        addCheck({
            id: 'commit',
            title: 'HEAD Commit',
            status: 'passed',
            detail: commitDetail,
            expected: recorded.commit ?? '（无提交）',
            actual: current.commit ?? '（无提交）',
        });
    }
    else {
        let relationship = 'Commit 不一致，且记录中的 Commit 不在当前分支历史中。';
        if (recorded.commit !== null && current.commit !== null) {
            const recordedBeforeCurrent = await isAncestor(repoRoot, recorded.commit, current.commit);
            const currentBeforeRecorded = await isAncestor(repoRoot, current.commit, recorded.commit);
            if (recordedBeforeCurrent === true)
                relationship = '当前 HEAD 位于交接记录之后，交接内容可能已过期。';
            else if (currentBeforeRecorded === true)
                relationship = '当前 HEAD 位于交接记录之前（已回退或切换）。';
        }
        else if (recorded.commit === null) {
            relationship = '交接记录没有提交，但当前仓库已有提交。';
        }
        else {
            relationship = '当前仓库尚无提交，交接记录中的 Commit 不存在。';
        }
        commitDetail = relationship;
        addCheck({
            id: 'commit',
            title: 'HEAD Commit',
            status: 'failed',
            detail: relationship,
            expected: recorded.commit ?? '（无提交）',
            actual: current.commit ?? '（无提交）',
        });
        staleReasons.push(`Commit 不一致：交接记录 ${recorded.shortCommit ?? '（无提交）'}，当前 ${current.shortCommit ?? '（无提交）'}。`);
    }
    // 3. Branch
    const expectedBranch = recorded.detached ? '(detached HEAD)' : recorded.branch ?? '（未命名分支）';
    const actualBranch = current.detached ? '(detached HEAD)' : current.branch ?? '（未命名分支）';
    const metadataUncertain = recorded.metadataRedacted === true || current.metadataRedacted === true;
    if (metadataUncertain) {
        addCheck({ id: 'branch', title: '分支', status: 'unverified', detail: 'Git 元数据含疑似敏感内容，已脱敏，无法完整比较分支。', expected: expectedBranch, actual: actualBranch });
        warnings.push('Git 元数据已脱敏，无法完整核验分支及文件路径。');
    }
    else if (recorded.detached === current.detached && recorded.branch === current.branch) {
        addCheck({
            id: 'branch',
            title: '分支',
            status: 'passed',
            detail: recorded.detached ? '双方均为 detached HEAD。' : '当前分支与交接记录一致。',
            expected: expectedBranch,
            actual: actualBranch,
        });
    }
    else {
        addCheck({
            id: 'branch',
            title: '分支',
            status: 'failed',
            detail: '当前分支状态与交接记录不一致，请确认是否切错了分支。',
            expected: expectedBranch,
            actual: actualBranch,
        });
        staleReasons.push(`分支不一致：交接记录 ${expectedBranch}，当前 ${actualBranch}。`);
    }
    // 4. Working tree file changes
    const diff = compareFileSets(recorded.files, current.files);
    if (metadataUncertain) {
        addCheck({ id: 'workingTree', title: '改动文件', status: 'unverified', detail: 'Git 路径或分支已脱敏，无法可靠比较文件清单。', expected: summarizeFiles(recorded.files), actual: summarizeFiles(current.files) });
    }
    else if (diff.equal) {
        addCheck({
            id: 'workingTree',
            title: '改动文件',
            status: 'passed',
            detail: `工作区改动与交接记录一致（${recorded.files.length} 个文件）。`,
            expected: summarizeFiles(recorded.files),
            actual: summarizeFiles(current.files),
        });
    }
    else {
        addCheck({
            id: 'workingTree',
            title: '改动文件',
            status: 'failed',
            detail: `工作区改动与交接记录不一致。${diff.details.length > 0 ? ` ${diff.details.join('；')}。` : ''}`,
            expected: summarizeFiles(recorded.files),
            actual: summarizeFiles(current.files),
        });
        staleReasons.push('工作区改动与交接记录不一致。');
    }
    // Fingerprints verify the actual dirty state, not merely Git status flags.
    const currentByKey = new Map(current.files.map(file => [`${file.path}\0${file.status}`, file]));
    const contentChanges = [];
    const modeChanges = [];
    let modeUncertain = metadataUncertain;
    let unavailable = metadataUncertain;
    for (const file of recorded.files) {
        const other = currentByKey.get(`${file.path}\0${file.status}`);
        if (!other)
            continue; // Status comparison already detects absent entries.
        const before = file.fingerprints;
        const after = other.fingerprints;
        if (!before || !after) {
            unavailable = true;
            modeUncertain = true;
            continue;
        }
        for (const location of ['index', 'worktree']) {
            if (before[location] === null || after[location] === null)
                unavailable = true;
            else if (before[location] !== after[location])
                contentChanges.push(`${file.path} (${location})`);
        }
        const a = before.worktreeMode, b = after.worktreeMode;
        if (a == null || b == null || (a !== b && (a === 'not-tracked' || b === 'not-tracked')))
            modeUncertain = true;
        else if (a !== b)
            modeChanges.push(file.path);
    }
    if (contentChanges.length > 0 && !metadataUncertain) {
        const detail = `文件内容或暂存区指纹已变化：${contentChanges.slice(0, 8).join('、')}`;
        addCheck({ id: 'fingerprints', title: '内容指纹（SHA-256）', status: 'failed', detail, expected: '与交接时一致', actual: '存在变化' });
        staleReasons.push(detail);
    }
    else if (unavailable) {
        const detail = '部分文件缺少可安全比较的指纹（旧版交接、敏感路径、符号链接、大文件或不可读文件）；请重新导出或人工核对。';
        addCheck({ id: 'fingerprints', title: '内容指纹（SHA-256）', status: 'unverified', detail, expected: '完整可比指纹', actual: '部分无法核实' });
        warnings.push(detail);
    }
    else {
        addCheck({ id: 'fingerprints', title: '内容指纹（SHA-256）', status: 'passed', detail: '可匹配改动文件的暂存区和工作区指纹一致。', expected: '与交接时一致', actual: '一致' });
    }
    if (modeChanges.length && !metadataUncertain) {
        const detail = `文件可执行位已变化：${modeChanges.slice(0, 8).join('、')}`;
        addCheck({ id: 'worktreeMode', title: '工作区可执行位', status: 'failed', detail, expected: '与交接时一致', actual: '存在变化' });
        staleReasons.push(detail);
    }
    else if (modeUncertain) {
        const detail = '部分工作区可执行位缺失或不可比较（旧 Schema、不同 Git filemode 配置或平台限制）；请重新导出或人工核对。';
        addCheck({ id: 'worktreeMode', title: '工作区可执行位', status: 'unverified', detail, expected: '可比的可执行位', actual: '部分无法核实' });
        warnings.push(detail);
    }
    else {
        addCheck({ id: 'worktreeMode', title: '工作区可执行位', status: 'passed', detail: '可比较的 Git 可执行位一致（双方均不追踪时不检查）。', expected: '与交接时一致', actual: '一致' });
    }
    // 5. Uncommitted changes
    if (current.dirty) {
        const message = `当前工作区存在未提交改动：${summarizeFiles(current.files)}`;
        addCheck({
            id: 'uncommittedChanges',
            title: '未提交改动',
            status: 'warning',
            detail: message,
            expected: recorded.dirty ? '交接时工作区已有未提交改动' : '交接时工作区干净',
            actual: summarizeFiles(current.files),
        });
        warnings.push(message);
    }
    else {
        addCheck({
            id: 'uncommittedChanges',
            title: '未提交改动',
            status: 'passed',
            detail: '当前工作区没有未提交改动。',
            expected: recorded.dirty ? '交接时工作区已有未提交改动' : '交接时工作区干净',
            actual: '工作区干净',
        });
    }
    // 6. Recorded files still exist
    const missing = [];
    const unsafe = [];
    let checkedCount = 0;
    const seen = new Set();
    for (const file of recorded.files) {
        if (file.status.includes('D'))
            continue; // recorded as deleted at handoff time
        if (seen.has(file.path))
            continue;
        seen.add(file.path);
        checkedCount += 1;
        const state = file.path.startsWith('[REDACTED PATH ') || !inScope(file.path) ? 'unsafe' : await pathStateInside(workspaceRoot, prefix ? file.path.slice(prefix.length + 1) : file.path);
        if (state === 'missing')
            missing.push(file.path);
        else if (state === 'unsafe')
            unsafe.push(file.path);
    }
    if (unsafe.length > 0 && missing.length > 0)
        warnings.push('部分记录路径另无法安全检查。');
    if (unsafe.length > 0 && missing.length === 0) {
        const message = `以下记录文件路径经过符号链接逃出仓库或无法安全检查：${unsafe.slice(0, 5).join('、')}`;
        addCheck({
            id: 'missingFiles',
            title: '记录文件是否存在',
            status: 'unverified',
            detail: message,
            expected: `${checkedCount} 个记录文件`,
            actual: '部分路径无法安全检查',
        });
        warnings.push(message);
    }
    else if (missing.length > 0) {
        addCheck({
            id: 'missingFiles',
            title: '记录文件是否存在',
            status: 'failed',
            detail: `交接记录中的以下文件当前不存在：${missing.slice(0, 10).join('、')}${missing.length > 10 ? ` 等 ${missing.length} 个` : ''}`,
            expected: `${checkedCount} 个非删除记录文件均存在`,
            actual: `${missing.length} 个文件缺失`,
        });
        staleReasons.push(`交接记录中的文件缺失：${missing.slice(0, 10).join('、')}${missing.length > 10 ? ' 等' : ''}。`);
    }
    else {
        addCheck({
            id: 'missingFiles',
            title: '记录文件是否存在',
            status: 'passed',
            detail: checkedCount === 0 ? '交接记录没有需要检查存在的改动文件。' : `记录的 ${checkedCount} 个非删除文件当前均存在。`,
            expected: `${checkedCount} 个非删除记录文件`,
            actual: '均存在',
        });
    }
    const verdict = checks.some((check) => check.status === 'failed') ? 'stale' : checks.some((check) => check.status === 'unverified') ? 'unverifiable' : 'current';
    return Promise.resolve({ checks, staleReasons, warnings, verdict });
}
/** Verify a handoff file against the current workspace without modifying anything. */
export async function verifyHandoff(workspaceRoot, rawArgs, options = {}) {
    const args = parseVerifyArgs(rawArgs);
    const loaded = await loadHandoff(workspaceRoot, args.filePath, options);
    return verifyLoadedHandoff(loaded, options);
}
/** Internal verification of the exact validated snapshot used for rendering. */
export async function verifyLoadedHandoff(loaded, options = {}) {
    const { document } = loaded;
    const sourceAbsolute = loaded.sourcePath === '.'
        ? loaded.root.absolute
        : join(loaded.root.absolute, ...loaded.sourcePath.split('/').filter((part) => part.length > 0));
    const excludeAbsolutePaths = [sourceAbsolute];
    if (loaded.markdownPath !== undefined)
        excludeAbsolutePaths.push(join(loaded.root.absolute, ...loaded.markdownPath.split('/')));
    const inspection = await inspectGit(loaded.root.absolute, { excludeAbsolutePaths, signal: options.signal });
    options.signal?.throwIfAborted();
    const { checks, staleReasons, warnings, verdict: gitVerdict } = await checkRecordedGit(document, inspection);
    warnings.push(...loaded.pairWarnings);
    if (loaded.pairUncertain)
        checks.push({ id: 'handoffPair', title: '交接文件配对', status: 'unverified', detail: '缺少配对文件、完整性标记或 Markdown 与 JSON 无法确认一致。', expected: '完整一致的交接文件对', actual: '无法确认配对' });
    const verdict = loaded.pairUncertain && gitVerdict === 'current' ? 'unverifiable' : gitVerdict;
    const summary = verdict === 'current'
        ? `交接记录与当前工作区一致：Commit、分支、改动文件及可比内容指纹均匹配${warnings.length > 0 ? '，但当前存在需要留意的未提交改动' : ''}。`
        : verdict === 'stale'
            ? `交接记录已过期或当前工作区与记录不一致，共 ${staleReasons.length} 项原因；请重新核对后再继续。`
            : '无法完整核验交接记录：交接文件或当前工作区缺少可比较的 Git 信息、内容指纹，部分路径、工作区身份或交接文件配对无法确认。';
    return {
        verdict,
        filePath: loaded.sourcePath,
        schemaVersion: document.schemaVersion,
        generatedAt: document.generatedAt,
        summary,
        staleReasons,
        warnings,
        checks,
    };
}
