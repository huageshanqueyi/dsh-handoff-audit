import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

export const sourceBin = fileURLToPath(new URL('../lib/cli.js', import.meta.url));

export function cli(workspace, operation, args, bin = sourceBin) {
	const params = [bin, operation, '--workspace', workspace];
	if (['import','verify'].includes(operation)) params.push('--file', args.filePath);
	const result = spawnSync(process.execPath, params, {
		input: ['export','checkpoint','manifest'].includes(operation) ? JSON.stringify(args) : undefined,
		encoding: 'utf8', timeout: 45_000, windowsHide: true,
	});
	if (result.error) throw result.error;
	return { status: result.status, stdout: result.stdout, stderr: result.stderr,
		data: JSON.parse(result.status === 1 ? result.stderr : result.stdout) };
}

export async function withMcp(workspace, name, callback, bin = sourceBin) {
	// Real SDK wire client and server process, not a mock. Client names label
	// simulated agents, NOT authenticated Codex or Antigravity host sessions.
	const client = new Client({ name, version: '1.0.0' });
	const transport = new StdioClientTransport({
		command: process.execPath, args: [bin, 'mcp', '--workspace', workspace],
		env: Object.fromEntries(Object.entries(process.env).filter(([, v]) => typeof v === 'string')),
		stderr: 'pipe',
	});
	let stderr = '';
	transport.stderr?.on('data', chunk => { stderr += chunk; });
	try {
		await client.connect(transport);
		const list = await client.listTools();
		assert.deepEqual(list.tools.map(t => t.name).sort(), ['handoff_checkpoint','handoff_export','handoff_import','handoff_manifest','handoff_verify']);
		for (const t of list.tools) {
			assert.equal(t.inputSchema.additionalProperties, false);
			assert.equal(t.outputSchema?.type, 'object');
			assert.equal(t.outputSchema.oneOf.length, 2, 'structured success and error schemas');
		}
		assert.equal(list.tools.some(t => 'workspace' in t.inputSchema.properties), false);
		const call = async (op, args, expectError = false) => {
			const result = await client.callTool({ name: 'handoff_' + op, arguments: args });
			assert.equal(Boolean(result.isError), expectError, JSON.stringify(result));
			const text = result.content.find(c => c.type === 'text').text;
			const data = JSON.parse(text);
			assert.deepEqual(data, result.structuredContent);
			return data;
		};
		await callback(call, client);
		assert.equal(stderr, '', 'normal protocol calls should not produce diagnostic noise');
	} finally { await client.close(); }
}
