/** Optional human slash commands mirroring the three handoff tools. */
import { errorMessage, HandoffError } from './errors.js';
import { exportHandoff } from './export.js';
import { importHandoff } from './import.js';
import { renderExportResult, renderImportResult, renderVerifyReport } from './markdown.js';
import { resolveWorkspaceDirectory } from './runtime.js';
import { verifyHandoff } from './verify.js';
import { checkpoint } from './checkpoint.js';
import { workspaceManifest } from './manifest-operation.js';
export const COMMAND_NAMES = ['handoff-export', 'handoff-import', 'handoff-verify', 'handoff-checkpoint', 'handoff-manifest'];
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
    catch {
        return commandError(new HandoffError('INVALID_JSON', '参数 JSON 无法解析。用法：/handoff-export {"projectGoal":"..."}'), invocation.signal);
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
export function createCommandDefinitions(ctx, isActive = () => true) {
    const inactive = () => ({ kind: 'error', text: 'DSH 插件未处于活动状态；请使用已验证的宿主版本或重新加载插件。' });
    return [
        ...['checkpoint', 'manifest'].map(op => ({ name: `handoff-${op}`, description: op === 'checkpoint' ? '本地检查点与协作接管（JSON 参数）' : '指定文件只读指纹核验（JSON 参数）', input: { hint: '{"action":"' + (op === 'checkpoint' ? 'status' : 'capture') + '"}' }, handler: async (invocation) => { if (!isActive())
                return inactive(); try {
                if (Buffer.byteLength(invocation.rawInput, 'utf8') > 1024 * 1024)
                    throw new HandoffError('ARGUMENT_TOO_LARGE', '参数超过 1 MiB。');
                let args;
                try {
                    args = JSON.parse(invocation.rawInput);
                }
                catch {
                    throw new HandoffError('INVALID_JSON', '参数不是有效 JSON。');
                }
                const { directory, signal } = await resolveWorkspaceDirectory(ctx, { agent: invocation.agent, signal: invocation.signal });
                const result = op === 'checkpoint' ? await checkpoint(directory, args, { signal }) : await workspaceManifest(directory, args, signal);
                return { kind: 'success', text: JSON.stringify(result) };
            }
            catch (error) {
                return commandError(error, invocation.signal);
            } } })),
        {
            name: 'handoff-export',
            description: '从当前工作区导出 Agent 交接文件（HANDOFF.md 与 handoff.json）。参数为 JSON 对象。',
            input: { hint: '{"projectGoal":"...","outputDir":"handoff"}' },
            handler: (invocation) => isActive() ? runExport(ctx, invocation) : inactive(),
        },
        {
            name: 'handoff-import',
            description: '读取并校验交接文件，输出适合当前 Agent 继续工作的不可信上下文（不会自动执行或修改文件）。',
            input: { hint: '<handoff.json 或目录路径>' },
            handler: (invocation) => isActive() ? runImport(ctx, invocation) : inactive(),
        },
        {
            name: 'handoff-verify',
            description: '只读核验交接文件与当前工作区是否一致，报告过期、文件缺失和未提交改动。',
            input: { hint: '<handoff.json 或目录路径>' },
            handler: (invocation) => isActive() ? runVerify(ctx, invocation) : inactive(),
        },
    ];
}
/** Register slash commands only when the Host provides the optional commands service. */
export function registerCommands(ctx, isActive = () => true) {
    if (typeof ctx.inject !== 'function')
        return;
    try {
        ctx.inject(['commands'], (scope) => {
            if (scope.commands == null || typeof scope.commands.register !== 'function' || typeof scope.effect !== 'function')
                return;
            for (const definition of createCommandDefinitions(scope, isActive)) {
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
