/** handoff_export implementation: collect Git state and write HANDOFF.md + handoff.json. */
import { randomUUID } from 'node:crypto';
import { lstat, open, rename, unlink, link } from 'node:fs/promises';
import { HandoffError } from './errors.js';
import { inspectGit } from './git.js';
import { PAIR_LOCK, renderPairedMarkdown } from './pair.js';
import { constants } from 'node:fs';
import { childPath, ensureOutputDirectory, resolveOutputDirectory, resolveWorkspaceRoot, } from './paths.js';
import { sanitizeAndRedact } from './redact.js';
import { buildHandoffDocument, normalizeExportArgs, validateHandoffDocument } from './schema.js';
import { MAX_HANDOFF_BYTES, SCHEMA_VERSION } from './types.js';
async function checkExistingTarget(target, display) {
    let info;
    try {
        info = await lstat(target);
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return false;
        throw new HandoffError('OUTPUT_INSPECTION_FAILED', `无法检查输出文件 ${display}：${error.code ?? 'unknown error'}`);
    }
    if (info.isSymbolicLink()) {
        throw new HandoffError('PATH_SYMLINK_REJECTED', `输出文件是符号链接，已拒绝覆盖：${display}`);
    }
    if (info.nlink !== 1)
        throw new HandoffError('PATH_HARDLINK_REJECTED', '输出文件包含硬链接，已拒绝覆盖。');
    if (!info.isFile()) {
        throw new HandoffError('OUTPUT_NOT_REGULAR_FILE', `输出路径已存在但不是普通文件：${display}`);
    }
    return true;
}
async function writeExclusive(target, content, display) {
    let handle;
    try {
        handle = await open(target, 'wx', 0o600);
        await handle.writeFile(content, 'utf8');
        await handle.sync();
    }
    catch (error) {
        const code = error.code;
        if (handle) {
            await handle.close().catch(() => undefined);
            await unlink(target).catch(() => undefined);
        }
        if (code === 'EEXIST') {
            throw new HandoffError('OUTPUT_EXISTS', `输出文件已存在，默认不覆盖：${display}。请设置 overwrite=true（需用户明确允许）或更换 outputDir。`);
        }
        throw new HandoffError('OUTPUT_WRITE_FAILED', `写入 ${display} 失败：${code ?? 'unknown error'}`);
    }
    finally {
        await handle?.close().catch(() => undefined);
    }
}
// Copy an exact, bounded backup to a newly created owner-only file. Never
// use copyFile: it can preserve the old file's broader permissions and follow
// a source replaced with a link between checking and copying.
async function backupExclusive(source, target, display) {
    const before = await lstat(source);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1)
        throw new HandoffError('PATH_HARDLINK_REJECTED', '原交接文件不是独立的普通文件，已拒绝覆盖。');
    if (before.size > MAX_HANDOFF_BYTES)
        throw new HandoffError('HANDOFF_TOO_LARGE', '已有交接文件超过 1 MiB，无法安全备份。');
    const handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const info = await handle.stat();
        if (!info.isFile() || info.nlink !== 1 || info.dev !== before.dev || info.ino !== before.ino || info.size > MAX_HANDOFF_BYTES)
            throw new HandoffError('OUTPUT_INSPECTION_FAILED', '已有交接文件发生变化或无法安全备份。');
        const data = Buffer.alloc(MAX_HANDOFF_BYTES + 1);
        let length = 0;
        while (length < data.length) {
            const { bytesRead } = await handle.read(data, length, data.length - length, null);
            if (!bytesRead)
                break;
            length += bytesRead;
        }
        const after = await handle.stat();
        const final = await lstat(source);
        if (length > MAX_HANDOFF_BYTES || length !== info.size || after.nlink !== 1 || final.nlink !== 1 ||
            !final.isFile() || final.isSymbolicLink() || final.dev !== info.dev || final.ino !== info.ino ||
            after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs) {
            throw new HandoffError('OUTPUT_INSPECTION_FAILED', '已有交接文件在备份期间发生变化。');
        }
        await writeExclusive(target, data.subarray(0, length), display);
    }
    finally {
        await handle.close();
    }
}
// Two paths cannot be atomically renamed together. A persistent writer marker
// blocks readers during publication or after an interrupted export. Stage both
// files first and retain exact backups until both replacements succeed.
export async function writePair(outputDir, files, overwrite, replace = rename, beforeWrite) {
    const lock = childPath(outputDir, PAIR_LOCK);
    const targets = files.map(file => ({ ...file, absolute: childPath(outputDir, file.name),
        temp: childPath(outputDir, `.${file.name}.${randomUUID()}.tmp`), backup: '', existed: false, published: false }));
    if (beforeWrite)
        await beforeWrite([lock, ...targets.flatMap(target => [target.absolute, target.temp])]);
    try {
        await writeExclusive(lock, 'handoff pair write in progress\n', PAIR_LOCK);
    }
    catch (error) {
        if (error instanceof HandoffError && error.code === 'OUTPUT_EXISTS')
            throw new HandoffError('HANDOFF_PAIR_INCOMPLETE', '已有交接写入正在进行或中断；请检查目录后手动恢复。');
        throw error;
    }
    let preserve = false;
    try {
        for (const target of targets)
            target.existed = await checkExistingTarget(target.absolute, target.name);
        const anyExisting = targets.some(target => target.existed);
        if (anyExisting && !overwrite)
            throw new HandoffError('OUTPUT_EXISTS', '输出目录中已存在 HANDOFF.md 或 handoff.json；默认不覆盖。');
        for (const target of targets) {
            await writeExclusive(target.temp, target.content, target.name);
            if (target.existed) {
                target.backup = childPath(outputDir, `.${target.name}.${randomUUID()}.bak`);
                await backupExclusive(target.absolute, target.backup, target.name);
            }
        }
        for (const target of targets) {
            if (target.existed)
                await replace(target.temp, target.absolute);
            else
                await link(target.temp, target.absolute); // exclusive publish, no clobber
            target.published = true;
        }
        return anyExisting;
    }
    catch (error) {
        for (const target of targets.slice().reverse()) {
            if (!target.published)
                continue;
            try {
                if (target.existed)
                    await rename(target.backup, target.absolute);
                else
                    await unlink(target.absolute);
            }
            catch {
                preserve = true;
            }
        }
        if (preserve)
            throw new HandoffError('HANDOFF_PAIR_INCOMPLETE', '交接写入失败且无法完全恢复；保留写入标记与备份，请人工恢复后重试。');
        if (error instanceof HandoffError)
            throw error;
        throw new HandoffError('OUTPUT_WRITE_FAILED', '交接文件写入失败；已恢复原有文件或移除本次创建的文件。');
    }
    finally {
        if (!preserve) {
            for (const target of targets) {
                if (target.temp)
                    await unlink(target.temp).catch(() => undefined);
                if (target.backup)
                    await unlink(target.backup).catch(() => undefined);
            }
            await unlink(lock).catch(() => undefined);
        }
    }
}
/**
 * Export a handoff for the current workspace. Existing files are never
 * overwritten unless `overwrite: true` is supplied by the caller.
 */
export async function exportHandoff(workspaceRoot, rawArgs, options = {}) {
    options.signal?.throwIfAborted();
    const args = normalizeExportArgs(rawArgs);
    const root = await resolveWorkspaceRoot(workspaceRoot);
    const output = await resolveOutputDirectory(root.absolute, args.outputDir);
    if (!options.checkpointInternal && output.relative.split('/').some(part => part.toLowerCase() === '.dsh-handoff-checkpoints')) {
        throw new HandoffError('INVALID_PATH', 'Checkpoint history is reserved; use handoff_checkpoint to create a new entry.');
    }
    const markdownAbsolute = childPath(output.absolute, 'HANDOFF.md');
    const jsonAbsolute = childPath(output.absolute, 'handoff.json');
    const gitInspection = await inspectGit(root.absolute, { excludeAbsolutePaths: [markdownAbsolute, jsonAbsolute], signal: options.signal });
    options.signal?.throwIfAborted();
    const projectNameRaw = args.projectName ?? gitInspection.repositoryName ?? root.name;
    const cleanedProjectName = sanitizeAndRedact(projectNameRaw);
    const projectName = cleanedProjectName.text.trim().slice(0, 200) || 'workspace';
    let redactionApplied = args.redactionApplied || cleanedProjectName.redacted || gitInspection.snapshot.metadataRedacted === true;
    const git = { ...gitInspection.snapshot };
    const generatedAt = (options.now ?? new Date()).toISOString();
    const built = buildHandoffDocument({ ...args, redactionApplied }, { generatedAt, git, projectName });
    // A successful export must be acceptable to its own strict importer.
    const validated = validateHandoffDocument(built);
    const document = validated.document;
    redactionApplied ||= validated.redactedDuringImport;
    document.security.redactionApplied = redactionApplied;
    const markdown = renderPairedMarkdown(document);
    const json = `${JSON.stringify(document, null, 2)}\n`;
    if (Buffer.byteLength(json, 'utf8') > MAX_HANDOFF_BYTES || Buffer.byteLength(markdown, 'utf8') > MAX_HANDOFF_BYTES) {
        throw new HandoffError('HANDOFF_TOO_LARGE', '交接内容超过 1 MiB；请精简交接信息或减少工作区改动后重试。未写入任何交接文件。');
    }
    await ensureOutputDirectory(root, output.absolute);
    options.signal?.throwIfAborted();
    const overwritten = await writePair(output.absolute, [
        { name: 'HANDOFF.md', content: markdown },
        { name: 'handoff.json', content: json },
    ], args.overwrite, undefined, options.beforePairWrite);
    const warnings = [];
    if (git.verification === 'unverified') {
        warnings.push(git.reason ?? '无法核实 Git 信息，已在交接文件中标明为 unverified。');
    }
    if (git.metadataRedacted || git.files.some(file => !file.fingerprints || file.fingerprints.index === null || file.fingerprints.worktree === null || file.fingerprints.worktreeMode === null)) {
        warnings.push('部分 Git 元数据或文件指纹无法安全采集；核验可能返回 unverifiable。');
    }
    if (redactionApplied) {
        warnings.push('输入内容中检测到疑似凭据，已在交接文件中脱敏；原始输入未被写入。');
    }
    const outputDirDisplay = output.relative;
    const prefix = outputDirDisplay === '.' ? '' : `${outputDirDisplay}/`;
    const summary = `已为项目「${projectName}」导出 schema ${SCHEMA_VERSION} 交接文件。Git 信息：${git.verification === 'verified' ? '已核实' : '无法核实（已在文件中标明）'}；未包含原始对话、完整代码或 Git Diff。`;
    return {
        ok: true,
        outputDir: outputDirDisplay,
        markdownPath: `${prefix}HANDOFF.md`,
        jsonPath: `${prefix}handoff.json`,
        schemaVersion: SCHEMA_VERSION,
        generatedAt,
        projectName,
        gitVerification: git.verification,
        overwritten,
        redactionApplied,
        warnings,
        summary,
    };
}
