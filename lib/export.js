/** handoff_export implementation: collect Git state and write HANDOFF.md + handoff.json. */
import { randomUUID } from 'node:crypto';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { HandoffError } from './errors.js';
import { inspectGit } from './git.js';
import { renderHandoffMarkdown } from './markdown.js';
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
    if (!info.isFile()) {
        throw new HandoffError('OUTPUT_NOT_REGULAR_FILE', `输出路径已存在但不是普通文件：${display}`);
    }
    return true;
}
async function writeExclusive(target, content, display) {
    let handle;
    try {
        handle = await open(target, 'wx');
        await handle.writeFile(content, 'utf8');
    }
    catch (error) {
        const code = error.code;
        if (code === 'EEXIST') {
            throw new HandoffError('OUTPUT_EXISTS', `输出文件已存在，默认不覆盖：${display}。请设置 overwrite=true（需用户明确允许）或更换 outputDir。`);
        }
        throw new HandoffError('OUTPUT_WRITE_FAILED', `写入 ${display} 失败：${code ?? 'unknown error'}`);
    }
    finally {
        await handle?.close().catch(() => undefined);
    }
}
async function writePair(outputDir, files, overwrite) {
    const targets = files.map((file) => ({
        ...file,
        absolute: childPath(outputDir, file.name),
    }));
    let anyExisting = false;
    for (const target of targets) {
        const exists = await checkExistingTarget(target.absolute, target.name);
        anyExisting = anyExisting || exists;
    }
    if (anyExisting && !overwrite) {
        throw new HandoffError('OUTPUT_EXISTS', `输出目录中已存在 HANDOFF.md 或 handoff.json。为避免覆盖，请设置 overwrite=true（需用户明确允许），或更换 outputDir。`);
    }
    if (!overwrite) {
        const written = [];
        try {
            for (const target of targets) {
                await writeExclusive(target.absolute, target.content, target.name);
                written.push(target.absolute);
            }
        }
        catch (error) {
            for (const path of written)
                await unlink(path).catch(() => undefined);
            throw error;
        }
        return false;
    }
    const staged = [];
    try {
        for (const target of targets) {
            const temp = childPath(outputDir, `.${target.name}.${randomUUID()}.tmp`);
            await writeExclusive(temp, target.content, target.name);
            staged.push({ temp, absolute: target.absolute, name: target.name });
        }
        for (let index = 0; index < staged.length; index++) {
            const item = staged[index];
            try {
                await rename(item.temp, item.absolute);
                staged[index] = { ...item, temp: '' };
            }
            catch (error) {
                const code = error.code;
                throw new HandoffError('OUTPUT_WRITE_FAILED', `替换 ${item.name} 失败：${code ?? 'unknown error'}${index > 0 ? '；此前文件可能已更新，请检查输出目录。' : ''}`);
            }
        }
        return anyExisting;
    }
    finally {
        for (const item of staged) {
            if (item.temp.length > 0)
                await unlink(item.temp).catch(() => undefined);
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
    const markdown = renderHandoffMarkdown(document);
    const json = `${JSON.stringify(document, null, 2)}\n`;
    if (Buffer.byteLength(json, 'utf8') > MAX_HANDOFF_BYTES || Buffer.byteLength(markdown, 'utf8') > MAX_HANDOFF_BYTES) {
        throw new HandoffError('HANDOFF_TOO_LARGE', '交接内容超过 1 MiB；请精简交接信息或减少工作区改动后重试。未写入任何交接文件。');
    }
    await ensureOutputDirectory(root, output.absolute);
    options.signal?.throwIfAborted();
    const overwritten = await writePair(output.absolute, [
        { name: 'HANDOFF.md', content: markdown },
        { name: 'handoff.json', content: json },
    ], args.overwrite);
    const warnings = [];
    if (git.verification === 'unverified') {
        warnings.push(git.reason ?? '无法核实 Git 信息，已在交接文件中标明为 unverified。');
    }
    if (git.metadataRedacted || git.files.some(file => !file.fingerprints || file.fingerprints.index === null || file.fingerprints.worktree === null)) {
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
