/** Optional human slash commands mirroring the three handoff tools. */
import { errorMessage } from './errors.js';
import { exportHandoff } from './export.js';
import { importHandoff } from './import.js';
import { renderExportResult, renderImportResult, renderVerifyReport } from './markdown.js';
import { resolveWorkspaceDirectory } from './runtime.js';
import { verifyHandoff } from './verify.js';
export const COMMAND_NAMES = ['handoff-export', 'handoff-import', 'handoff-verify'];
function unquotePath(raw) {
    const trimmed = raw.trim();
    if (trimmed.length >= 2) {
        const first = trimmed[0];
        const last = trimmed[trimmed.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
            return trimmed.slice(1, -1);
        }
    }
    return trimmed;
}
function commandError(error, signal) {
    if (signal.aborted)
        return { kind: 'error', text: '操作已取消。' };
    if (error instanceof SyntaxError) {
        return { kind: 'error', text: `参数 JSON 无法解析：${error.message}` };
    }
    return { kind: 'error', text: `操作失败：${errorMessage(error)}` };
}
async function runExport(ctx, invocation) {
    const raw = invocation.rawInput.trim();
    if (raw.length === 0) {
        return { kind: 'error', text: '用法：/handoff-export {"projectGoal":"...", ...}（参数与 handoff_export 工具相同，JSON 对象必填）。' };
    }
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (error) {
        return { kind: 'error', text: `参数 JSON 无法解析：${error instanceof Error ? error.message : String(error)}。用法：/handoff-export {"projectGoal":"..."}` };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { kind: 'error', text: '参数必须是 JSON 对象，且至少包含 projectGoal。' };
    }
    try {
        const { directory, signal } = await resolveWorkspaceDirectory(ctx, { agent: invocation.agent, signal: invocation.signal });
        const result = await exportHandoff(directory, parsed, { signal });
        return { kind: 'success', text: renderExportResult(result) };
    }
    catch (error) {
        return commandError(error, invocation.signal);
    }
}
async function runImport(ctx, invocation) {
    const filePath = unquotePath(invocation.rawInput);
    if (filePath.length === 0) {
        return { kind: 'error', text: '用法：/handoff-import <handoff.json 或目录路径>（文件必须位于当前工作区内）。' };
    }
    try {
        const { directory, signal } = await resolveWorkspaceDirectory(ctx, { agent: invocation.agent, signal: invocation.signal });
        const result = await importHandoff(directory, { filePath }, { signal });
        return { kind: 'success', text: renderImportResult(result) };
    }
    catch (error) {
        return commandError(error, invocation.signal);
    }
}
async function runVerify(ctx, invocation) {
    const filePath = unquotePath(invocation.rawInput);
    if (filePath.length === 0) {
        return { kind: 'error', text: '用法：/handoff-verify <handoff.json 或目录路径>（文件必须位于当前工作区内）。' };
    }
    try {
        const { directory, signal } = await resolveWorkspaceDirectory(ctx, { agent: invocation.agent, signal: invocation.signal });
        const result = await verifyHandoff(directory, { filePath }, { signal });
        return { kind: 'success', text: renderVerifyReport(result) };
    }
    catch (error) {
        return commandError(error, invocation.signal);
    }
}
/** Build slash-command definitions bound to the plugin context. */
export function createCommandDefinitions(ctx) {
    return [
        {
            name: 'handoff-export',
            description: '从当前工作区导出 Agent 交接文件（HANDOFF.md 与 handoff.json）。参数为 JSON 对象。',
            input: { hint: '{"projectGoal":"...","outputDir":"handoff"}' },
            handler: (invocation) => runExport(ctx, invocation),
        },
        {
            name: 'handoff-import',
            description: '读取并校验交接文件，输出适合当前 Agent 继续工作的不可信上下文（不会自动执行或修改文件）。',
            input: { hint: '<handoff.json 或目录路径>' },
            handler: (invocation) => runImport(ctx, invocation),
        },
        {
            name: 'handoff-verify',
            description: '只读核验交接文件与当前工作区是否一致，报告过期、文件缺失和未提交改动。',
            input: { hint: '<handoff.json 或目录路径>' },
            handler: (invocation) => runVerify(ctx, invocation),
        },
    ];
}
/** Register slash commands only when the Host provides the optional commands service. */
export function registerCommands(ctx) {
    if (typeof ctx.inject !== 'function')
        return;
    try {
        ctx.inject(['commands'], (scope) => {
            if (scope.commands === undefined || typeof scope.commands.register !== 'function')
                return;
            for (const definition of createCommandDefinitions(scope)) {
                try {
                    const remove = scope.commands.register(definition);
                    if (typeof remove === 'function' && typeof scope.effect === 'function') {
                        scope.effect(() => remove);
                    }
                }
                catch (error) {
                    const message = `[dsh-handoff-audit] 注册斜杠指令 ${String(definition.name)} 失败：${errorMessage(error)}`;
                    if (typeof console !== 'undefined' && typeof console.warn === 'function')
                        console.warn(message);
                }
            }
        });
    }
    catch {
        // The commands service is optional; tool registration remains available.
    }
}
