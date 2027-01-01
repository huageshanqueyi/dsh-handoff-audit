/** handoff_import implementation: validate a selected handoff and render untrusted context. */
import { HandoffError } from './errors.js';
import { loadHandoff, type LoadedHandoff } from './load.js';
import { renderImportedContext } from './markdown.js';
import type { ImportResult } from './types.js';

function parseImportArgs(raw: unknown): { filePath: string } {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		throw new HandoffError('INVALID_ARGUMENT', '参数必须是对象。');
	}
	const record = raw as Record<string, unknown>;
	for (const key of Object.keys(record)) {
		if (key !== 'filePath') throw new HandoffError('INVALID_ARGUMENT', '参数包含未知字段（只允许 filePath，字段名已隐藏）。');
	}
	if (typeof record.filePath !== 'string' || record.filePath.trim().length === 0) {
		throw new HandoffError('INVALID_ARGUMENT', 'filePath 必须是非空的交接文件路径。');
	}
	return { filePath: record.filePath };
}

export interface LoadOptions {
	signal?: AbortSignal;
}

/** Validate a handoff file and build a clearly-labelled untrusted context for the current Agent. */
export async function importHandoff(workspaceRoot: string, rawArgs: unknown, options: LoadOptions = {}): Promise<ImportResult> {
	const args = parseImportArgs(rawArgs);
	const loaded = await loadHandoff(workspaceRoot, args.filePath, options);
	return importLoadedHandoff(loaded);
}

/** Internal rendering of an already validated snapshot. */
export function importLoadedHandoff(loaded: LoadedHandoff): ImportResult {
	const { document } = loaded;
	const warnings: string[] = [...loaded.pairWarnings];
	if (loaded.redactedDuringImport) {
		warnings.push('导入校验时发现疑似凭据或控制字符，已在上下文中脱敏或清理；原始文件未被修改。');
	}
	if (document.git.workspacePath == null) warnings.push('交接未记录可确认的仓库相对工作区范围；无法完整核验工作区身份，请重新导出。');
	if (document.schemaVersion !== '1.3' && document.git.files.length) warnings.push('旧版交接未记录工作区可执行位；有改动文件时无法完整核验，请重新导出。');
	if (document.schemaVersion === '1.0') warnings.push('旧版交接不含内容指纹；有未提交改动时无法完整核验，请重新导出。');
	if (document.git.verification === 'unverified') {
		warnings.push('交接文件未包含可核实的 Git 信息，无法通过 handoff_verify 核对分支、Commit 或改动文件。');
	}
	const context = renderImportedContext(document, loaded.sourcePath, loaded.redactedDuringImport);
	const summary = `交接文件格式有效（schema ${document.schemaVersion}）；工作区状态尚未核验，请调用 handoff_verify 核对后再继续写入或发布。`;
	return {
		ok: true,
		sourcePath: loaded.sourcePath,
		schemaVersion: document.schemaVersion,
		generatedAt: document.generatedAt,
		untrusted: true,
		verification: 'not_run',
		projectName: document.project.name,
		summary,
		warnings,
		context,
	};
}
