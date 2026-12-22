/** Locate, read and strictly validate a handoff.json selected by the user. */
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname } from 'node:path';
import { TextDecoder } from 'node:util';
import { HandoffError } from './errors.js';
import { childPath, resolveExisting, type WorkspaceRoot } from './paths.js';
import { sanitizeAndRedact } from './redact.js';
import { validateHandoffDocument, type ValidatedHandoff } from './schema.js';
import { sensitivePath } from './fingerprint.js';
import { MAX_HANDOFF_BYTES } from './types.js';

export interface LoadedHandoff extends ValidatedHandoff {
	/** Path the user selected, relative to the workspace root. */
	selectedPath: string;
	/** JSON file actually parsed, relative to the workspace root. */
	sourcePath: string;
	root: WorkspaceRoot;
}

async function readBoundedUtf8(absolute: string, display: string, signal?: AbortSignal): Promise<string> {
	signal?.throwIfAborted();
	let handle;
	try {
		handle = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	} catch (error) {
		throw new HandoffError('HANDOFF_READ_FAILED', `无法打开交接文件 ${display}：${(error as NodeJS.ErrnoException).code ?? 'unknown error'}`);
	}
	try {
		const info = await handle.stat();
		if (!info.isFile()) throw new HandoffError('PATH_NOT_REGULAR_FILE', `交接文件不是普通文件：${display}`);
		if (info.size > MAX_HANDOFF_BYTES) {
			throw new HandoffError(
				'HANDOFF_TOO_LARGE',
				`交接文件过大（${info.size} 字节，最大允许 ${MAX_HANDOFF_BYTES} 字节）：${display}`,
			);
		}
		const buffer = Buffer.alloc(MAX_HANDOFF_BYTES + 1);
		let length = 0;
		while (length < buffer.length) {
			signal?.throwIfAborted();
			const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
			if (bytesRead === 0) break;
			length += bytesRead;
		}
		if (length > MAX_HANDOFF_BYTES) {
			throw new HandoffError('HANDOFF_TOO_LARGE', `交接文件过大（最大允许 ${MAX_HANDOFF_BYTES} 字节）：${display}`);
		}
		try {
			return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
		} catch {
			throw new HandoffError('INVALID_ENCODING', `交接文件不是有效的 UTF-8 文本：${display}`);
		}
	} finally {
		await handle.close().catch(() => undefined);
	}
}

function parseJson(text: string, display: string): unknown {
	const withoutBom = text.replace(/^\uFEFF/, '');
	if (withoutBom.trim().length === 0) throw new HandoffError('INVALID_JSON', `交接文件为空：${display}`);
	try {
		return JSON.parse(withoutBom) as unknown;
	} catch (error) {
		const detail = sanitizeAndRedact(error instanceof Error ? error.message : String(error)).text.slice(0, 200);
		throw new HandoffError('INVALID_JSON', `交接文件不是有效的 JSON：${detail}`);
	}
}

/**
 * Load a handoff JSON selected by the user. The input may be:
 * - a path to handoff.json (or another .json handoff file);
 * - a directory containing handoff.json;
 * - a path to HANDOFF.md, in which case its sibling handoff.json is used.
 */
export async function loadHandoff(
	workspaceRoot: string,
	filePath: unknown,
	options: { signal?: AbortSignal } = {},
): Promise<LoadedHandoff> {
	if (typeof filePath !== 'string' || filePath.trim().length === 0) {
		throw new HandoffError('INVALID_ARGUMENT', 'filePath 必须是非空的交接文件路径。');
	}
	const selected = await resolveExisting(workspaceRoot, filePath, 'filePath', { allowDirectory: true });
	const root = selected.root;
	let jsonRelative = selected.relative;

	if (selected.kind === 'directory') {
		const jsonAbsolute = childPath(selected.absolute, 'handoff.json');
		const resolved = await resolveExisting(root.absolute, jsonAbsolute, 'filePath', { allowDirectory: false });
		jsonRelative = resolved.relative;
	} else if (basename(selected.absolute).toLowerCase().endsWith('.md')) {
		const sibling = childPath(dirname(selected.absolute), 'handoff.json');
		try {
			const resolved = await resolveExisting(root.absolute, sibling, 'filePath', { allowDirectory: false });
			jsonRelative = resolved.relative;
		} catch (error) {
			if (error instanceof HandoffError && (error.code === 'PATH_NOT_FOUND' || error.code === 'PATH_IS_DIRECTORY')) {
				throw new HandoffError(
					'HANDOFF_JSON_MISSING',
					`${selected.relative} 需要同目录的 handoff.json 才能安全导入；未找到 ${jsonRelative}。`,
				);
			}
			throw error;
		}
	}

	const source = await resolveExisting(root.absolute, jsonRelative, 'filePath', { allowDirectory: false });
	if (!source.relative.toLowerCase().endsWith('.json') || sensitivePath(source.relative)) {
		throw new HandoffError('INVALID_HANDOFF_PATH', '只能读取工作区中的非凭据型 JSON 交接文件。');
	}
	const text = await readBoundedUtf8(source.absolute, source.relative, options.signal);
	options.signal?.throwIfAborted();
	const parsed = parseJson(text, source.relative);
	const validated = validateHandoffDocument(parsed);
	return {
		...validated,
		selectedPath: selected.relative,
		sourcePath: source.relative,
		root,
	};
}
