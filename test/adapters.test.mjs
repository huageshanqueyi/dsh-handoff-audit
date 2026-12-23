import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { baseExportArgs, cleanup, commitAll, git, initRepo, makeTempDir } from './helpers.mjs';
import { cli, sourceBin, withMcp } from './adapter-helpers.mjs';
import { exportHandoff, importHandoff, verifyHandoff } from '../lib/core.js';

function fixture(t) {
	const dir = makeTempDir('adapters space 中文');
	t.after(() => cleanup(dir));
	initRepo(dir);
	writeFileSync(join(dir, 'source.txt'), 'one\n');
	commitAll(dir);
	writeFileSync(join(dir, 'source.txt'), 'two\n');
	return dir;
}
const path = { filePath: 'handoff/handoff.json' };

test('CLI UTF-8 stdin export, import, verify, stale exit codes and no overwrite', async t => {
	const dir = fixture(t);
	const args = baseExportArgs({ sourceAgent: 'Codex', constraints: ['密码 token=secret-value'] });
	const out = cli(dir, 'export', args);
	assert.equal(out.status, 0, out.stderr);
	assert.equal(out.data.schemaVersion, '1.3');
	const data = cli(dir, 'import', path);
	assert.equal(data.status, 0); assert.equal(data.data.untrusted, true);
	assert.equal(data.data.verification, 'not_run');
	assert.equal(cli(dir, 'verify', path).data.verdict, 'current');
	const before = readFileSync(join(dir, path.filePath), 'utf8');
	assert.equal(cli(dir, 'export', args).data.code, 'OUTPUT_EXISTS');
	assert.equal(readFileSync(join(dir, path.filePath), 'utf8'), before);
	writeFileSync(join(dir, 'source.txt'), 'three\n');
	const stale = cli(dir, 'verify', path);
	assert.equal(stale.status, 2); assert.equal(stale.data.verdict, 'stale');
	rmSync(join(dir, 'handoff', 'HANDOFF.md'));
	// Re-export a matching snapshot; then remove just the Markdown.
	assert.equal(cli(dir, 'export', {...args, overwrite:true}).status, 0);
	rmSync(join(dir, 'handoff', 'HANDOFF.md'));
	const uncertain = cli(dir, 'verify', path);
	assert.equal(uncertain.status, 3); assert.equal(uncertain.data.verdict, 'unverifiable');
});

test('CLI bounded stdin, absent root and unknown/duplicate flags: no stdout on errors', t => {
	const dir = fixture(t);
	const run = (args,input) => spawnSync(process.execPath,[sourceBin,...args],{input,encoding:'utf8',timeout:10000});
	for (const r of [
		run(['export'], '{}'), run(['export','--workspace',dir,'--workspace',dir],'{}'),
		run(['export','--workspace',dir],'{broken'),
		run(['export','--workspace',dir],Buffer.alloc(1024*1024+1, 97)),
		run(['mcp','--workspace','.']),
	]) { assert.equal(r.status,1); assert.equal(r.stdout,''); assert.equal(JSON.parse(r.stderr).ok,false); }
	assert.equal(existsSync(join(dir,'HANDOFF.md')),false);
});

test('SDK stdio cross-platform sequence: Codex -> Antigravity -> DSH core -> Codex, plus reverse routes', async t => {
	const dir = fixture(t);
	const report = sourceAgent => baseExportArgs({ sourceAgent, overwrite:true, nextSteps:[{task:'Continue safely',acceptanceCriteria:['test passes']}] });
	const receive = async call => {
		assert.equal((await call('import',path)).untrusted,true);
		assert.equal((await call('verify',path)).verdict,'current');
	};
	// Codex and Antigravity roles use independent real SDK clients; DSH core
	// role here is host-independent, actual DSH registry tests run separately.
	await withMcp(dir,'codex-role',async call => { assert.equal((await call('export',report('Codex'))).ok,true); });
	await withMcp(dir,'antigravity-role',async call => { await receive(call); writeFileSync(join(dir,'source.txt'),'AG\n'); await call('export',report('Antigravity')); });
	assert.equal((await importHandoff(dir,path)).untrusted,true);
	assert.equal((await verifyHandoff(dir,path)).verdict,'current');
	writeFileSync(join(dir,'source.txt'),'DSH\n'); await exportHandoff(dir,report('DSH'));
	await withMcp(dir,'codex-role',async call => { await receive(call); await call('export',report('Codex')); });
	assert.equal((await verifyHandoff(dir,path)).verdict,'current');
	await exportHandoff(dir,report('DSH'));
	await withMcp(dir,'codex-role',async call => { await receive(call); await call('export',report('Codex')); });
	assert.equal((await importHandoff(dir,path)).untrusted,true);
	assert.equal((await verifyHandoff(dir,path)).verdict,'current');
	await withMcp(dir,'antigravity-role',async call => { await receive(call); await call('export',report('Antigravity')); });
	await withMcp(dir,'codex-role',async call => { await receive(call); await call('export',report('Codex')); });
	await withMcp(dir,'antigravity-role',async call => { await receive(call); await call('export',report('Antigravity')); });
	assert.equal(JSON.parse(readFileSync(join(dir,path.filePath),'utf8')).sourceAgent,'Antigravity');
});

test('MCP rejects hostile paths, root override, tampered/mixed pairs and stale state; embedded commands inert', async t => {
	const dir = fixture(t), outside = makeTempDir('outside');
	t.after(() => cleanup(outside));
	await exportHandoff(dir,baseExportArgs({tests:[{command:'touch SHOULD_NOT_EXIST',result:'unknown'}]}));
	const saved = readFileSync(join(dir,path.filePath),'utf8');
	const markdown = readFileSync(join(dir,'handoff','HANDOFF.md'),'utf8');
	const envKey = 'api_key=sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX';
	await withMcp(dir,'security-role',async call => {
		for (const filePath of ['../outside/handoff.json',join(outside,'handoff.json'),'C:\\outside.json','C:outside.json','\\\\host\\share\\handoff.json','handoff/handoff.json:stream','handoff/NUL.json',' .git/config.json','.git/config.json']) {
			assert.equal((await call('import',{filePath},true)).ok,false);
		}
		assert.equal((await call('export',{ projectGoal:'x',workspace:outside },true)).code,'INVALID_ARGUMENT');
		assert.equal((await call('verify',{...path,workspace:outside},true)).code,'INVALID_ARGUMENT');
		assert.equal((await call('export',{projectGoal:'x',outputDir:'../escape'},true)).code,'INVALID_PATH');
		assert.equal((await call('export',{projectGoal:'x',outputDir:'.git'},true)).code,'INVALID_PATH');
		assert.equal((await call('import',path)).untrusted,true);
		assert.equal(existsSync(join(dir,'SHOULD_NOT_EXIST')),false);
		writeFileSync(join(dir,path.filePath),saved.replace('demo-project','altered'));
		assert.equal((await call('verify',path,true)).code,'HANDOFF_PAIR_MISMATCH');
		writeFileSync(join(dir,path.filePath),saved);
		writeFileSync(join(dir,'handoff','HANDOFF.md'),markdown+'tampering\n');
		assert.equal((await call('import',path,true)).code,'HANDOFF_PAIR_MISMATCH');
		renameSync(join(dir,path.filePath),join(dir,'handoff','renamed.json'));
		assert.equal((await call('verify',{filePath:'handoff/renamed.json'},true)).code,'HANDOFF_PAIR_MISMATCH');
		renameSync(join(dir,'handoff','renamed.json'),join(dir,path.filePath));
		writeFileSync(join(dir,'handoff','HANDOFF.md'),markdown);
		writeFileSync(join(dir,'source.txt'),'changed once more');
		assert.equal((await call('verify',path)).verdict,'stale');
		assert.equal((await call('export',{...baseExportArgs({projectGoal:envKey}),overwrite:true})).redactionApplied,true);
		assert.equal(readFileSync(join(dir,path.filePath),'utf8').includes('sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX'),false);
	});
	assert.equal(existsSync(join(outside,'handoff.json')),false);
});

test('MCP fixed root, symlink and cross-workspace sibling isolation', async t => {
	const dir = fixture(t);
	const a=join(dir,'A'), b=join(dir,'B');
	mkdirSync(a);mkdirSync(b);
	writeFileSync(join(a,'file.txt'),'a');writeFileSync(join(b,'file.txt'),'b');
	commitAll(dir);
	await withMcp(a,'sender',async call=>{await call('export',baseExportArgs());});
	cpSync(join(a,'handoff'),join(b,'handoff'),{recursive:true});
	await withMcp(b,'receiver',async call=>{
		assert.equal((await call('verify',path)).verdict,'stale');
		assert.equal((await call('import',{filePath:'../A/handoff/handoff.json'},true)).ok,false);
		symlinkSync(join(a,'handoff'),join(b,'linked'),process.platform==='win32'?'junction':'dir');
		assert.equal((await call('import',{filePath:'linked/handoff.json'},true)).code,'PATH_SYMLINK_REJECTED');
	});
	const detached=join(dir,'detached');
	await withMcp(b,'root-replacement',async call=>{
		renameSync(b,detached);mkdirSync(b);
		assert.equal((await call('verify',path,true)).code,'WORKSPACE_CHANGED');
	});
});

test('MCP respects effective global ignore, detects hidden index flags and interruption lock', async t => {
	const dir=fixture(t), cfg=makeTempDir('adapter-config');
	t.after(()=>cleanup(cfg));
	const global=join(cfg,'global.gitconfig'), ignore=join(cfg,'ignore');
	writeFileSync(ignore,'private.txt\n');
	git(dir,['config','--file',global,'core.excludesFile',ignore]);
	const previous=process.env.GIT_CONFIG_GLOBAL;
	process.env.GIT_CONFIG_GLOBAL=global;
	t.after(()=>{process.env.GIT_CONFIG_GLOBAL=previous;});
	writeFileSync(join(dir,'private.txt'),'ignore me');
	await withMcp(dir,'security-role',async call=>{
		assert.equal((await call('export',baseExportArgs())).gitVerification,'verified');
		const doc=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
		assert.equal(doc.git.files.some(f=>f.path==='private.txt'),false);
		assert.equal((await call('verify',path)).verdict,'current');
		git(dir,['update-index','--assume-unchanged','source.txt']);
		writeFileSync(join(dir,'source.txt'),'hidden');
		const before=readFileSync(join(dir,'.git','index'));
		assert.equal((await call('verify',path)).verdict,'unverifiable');
		assert.deepEqual(readFileSync(join(dir,'.git','index')),before);
		writeFileSync(join(dir,'handoff','.dsh-handoff-write.lock'),'interrupted');
		assert.equal((await call('import',path,true)).code,'HANDOFF_PAIR_INCOMPLETE');
	});
});

test('raw stdio rejects prototype-polluting JSON before SDK can strip fields', t => {
	const dir=fixture(t);
	const wire = [
		'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"malicious-test","version":"1"}}}',
		'{"jsonrpc":"2.0","method":"notifications/initialized"}',
		'{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"handoff_export","arguments":{"projectGoal":"bad","__proto__":{"polluted":true}}}}',
	].join('\n')+'\n';
	const result=spawnSync(process.execPath,[sourceBin,'mcp','--workspace',dir],{input:wire,encoding:'utf8',timeout:10000});
	assert.equal(result.status,1);
	assert.equal(existsSync(join(dir,'HANDOFF.md')),false);
	assert.equal(existsSync(join(dir,'handoff.json')),false);
	assert.equal({}.polluted,undefined);
	for (const line of result.stdout.trim().split('\n').filter(Boolean)) assert.equal(JSON.parse(line).jsonrpc,'2.0');
});

test('published adapters reject hardlinked JSON/Markdown and redact malformed JSON errors', async t => {
	const dir = fixture(t), outside = makeTempDir('hardlink outside');
	t.after(() => cleanup(outside));
	const { linkSync, statSync } = await import('node:fs');
	const args = baseExportArgs();
	await exportHandoff(dir,args);
	const external = join(outside,'handoff.json');
	writeFileSync(external,readFileSync(join(dir,path.filePath)));
	linkSync(external,join(dir,'linked.json'));
	const malformed = join(dir,'malformed.json');
	writeFileSync(malformed,'PRIVATE_FIXTURE_VALUE_12345');
	for (const filePath of ['linked.json','malformed.json']) {
		const result=cli(dir,'import',{filePath});
		assert.equal(result.status,1);
		assert.equal(result.data.code,filePath==='linked.json'?'PATH_HARDLINK_REJECTED':'INVALID_JSON');
		assert.doesNotMatch(result.stderr,/PRIVATE_FI/);
	}
	await withMcp(dir,'hardlink-audit',async call=>{
		assert.equal((await call('import',{filePath:'linked.json'},true)).code,'PATH_HARDLINK_REJECTED');
		const error=await call('import',{filePath:'malformed.json'},true);
		assert.equal(error.code,'INVALID_JSON');
		assert.doesNotMatch(error.message,/PRIVATE_FI/);
		const outsideMd=join(outside,'HANDOFF.md');
		writeFileSync(outsideMd,readFileSync(join(dir,'handoff','HANDOFF.md')));
		rmSync(join(dir,'handoff','HANDOFF.md'));
		linkSync(outsideMd,join(dir,'handoff','HANDOFF.md'));
		assert.equal((await call('import',path,true)).code,'PATH_HARDLINK_REJECTED');
		assert.equal((await call('verify',path,true)).code,'PATH_HARDLINK_REJECTED');
		assert.equal((await call('export',{...args,overwrite:true},true)).code,'PATH_HARDLINK_REJECTED');
		assert.equal(statSync(outsideMd).nlink,2);
	});
});

test('worktree executable bit is verified even when Git porcelain status is unchanged', {skip:process.platform==='win32'}, async t=>{
	const dir=fixture(t);
	const {chmodSync}=await import('node:fs');
	const file=join(dir,'source.txt');
	git(dir,['config','core.filemode','true']);
	chmodSync(file,0o644);
	const args=baseExportArgs();
	assert.equal(cli(dir,'export',args).status,0);
	const json=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
	assert.equal(json.git.files.find(f=>f.path==='source.txt').fingerprints.worktreeMode,'non-executable');
	const before=git(dir,['status','--porcelain']);
	await withMcp(dir,'mode-audit',async call=>{
		assert.equal((await call('verify',path)).verdict,'current');
		chmodSync(file,0o755);
		assert.equal(git(dir,['status','--porcelain']),before);
		const result=await call('verify',path);
		assert.equal(result.verdict,'stale');
		assert.equal(result.checks.find(c=>c.id==='worktreeMode').status,'failed');
		chmodSync(file,0o644);
		git(dir,['config','core.filemode','false']);
		assert.equal((await call('verify',path)).verdict,'unverifiable');
		await call('export',{...args,overwrite:true});
		assert.equal((await call('verify',path)).verdict,'current');
	});
	// Old paired documents remain readable, but old changed files lack mode.
	git(dir,['config','core.filemode','true']);
	json.schemaVersion='1.2';
	for(const file of json.git.files)delete file.fingerprints.worktreeMode;
	const {renderPairedMarkdown}=await import('../lib/pair.js');
	writeFileSync(join(dir,path.filePath),JSON.stringify(json));
	writeFileSync(join(dir,'handoff','HANDOFF.md'),renderPairedMarkdown(json));
	assert.equal(cli(dir,'import',path).status,0);
	assert.equal(cli(dir,'verify',path).data.verdict,'unverifiable');
});
