/** Workspace-confined path handling for handoff files. */
import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { HandoffError } from './errors.js';
function toPosix(path) {
    return path.split(sep).join('/');
}
export function isWithin(root, target) {
    const rel = relative(root, target);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}
function looksAbsolute(input) {
    return isAbsolute(input) || /^[A-Za-z]:[\\/]/.test(input) || input.startsWith('\\\\');
}
function hasParentSegment(input) {
    return input.split(/[\\/]+/).some((segment) => segment === '..');
}
function assertPathString(value, field) {
    if (typeof value !== 'string' || value.length === 0 || value.trim().length === 0) {
        throw new HandoffError('INVALID_PATH', `${field} 必须是非空路径字符串。`);
    }
    if (value.includes('\0')) {
        throw new HandoffError('INVALID_PATH', `${field} 包含非法 NUL 字符。`);
    }
    if (value.length > 2048) {
        throw new HandoffError('INVALID_PATH', `${field} 过长（最多 2048 字符）。`);
    }
    return value;
}
/** Resolve the canonical workspace root; it must already exist and be a directory. */
export async function resolveWorkspaceRoot(directory) {
    if (typeof directory !== 'string' || directory.trim().length === 0) {
        throw new HandoffError('WORKSPACE_UNAVAILABLE', '无法确定当前工作区目录。');
    }
    let canonical;
    try {
        canonical = await realpath(resolve(directory));
    }
    catch {
        throw new HandoffError('WORKSPACE_UNAVAILABLE', '当前工作区目录不存在或不可访问。');
    }
    const info = await stat(canonical);
    if (!info.isDirectory()) {
        throw new HandoffError('WORKSPACE_UNAVAILABLE', '当前工作区路径不是目录。');
    }
    return { absolute: canonical, name: basename(canonical) };
}
/** Reject a symlink anywhere between the workspace root and target. */
async function walkWithoutSymlinks(root, target, mustExist) {
    const rel = relative(root, target);
    if (rel === '')
        return;
    const segments = rel.split(sep).filter((part) => part.length > 0);
    let current = root;
    for (let index = 0; index < segments.length; index++) {
        current = join(current, segments[index]);
        let info;
        try {
            info = await lstat(current);
        }
        catch (error) {
            const code = error.code;
            if (code === 'ENOENT') {
                if (mustExist) {
                    throw new HandoffError('PATH_NOT_FOUND', `路径不存在：${toPosix(relative(root, target))}`);
                }
                return;
            }
            throw new HandoffError('PATH_UNREADABLE', `无法访问路径 ${toPosix(relative(root, target))}：${code ?? 'unknown error'}`);
        }
        if (info.isSymbolicLink()) {
            throw new HandoffError('PATH_SYMLINK_REJECTED', `拒绝访问符号链接：${toPosix(relative(root, current))}。请使用工作区内真实文件或目录。`);
        }
        const isLast = index === segments.length - 1;
        if (!isLast && !info.isDirectory()) {
            throw new HandoffError('PATH_NOT_DIRECTORY', `路径中的 ${toPosix(relative(root, current))} 不是目录。`);
        }
    }
}
/**
 * Resolve a user-supplied path inside the workspace. Relative paths always
 * resolve from the workspace root. ".." segments are rejected everywhere;
 * absolute paths are accepted only when they remain inside the workspace.
 */
async function resolvePath(workspaceRoot, value, field, options) {
    const input = assertPathString(value, field);
    if (hasParentSegment(input)) {
        throw new HandoffError('PATH_TRAVERSAL', `${field} 不允许包含 ".." 路径段。`);
    }
    if (process.platform !== 'win32' && (/^[A-Za-z]:[\\/]/.test(input) || input.startsWith('\\\\'))) {
        throw new HandoffError('PATH_OUTSIDE_WORKSPACE', `${field} 使用了当前平台无法解析的 Windows 绝对路径，已拒绝访问。`);
    }
    const root = await resolveWorkspaceRoot(workspaceRoot);
    const absoluteInput = looksAbsolute(input);
    if (absoluteInput && !options.allowAbsolute) {
        throw new HandoffError('PATH_MUST_BE_RELATIVE', `${field} 必须是相对于工作区根目录的路径，不能是绝对路径。`);
    }
    // Accept Windows separators for relative paths on every platform.
    const normalizedInput = absoluteInput ? input : input.replace(/\\/g, '/');
    const candidate = absoluteInput ? resolve(normalizedInput) : resolve(root.absolute, normalizedInput);
    if (!isWithin(root.absolute, candidate)) {
        throw new HandoffError('PATH_OUTSIDE_WORKSPACE', `${field} 指向工作区之外，已拒绝访问。`);
    }
    await walkWithoutSymlinks(root.absolute, candidate, options.mustExist);
    const rel = relative(root.absolute, candidate);
    return { root, absolute: candidate, relative: rel === '' ? '.' : toPosix(rel) };
}
/** Resolve an existing regular file or directory selected by the user. */
export async function resolveExisting(workspaceRoot, value, field, options) {
    const resolved = await resolvePath(workspaceRoot, value, field, { allowAbsolute: true, mustExist: true });
    const info = await lstat(resolved.absolute);
    if (info.isSymbolicLink()) {
        throw new HandoffError('PATH_SYMLINK_REJECTED', `拒绝访问符号链接：${resolved.relative}`);
    }
    if (info.isDirectory()) {
        if (!options.allowDirectory) {
            throw new HandoffError('PATH_IS_DIRECTORY', `${field} 必须指向文件，但指向了目录：${resolved.relative}`);
        }
        return { ...resolved, kind: 'directory' };
    }
    if (!info.isFile()) {
        throw new HandoffError('PATH_NOT_REGULAR_FILE', `${field} 必须指向普通文件：${resolved.relative}`);
    }
    return { ...resolved, kind: 'file' };
}
/** Resolve an output directory relative to the workspace root, without creating it. */
export async function resolveOutputDirectory(workspaceRoot, value) {
    const resolved = await resolvePath(workspaceRoot, value, 'outputDir', { allowAbsolute: false, mustExist: false });
    const info = await lstat(resolved.absolute).catch(() => undefined);
    if (info !== undefined && !info.isDirectory()) {
        throw new HandoffError('OUTPUT_NOT_DIRECTORY', `outputDir 已存在但不是目录：${resolved.relative}`);
    }
    return resolved;
}
/** Create the output directory after proving that no component is a symlink. */
export async function ensureOutputDirectory(root, absolute) {
    if (!isWithin(root.absolute, absolute)) {
        throw new HandoffError('PATH_OUTSIDE_WORKSPACE', '输出目录指向工作区之外，已拒绝访问。');
    }
    const rel = relative(root.absolute, absolute);
    const segments = rel === '' ? [] : rel.split(sep).filter((part) => part.length > 0);
    let current = root.absolute;
    for (const segment of segments) {
        current = join(current, segment);
        let info;
        try {
            info = await lstat(current);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw new HandoffError('OUTPUT_DIR_FAILED', `无法检查输出目录：${toPosix(relative(root.absolute, current))}`);
            }
            try {
                await mkdir(current);
            }
            catch (mkdirError) {
                if (mkdirError.code !== 'EEXIST') {
                    throw new HandoffError('OUTPUT_DIR_FAILED', `无法创建输出目录 ${toPosix(relative(root.absolute, current))}：${mkdirError.code ?? 'unknown error'}`);
                }
            }
            info = await lstat(current);
        }
        if (info.isSymbolicLink()) {
            throw new HandoffError('PATH_SYMLINK_REJECTED', `输出目录包含符号链接：${toPosix(relative(root.absolute, current))}`);
        }
        if (!info.isDirectory()) {
            throw new HandoffError('OUTPUT_NOT_DIRECTORY', `输出路径不是目录：${toPosix(relative(root.absolute, current))}`);
        }
    }
}
/** Display an absolute path relative to the workspace root, with forward slashes. */
export function displayRelative(root, absolute) {
    const rel = relative(root.absolute, absolute);
    return rel === '' ? '.' : toPosix(rel);
}
/** Build a child path with a fixed base name inside a directory. */
export function childPath(directory, name) {
    if (name.includes('/') || name.includes('\\') || name === '.' || name === '..' || name.includes('\0')) {
        throw new HandoffError('INVALID_PATH', `非法文件名：${name}`);
    }
    return join(directory, name);
}
