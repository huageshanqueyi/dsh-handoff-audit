/** Locate, read and strictly validate a handoff.json selected by the user. */
import { lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, posix } from 'node:path';
import { TextDecoder } from 'node:util';
import { HandoffError } from './errors.js';
import { childPath, resolveExisting } from './paths.js';
import { validateHandoffDocument } from './schema.js';
import { sensitivePath } from './fingerprint.js';
import { MAX_HANDOFF_BYTES } from './types.js';
import { checkPair, PAIR_LOCK } from './pair.js';
async function readBoundedUtf8(absolute, display, signal) {
    signal?.throwIfAborted();
    let handle;
    const before = await lstat(absolute).catch(() => undefined);
    if (!before?.isFile() || before.isSymbolicLink())
        throw new HandoffError('HANDOFF_READ_FAILED', '交接文件不可安全读取。');
    if (before.nlink !== 1)
        throw new HandoffError('PATH_HARDLINK_REJECTED', '交接文件包含硬链接，已拒绝读取。');
    try {
        handle = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    }
    catch (error) {
        throw new HandoffError('HANDOFF_READ_FAILED', `无法打开交接文件 ${display}：${error.code ?? 'unknown error'}`);
    }
    try {
        const info = await handle.stat();
        if (info.nlink !== 1)
            throw new HandoffError('PATH_HARDLINK_REJECTED', '交接文件包含硬链接，已拒绝读取。');
        if (info.dev !== before.dev || info.ino !== before.ino)
            throw new HandoffError('HANDOFF_READ_FAILED', '交接文件在读取前发生替换。');
        if (!info.isFile())
            throw new HandoffError('PATH_NOT_REGULAR_FILE', `交接文件不是普通文件：${display}`);
        if (info.size > MAX_HANDOFF_BYTES) {
            throw new HandoffError('HANDOFF_TOO_LARGE', `交接文件过大（${info.size} 字节，最大允许 ${MAX_HANDOFF_BYTES} 字节）：${display}`);
        }
        const buffer = Buffer.alloc(MAX_HANDOFF_BYTES + 1);
        let length = 0;
        while (length < buffer.length) {
            signal?.throwIfAborted();
            const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
            if (bytesRead === 0)
                break;
            length += bytesRead;
        }
        if (length > MAX_HANDOFF_BYTES) {
            throw new HandoffError('HANDOFF_TOO_LARGE', `交接文件过大（最大允许 ${MAX_HANDOFF_BYTES} 字节）：${display}`);
        }
        const after = await handle.stat();
        const final = await lstat(absolute).catch(() => undefined);
        if (after.nlink !== 1 || final?.nlink !== 1)
            throw new HandoffError('PATH_HARDLINK_REJECTED', '交接文件包含硬链接，已拒绝读取。');
        if (!final?.isFile() || final.isSymbolicLink() || final.dev !== info.dev || final.ino !== info.ino ||
            after.size !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs || length !== info.size) {
            throw new HandoffError('HANDOFF_READ_FAILED', '交接文件在读取期间发生变化。');
        }
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
        }
        catch {
            throw new HandoffError('INVALID_ENCODING', `交接文件不是有效的 UTF-8 文本：${display}`);
        }
    }
    finally {
        await handle.close().catch(() => undefined);
    }
}
async function assertPairNotWriting(directory) {
    try {
        await lstat(childPath(directory, PAIR_LOCK));
        throw new HandoffError('HANDOFF_PAIR_INCOMPLETE', '交接目录有未完成的写入或正在导出；确认没有导出进程后检查备份并重新导出。');
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
}
function parseJson(text, display) {
    const withoutBom = text.replace(/^\uFEFF/, '');
    if (withoutBom.trim().length === 0)
        throw new HandoffError('INVALID_JSON', `交接文件为空：${display}`);
    try {
        return JSON.parse(withoutBom);
    }
    catch {
        // V8 syntax errors can include unredacted fragments of the file.
        throw new HandoffError('INVALID_JSON', '交接文件不是有效的 JSON。');
    }
}
/**
 * Load a handoff JSON selected by the user. The input may be:
 * - a path to handoff.json (or another .json handoff file);
 * - a directory containing handoff.json;
 * - a path to HANDOFF.md, in which case its sibling handoff.json is used.
 */
export async function loadHandoff(workspaceRoot, filePath, options = {}) {
    if (typeof filePath !== 'string' || filePath.trim().length === 0) {
        throw new HandoffError('INVALID_ARGUMENT', 'filePath 必须是非空的交接文件路径。');
    }
    const selected = await resolveExisting(workspaceRoot, filePath, 'filePath', { allowDirectory: true });
    const root = selected.root;
    let jsonRelative = selected.relative;
    if (selected.kind === 'directory') {
        await assertPairNotWriting(selected.absolute);
        const jsonAbsolute = childPath(selected.absolute, 'handoff.json');
        const resolved = await resolveExisting(root.absolute, jsonAbsolute, 'filePath', { allowDirectory: false });
        jsonRelative = resolved.relative;
    }
    else if (basename(selected.absolute).toLowerCase().endsWith('.md')) {
        await assertPairNotWriting(dirname(selected.absolute));
        const sibling = childPath(dirname(selected.absolute), 'handoff.json');
        const siblingRelative = posix.join(posix.dirname(selected.relative), 'handoff.json');
        try {
            const resolved = await resolveExisting(root.absolute, sibling, 'filePath', { allowDirectory: false });
            jsonRelative = resolved.relative;
        }
        catch (error) {
            if (error instanceof HandoffError && (error.code === 'PATH_NOT_FOUND' || error.code === 'PATH_IS_DIRECTORY')) {
                throw new HandoffError('HANDOFF_JSON_MISSING', `${selected.relative} 需要同目录的 handoff.json 才能安全导入；未找到 ${siblingRelative}。`);
            }
            throw error;
        }
    }
    const source = await resolveExisting(root.absolute, jsonRelative, 'filePath', { allowDirectory: false });
    if (!source.relative.toLowerCase().endsWith('.json') || sensitivePath(source.relative)) {
        throw new HandoffError('INVALID_HANDOFF_PATH', '只能读取工作区中的非凭据型 JSON 交接文件。');
    }
    const directory = dirname(source.absolute);
    await assertPairNotWriting(directory);
    const text = await readBoundedUtf8(source.absolute, source.relative, options.signal);
    options.signal?.throwIfAborted();
    const parsed = parseJson(text, source.relative);
    const validated = validateHandoffDocument(parsed);
    const pairWarnings = [];
    let pairUncertain = false;
    const markdownSelected = selected.kind === 'file' && basename(selected.absolute).toLowerCase().endsWith('.md');
    let companionPath;
    {
        const markdownPath = markdownSelected ? selected.absolute : childPath(directory, 'HANDOFF.md');
        try {
            const md = await resolveExisting(root.absolute, markdownPath, 'HANDOFF.md', { allowDirectory: false });
            if (sensitivePath(md.relative))
                throw new HandoffError('INVALID_HANDOFF_PATH', '不能读取凭据型 Markdown 文件。');
            companionPath = md.relative;
            const markdown = await readBoundedUtf8(md.absolute, md.relative, options.signal);
            const result = checkPair(markdown, parsed, validated.document, validated.redactedDuringImport);
            if (result === 'mismatch')
                throw new HandoffError('HANDOFF_PAIR_MISMATCH', 'HANDOFF.md 与所选 JSON 内容不匹配；请重新导出完整文件对。');
            if (result === 'legacy_mismatch') {
                pairUncertain = true;
                pairWarnings.push('旧版或无配对标记的 HANDOFF.md 与 JSON 渲染结果不一致，不能确认两者配对；仅使用 JSON 数据，请先人工核对或重新导出。');
            }
            if (result === 'legacy') {
                pairUncertain = true;
                pairWarnings.push('交接没有配对完整性标记，已按兼容模式读取；请重新导出以启用校验。');
            }
            if (result === 'legacy_redacted') {
                pairUncertain = true;
                pairWarnings.push('旧版交接文件包含现行规则需脱敏的内容；仅返回脱敏后的 JSON 上下文。原始文件未修改，请检查并重新导出安全文件对。');
            }
        }
        catch (error) {
            if (!markdownSelected && error instanceof HandoffError && error.code === 'PATH_NOT_FOUND') {
                pairUncertain = true;
                pairWarnings.push('同目录缺少 HANDOFF.md，无法验证文件配对完整性；仅按 JSON 兼容模式读取。');
            }
            else
                throw error;
        }
    }
    await assertPairNotWriting(directory);
    return {
        ...validated,
        selectedPath: selected.relative,
        sourcePath: source.relative,
        root,
        pairWarnings,
        pairUncertain,
        ...(companionPath !== undefined ? { markdownPath: companionPath } : {}),
    };
}
