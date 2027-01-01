#!/usr/bin/env node
/** npm bin: one-shot CLI and the local stdio MCP entry point. */
import { TextDecoder } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { LocalWorkspace, VERSION, publicError } from './adapter.js';
import { HandoffError } from './errors.js';
import { MAX_HANDOFF_BYTES } from './types.js';
const HELP = `handoff-audit ${VERSION}
  export --workspace <absolute-project-dir>     Read export argument JSON from stdin
  import --workspace <absolute-project-dir> --file <relative-path>
  verify --workspace <absolute-project-dir> --file <relative-path>
  checkpoint --workspace <absolute-project-dir>  Read checkpoint action JSON from stdin
  manifest --workspace <absolute-project-dir>    Read explicit-file manifest action JSON from stdin
  watch --workspace <absolute-project-dir> --owner <id> [--interval-seconds <10-3600>]
  mcp --workspace <absolute-project-dir>        Local stdio MCP server

Output: one JSON result on stdout for export/import/verify; errors on stderr.
Exit codes: 0 success/current, 2 stale, 3 unverifiable, 1 error.
  Applies to verify, checkpoint recover and manifest verify (watch is streaming).
No network requests, automatic commits or publication.
`;
async function readArgs() {
    const buffers = [];
    let size = 0;
    for await (const chunk of process.stdin) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        if (size > MAX_HANDOFF_BYTES)
            throw new HandoffError('ARGUMENT_TOO_LARGE', 'Export input exceeds 1 MiB.');
        buffers.push(buf);
    }
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(buffers)));
    }
    catch {
        throw new HandoffError('INVALID_JSON', 'Expected one UTF-8 JSON object on stdin.');
    }
}
async function main(argv) {
    if (argv.length === 0 || (argv.length === 1 && ['--help', '-h'].includes(argv[0]))) {
        process.stdout.write(HELP);
        return;
    }
    if (argv.length === 1 && argv[0] === '--version') {
        process.stdout.write(VERSION + '\n');
        return;
    }
    const [operation, ...rest] = argv;
    if (!['export', 'import', 'verify', 'mcp', 'checkpoint', 'manifest', 'watch'].includes(operation))
        throw new HandoffError('INVALID_ARGUMENT', 'Unknown subcommand. See --help.');
    const flags = new Map();
    for (let i = 0; i < rest.length; i += 2) {
        const flag = rest[i];
        const value = rest[i + 1];
        if (!['--workspace', '--file', '--owner', '--interval-seconds'].includes(flag) || flags.has(flag) || !value || value.startsWith('--'))
            throw new HandoffError('INVALID_ARGUMENT', 'Invalid or duplicate option. See --help.');
        flags.set(flag, value);
    }
    const needsFile = operation === 'import' || operation === 'verify';
    if (!flags.has('--workspace') || needsFile !== flags.has('--file'))
        throw new HandoffError('INVALID_ARGUMENT', 'Explicit --workspace is required; --file is required for import/verify only.');
    if (operation !== 'watch' && (flags.has('--owner') || flags.has('--interval-seconds')))
        throw new HandoffError('INVALID_ARGUMENT', 'Watcher options apply to watch only.');
    const workspace = await LocalWorkspace.open(flags.get('--workspace'));
    if (operation === 'watch') {
        const owner = flags.get('--owner');
        const raw = flags.get('--interval-seconds') ?? '60';
        const seconds = Number(raw);
        if (!owner || !/^\d+$/.test(raw) || !Number.isInteger(seconds) || seconds < 10 || seconds > 3600)
            throw new HandoffError('INVALID_ARGUMENT', 'Watch requires an owner and interval 10–3600 seconds.');
        const controller = new AbortController();
        const stop = () => controller.abort();
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
        try {
            while (!controller.signal.aborted) {
                try {
                    const result = await workspace.run('checkpoint', { action: 'tick', owner }, controller.signal);
                    process.stdout.write(JSON.stringify(result) + '\n');
                }
                catch (error) {
                    if (controller.signal.aborted)
                        break;
                    const e = publicError(error);
                    if (e.code !== 'CHECKPOINT_BUSY')
                        throw error;
                    process.stderr.write(JSON.stringify(e) + '\n');
                }
                await delay(seconds * 1000, undefined, { signal: controller.signal }).catch(error => { if (!controller.signal.aborted)
                    throw error; });
            }
        }
        finally {
            process.off('SIGINT', stop);
            process.off('SIGTERM', stop);
        }
        return;
    }
    if (operation === 'mcp') {
        await (await import('./mcp.js')).runMcp(workspace);
        return;
    }
    const args = ['export', 'checkpoint', 'manifest'].includes(operation) ? await readArgs() : { filePath: flags.get('--file') };
    const result = await workspace.run(operation, args);
    process.stdout.write(JSON.stringify(result) + '\n');
    const verdict = 'verdict' in result ? result.verdict
        : 'comparison' in result ? result.comparison?.verdict
            : 'verification' in result && 'action' in result && result.action === 'recover' && typeof result.verification === 'object' ? result.verification.verdict
                : undefined;
    if (verdict !== undefined)
        process.exitCode = verdict === 'current' ? 0 : verdict === 'stale' ? 2 : 3;
}
main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify(publicError(error)) + '\n');
    process.exitCode = 1;
});
