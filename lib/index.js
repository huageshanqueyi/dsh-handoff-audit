/**
 * dsh-handoff-audit — cross-agent development handoff for DeepSeek Harness.
 *
 * Registers handoff_export, handoff_import and handoff_verify, plus matching
 * slash commands when the optional `commands` service is mounted.
 */
import { registerCommands } from './commands.js';
import { createToolDefinitions, TOOL_NAMES } from './tool-definitions.js';
export const name = 'dsh-handoff-audit';
/** The tools service is required; working-directory and commands are optional. */
export const inject = ['tools'];
export function apply(ctx) {
    const tools = ctx.tools;
    if (tools === undefined || typeof tools.register !== 'function') {
        throw new Error('dsh-handoff-audit: tools service is unavailable');
    }
    const registerTools = () => {
        const disposers = [];
        try {
            for (const definition of createToolDefinitions(ctx)) {
                const remove = tools.register(definition);
                if (typeof remove === 'function')
                    disposers.push(remove);
            }
        }
        catch (error) {
            for (const remove of disposers.splice(0).reverse()) {
                try {
                    remove();
                }
                catch {
                    // Preserve the original registration failure.
                }
            }
            throw error;
        }
        return () => {
            for (const remove of disposers.splice(0).reverse()) {
                try {
                    remove();
                }
                catch {
                    // Cleanup continues for the remaining tools.
                }
            }
        };
    };
    if (typeof ctx.effect === 'function') {
        ctx.effect(() => registerTools());
    }
    else {
        registerTools();
    }
    registerCommands(ctx);
}
export { TOOL_NAMES };
export { exportHandoff } from './export.js';
export { importHandoff } from './import.js';
export { verifyHandoff } from './verify.js';
export { loadHandoff } from './load.js';
export { HandoffError } from './errors.js';
export { redactSecrets, sanitizeText, sanitizeAndRedact } from './redact.js';
export { renderHandoffMarkdown, renderImportedContext, renderVerifyReport } from './markdown.js';
export { normalizeExportArgs, validateHandoffDocument } from './schema.js';
