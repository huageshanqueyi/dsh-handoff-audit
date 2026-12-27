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
    if (tools == null || typeof tools.register !== 'function' || typeof ctx.effect !== 'function') {
        throw new Error('dsh-handoff-audit: incompatible DSH tools/lifecycle service; use a verified host version');
    }
    // Never permit a partly-registered or unloaded callback to access files,
    // even if a future Host's registration API no longer returns a disposer.
    let active = false;
    const registerTools = () => {
        let ready = false;
        const disposers = [];
        try {
            for (const definition of createToolDefinitions(ctx, () => active && ready)) {
                const remove = tools.register(definition);
                if (typeof remove !== 'function')
                    throw new Error('incompatible registration lifecycle');
                disposers.push(remove);
            }
            ready = true;
            active = true;
        }
        catch {
            active = false;
            for (const remove of disposers.splice(0).reverse()) {
                try {
                    remove();
                }
                catch {
                    // Cleanup continues for the remaining tools.
                }
            }
            throw new Error('dsh-handoff-audit: incompatible DSH tool registration; use a verified host version');
        }
        return () => {
            ready = false;
            active = false;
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
    let disposeTools;
    try {
        ctx.effect(() => (disposeTools = registerTools()));
    }
    catch {
        active = false;
        disposeTools?.();
        throw new Error('dsh-handoff-audit: incompatible DSH tool registration/lifecycle; use a verified host version');
    }
    registerCommands(ctx, () => active);
}
export { TOOL_NAMES };
export * from './core.js';
