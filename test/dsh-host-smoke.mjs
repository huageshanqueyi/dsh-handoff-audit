/**
 * Smoke test against an actually installed DeepSeek Harness package.
 *
 * Usage: node test/dsh-host-smoke.mjs <prefix-with-@deepseek-ai/dsh-installed>
 * Example: npm run test:dsh -- .scratch/dsh-rc4
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as plugin from '../lib/index.js';
import { cli, withMcp } from './adapter-helpers.mjs';
import { baseExportArgs, cleanup, commitAll, initRepo, makeTempDir } from './helpers.mjs';

const prefix = process.argv[2];
assert.ok(prefix, 'Usage: node test/dsh-host-smoke.mjs <DSH npm install prefix>');
const fromPrefix = createRequire(join(resolve(prefix), 'package.json'));
const fromDsh = createRequire(fromPrefix.resolve('@deepseek-ai/dsh/package.json'));
const load = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);

const [
	{ Context },
	{ default: SessionData },
	{ default: SessionProjection },
	{ default: SystemPrompt },
	{ default: Tools },
	nativeTools,
	{ default: CommandRuntime },
] = await Promise.all([
	'@deepseek-ai/cordis',
	'@deepseek-ai/dsh-session-data-persisted',
	'@deepseek-ai/dsh-session-projection',
	'@deepseek-ai/dsh-system-prompt',
	'@deepseek-ai/dsh-tools',
	'@deepseek-ai/dsh-tool-registry-native',
	'@deepseek-ai/dsh-commands',
].map(load));

const version = fromPrefix('@deepseek-ai/dsh/package.json').version;
const { evaluatePluginCompatibility } = await load('@deepseek-ai/dsh-app-boot');
assert.equal(typeof evaluatePluginCompatibility, 'function', 'real host compatibility evaluator exists');
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined, `actual DSH ${version} must satisfy declared host range`);
for (const candidate of ['0.3.0-rc.2', '0.3.0-rc.5', '0.3.0-rc.99', '0.3.0', '0.3.1',
	'0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0-rc.99',
	'0.4.0', '0.4.1', '0.4.99', '0.4.1-alpha.1']) {
	assert.equal(evaluatePluginCompatibility(manifest, {}, candidate), undefined, `real DSH evaluator must admit ${candidate}`);
}
for (const candidate of ['0.2.2-rc.5', '0.2.99', '0.3.0-rc.1', '0.4.0-alpha.0', '0.5.0-alpha.1', '0.5.0', '1.0.0']) {
	const issue = evaluatePluginCompatibility(manifest, {}, candidate);
	assert.equal(issue?.exempted, false, `real DSH evaluator must reject ${candidate}`);
	assert.equal(issue.requirements['engines.dsh'], manifest.engines.dsh);
}
console.log(`DSH ${version}: actual host semver evaluator passes tested and hypothetical forward-range acceptance/rejection cases (not runtime certification).`);

const workspace = makeTempDir('host');
const previousCwd = process.cwd();

initRepo(workspace, 'main');
mkdirSync(join(workspace, 'src'));
writeFileSync(join(workspace, 'src', 'index.ts'), 'export const value = 1;\r\n');
commitAll(workspace, 'host smoke initial');
writeFileSync(join(workspace, 'src', 'index.ts'), 'export const value = 2;\r\n');
writeFileSync(join(workspace, '中文 文件.txt'), '未跟踪文件\r\n');
process.chdir(workspace);

let callCounter = 0;
async function callTool(ctx, name, args) {
	const batch = await ctx.tools.execute({
		calls: [{ type: 'tool-call', id: `call-${++callCounter}`, name, arguments: JSON.stringify(args) }],
		signal: AbortSignal.timeout(30_000),
	});
	assert.equal(batch.results.length, 1);
	return batch.results[0].result;
}

function textOf(result) {
	return result.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
}

const ctx = new Context();
try {
	await ctx.plugin(SessionData);
	await ctx.plugin(SessionProjection);
	await ctx.plugin(SystemPrompt);
	await ctx.plugin(Tools);
	await ctx.plugin(nativeTools);
	await ctx.plugin(CommandRuntime);

	// Standalone command test: provide the optional working-directory service
	// so the command resolves the same workspace the tools use.
	ctx.provide('workingDirectory', { ensure: async () => workspace });

	const first = ctx.plugin(plugin);
	await first;

	for (const name of ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify']) {
		assert.ok(ctx.tools.get(name), `${name} is registered on the real DSH tool registry`);
	}
	const descriptors = ctx.commands.list({});
	assert.deepEqual(
		descriptors.map((item) => item.name).sort(),
		['handoff-checkpoint', 'handoff-export', 'handoff-import', 'handoff-manifest', 'handoff-verify'],
		'optional slash commands are registered when the commands service exists',
	);

	// 1. handoff_export through the real tool registry pipeline.
	const exported = await callTool(ctx, 'handoff_export', baseExportArgs({ outputDir: 'handoff' }));
	assert.equal(exported.isError, false, textOf(exported));
	assert.equal(exported.value.ok, true);
	assert.equal(exported.value.gitVerification, 'verified');
	assert.equal(exported.value.jsonPath, 'handoff/handoff.json');
	assert.match(textOf(exported), /已导出 Agent 交接文件/);
	const doc = JSON.parse(readFileSync(join(workspace, 'handoff', 'handoff.json'), 'utf8'));
	assert.equal(doc.schemaVersion, '1.3');
	assert.ok(doc.git.files.some((file) => file.path === 'src/index.ts'));
	assert.ok(doc.git.files.some((file) => file.path === '中文 文件.txt'));
	assert.equal(doc.git.files.some((file) => file.path.startsWith('handoff/')), false);

	// 2. handoff_import through the real tool registry pipeline.
	const imported = await callTool(ctx, 'handoff_import', { filePath: 'handoff' });
	assert.equal(imported.isError, false, textOf(imported));
	assert.equal(imported.value.untrusted, true);
	assert.equal(imported.value.verification, 'not_run');
	assert.match(imported.value.context, /不可信数据/);
	assert.match(textOf(imported), /不可信数据/);

	// 3. handoff_verify through the real tool registry pipeline.
	const verified = await callTool(ctx, 'handoff_verify', { filePath: 'handoff/handoff.json' });
	assert.equal(verified.isError, false, textOf(verified));
	assert.equal(verified.value.verdict, 'current', JSON.stringify(verified.value.staleReasons));
	assert.ok(verified.value.warnings.some((warning) => warning.includes('未提交改动')));
	assert.match(textOf(verified), /交接核验报告/);
	assert.match(textOf(verified), /未修改或还原任何文件/);

	// 4. Error path must be a structured tool error, not silence.
	const failed = await callTool(ctx, 'handoff_export', { projectGoal: 'x', outputDir: '../escape' });
	assert.equal(failed.isError, true);
	assert.match(textOf(failed), /PATH_TRAVERSAL|\.\./);

	// 5. Slash command execution uses the real commands service and handler.
	const events = [];
	const fakeAgent = { session: { append: (type, data) => events.push({ type, data }) } };
	const commandExecution = await ctx.commands.execute(
		fakeAgent,
		`/handoff-export ${JSON.stringify({ projectGoal: '斜杠指令导出', outputDir: 'cmd-out' })}`,
		[],
		AbortSignal.timeout(30_000),
	);
	assert.ok(commandExecution, 'the real commands service resolves /handoff-export');
	assert.equal(commandExecution.result.kind, 'success', commandExecution.result.text);
	assert.ok(readFileSync(join(workspace, 'cmd-out', 'handoff.json'), 'utf8').includes('斜杠指令导出'));
	assert.deepEqual(events.map((event) => event.type), ['command/run', 'command/done']);

	const importCommand = await ctx.commands.execute(
		fakeAgent,
		'/handoff-import handoff/handoff.json',
		[],
		AbortSignal.timeout(30_000),
	);
	assert.equal(importCommand?.result.kind, 'success', importCommand?.result.text);
	assert.match(importCommand.result.text, /不可信数据/);
	const verifyCommand = await ctx.commands.execute(
		fakeAgent,
		'/handoff-verify "handoff/handoff.json"',
		[],
		AbortSignal.timeout(30_000),
	);
	assert.equal(verifyCommand?.result.kind, 'success', verifyCommand?.result.text);
	assert.match(verifyCommand.result.text, /交接核验报告/);

	// Regression in the real native tool registry and real slash-command
	// service. Never trust a host to redact our exceptions after returning.
	const token='ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', opaque='PrivateUnrecognisedFieldName';
	const safe=value=>{const text=JSON.stringify(value);for(const fragment of [token,token.slice(0,10),opaque,opaque.slice(0,10)])assert.equal(text.includes(fragment),false);};
	const securityJson=join(workspace,'handoff','handoff.json');
	const legit=readFileSync(securityJson,'utf8');
	try {
		for(const key of [token,opaque,'__proto__','constructor']){
			const bad=JSON.parse(legit);Object.defineProperty(bad.project.goal,key,{value:'x',enumerable:true});
			writeFileSync(securityJson,JSON.stringify(bad));
			for(const op of ['import','verify']){
				const failure=await callTool(ctx,'handoff_'+op,{filePath:'handoff'});
				assert.equal(failure.isError,true);assert.match(textOf(failure),/INVALID_HANDOFF|project\.goal/);safe(failure);
				const command=await ctx.commands.execute(fakeAgent,'/handoff-'+op+' handoff',[],AbortSignal.timeout(30_000));
				assert.equal(command?.result.kind,'error');assert.match(command.result.text,/INVALID_HANDOFF/);safe(command.result);
			}
		}
		for(const fragment of [token,opaque]){
			writeFileSync(securityJson,fragment);
			for(const op of ['import','verify']){
				const failure=await callTool(ctx,'handoff_'+op,{filePath:'handoff'});
				assert.equal(failure.isError,true);assert.match(textOf(failure),/INVALID_JSON/);safe(failure);
				const command=await ctx.commands.execute(fakeAgent,'/handoff-'+op+' handoff',[],AbortSignal.timeout(30_000));
				assert.equal(command?.result.kind,'error');assert.match(command.result.text,/INVALID_JSON/);safe(command.result);
			}
			const broken=await ctx.commands.execute(fakeAgent,'/handoff-export '+fragment,[],AbortSignal.timeout(30_000));
			assert.equal(broken?.result.kind,'error');assert.match(broken.result.text,/INVALID_JSON/);safe(broken.result);
			const extra=await ctx.commands.execute(fakeAgent,'/handoff-export '+JSON.stringify({projectGoal:'test',[fragment]:true}),[],AbortSignal.timeout(30_000));
			const toolExtra=await callTool(ctx,'handoff_export',{projectGoal:'test',[fragment]:true});
			assert.equal(toolExtra.isError,true);safe(toolExtra);
			assert.equal(extra?.result.kind,'error');assert.match(extra.result.text,/INVALID_ARGUMENT/);safe(extra.result);
		}
	} finally {writeFileSync(securityJson,legit);}
	console.log('Real DSH tools and slash commands: unknown-field and JSON parse errors do not echo synthetic credentials or raw fragments.');

	// Cross-adapter handoff with the real DSH tool pipeline. The SDK roles
	// model Codex/Antigravity's local MCP interface, not their authenticated UI.
	const pair = { filePath: 'handoff/handoff.json' };
	const report = sourceAgent => baseExportArgs({ sourceAgent, overwrite: true });
	const dshReceive = async () => {
		const imported = await callTool(ctx, 'handoff_import', pair);
		assert.equal(imported.isError, false, textOf(imported));
		assert.equal(imported.value.untrusted, true);
		const verified = await callTool(ctx, 'handoff_verify', pair);
		assert.equal(verified.isError, false, textOf(verified));
		assert.equal(verified.value.verdict, 'current', JSON.stringify(verified.value.staleReasons));
	};
	const dshSend = async () => {
		const out = await callTool(ctx, 'handoff_export', report('DSH'));
		assert.equal(out.isError, false, textOf(out));
	};
	const mcpReceive = async call => {
		assert.equal((await call('import', pair)).untrusted, true);
		assert.equal((await call('verify', pair)).verdict, 'current');
	};
	// Codex CLI -> Antigravity MCP -> DSH native -> Codex MCP.
	assert.equal(cli(workspace, 'export', report('Codex')).status, 0);
	await withMcp(workspace, 'antigravity-role', async call => {
		await mcpReceive(call);
		writeFileSync(join(workspace, 'src', 'index.ts'), 'export const value = 3;\n');
		await call('export', report('Antigravity'));
	});
	await dshReceive();
	await dshSend();
	await withMcp(workspace, 'codex-role', async call => {
		await mcpReceive(call);
		writeFileSync(join(workspace, 'src', 'index.ts'), 'export const value = 4;\n');
		await call('export', report('Codex'));
	});
	// DSH -> Codex -> DSH.
	await dshReceive();
	await dshSend();
	assert.equal(cli(workspace, 'import', pair).data.untrusted, true);
	assert.equal(cli(workspace, 'verify', pair).data.verdict, 'current');
	assert.equal(cli(workspace, 'export', report('Codex')).status, 0);
	await dshReceive();

 // Real DSH registry for new tools (no model/account). The storage is ignored explicitly.
 writeFileSync(join(workspace,'.gitignore'),'.dsh-handoff-checkpoints/\n');
 for(const args of [{action:'status'},{action:'acquire',owner:'native-dsh-1'},{action:'save',owner:'native-dsh-1',handoff:{projectGoal:'native checkpoint test'}}]){
  const result=await callTool(ctx,'handoff_checkpoint',args);assert.equal(result.isError,false,textOf(result));assert.equal(result.value.ok,true);
 }
 const cp=await callTool(ctx,'handoff_checkpoint',{action:'recover'});assert.equal(cp.isError,false,textOf(cp));assert.equal(cp.value.verification.verdict,'current');
 const captured=await callTool(ctx,'handoff_manifest',{action:'capture',selectedFiles:['src/index.ts']});assert.equal(captured.isError,false,textOf(captured));
 const compared=await callTool(ctx,'handoff_manifest',{action:'verify',selectedFiles:['src/index.ts'],expected:captured.value.manifest});assert.equal(compared.isError,false,textOf(compared));assert.equal(compared.value.comparison.verdict,'current');
 assert.equal((await callTool(ctx,'handoff_checkpoint',{action:'release',owner:'native-dsh-1'})).isError,false);

	// 6. Unload and reload: tools and commands disappear and return cleanly.
	await first.dispose();
	for (const name of ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify']) {
		assert.equal(ctx.tools.get(name), undefined, `${name} is removed on plugin unload`);
	}
	assert.equal(ctx.commands.find(fakeAgent, 'handoff-export'), undefined, 'slash command is removed on plugin unload');

	const again = ctx.plugin(plugin);
	await again;
	for (const name of ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify']) {
		assert.ok(ctx.tools.get(name), `${name} is registered again after reload`);
	}
	assert.ok(ctx.commands.find(fakeAgent, 'handoff-export'));
	const exportedAgain = await callTool(ctx, 'handoff_export', baseExportArgs({ outputDir: 'handoff-again' }));
	assert.equal(exportedAgain.isError, false, textOf(exportedAgain));
	await again.dispose();
	assert.equal(ctx.tools.get('handoff_export'), undefined);
} finally {
	process.chdir(previousCwd);
	await ctx.fiber.dispose();
	cleanup(workspace);
}

console.log(`DSH ${version}: real Host tools, slash commands, cross-adapter CLI/SDK MCP roundtrips, unload and reload passed.`);
