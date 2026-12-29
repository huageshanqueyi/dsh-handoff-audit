import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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

// Do not close the client input before checking exit: the old implementation
// appeared to work only when spawnSync delivered EOF automatically.
function rawMcp(dir) {
	const child = spawn(process.execPath,[sourceBin,'mcp','--workspace',dir],{stdio:['pipe','pipe','pipe'],windowsHide:true});
	let stdout = '', stderr = '';
	child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
	child.stdout.on('data', chunk => { stdout += chunk; });
	child.stderr.on('data', chunk => { stderr += chunk; });
	child.stdin.on('error', () => {}); // expected if the child rejects the pipe
	const exited = new Promise((resolve,reject) => {
		child.once('error',reject);
		child.once('close',(code,signal)=>resolve({code,signal,stdout,stderr}));
	});
	return { child, exited, stdout:()=>stdout, stderr:()=>stderr };
}

async function boundedExit(proc) {
	let timer;
	try {
		return await Promise.race([proc.exited,new Promise((_,reject)=>{
			timer=setTimeout(()=>reject(new Error('MCP process did not exit with stdin still open')),5000);
		})]);
	} finally { clearTimeout(timer); if(proc.child.exitCode===null)proc.child.kill(); }
}

test('MCP tolerates blank lines and still serves valid JSON-RPC', { timeout: 15000 }, async t => {
	const dir=fixture(t), proc=rawMcp(dir);
	t.after(()=>{if(proc.child.exitCode===null)proc.child.kill();});
	proc.child.stdin.write('\n \t\r\n'+JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'blank-line-test',version:'1'}}})+'\r\n\n');
	const deadline=Date.now()+5000;
	while(!proc.stdout().includes('\n')&&Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,20));
	assert.ok(proc.stdout().includes('\n'),'initialize must receive a response');
	assert.equal(JSON.parse(proc.stdout().split('\n')[0]).id,1);
	proc.child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n\n \t\r\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
	const toolsDeadline=Date.now()+5000;
	while(proc.stdout().trim().split('\n').length<2&&Date.now()<toolsDeadline) await new Promise(resolve=>setTimeout(resolve,20));
	const result=proc.stdout().trim().split('\n').map(JSON.parse).find(msg=>msg.id===2);
	assert.equal(result?.result.tools.length,5);
	assert.equal(proc.stderr(),'');
	proc.child.stdin.end();
	assert.equal((await boundedExit(proc)).code,0);
});

// Exercise actual stdio requests negotiated at multiple MCP revisions. Older
// clients can consume text content without relying on structuredContent.
test('MCP protocol revisions preserve tools, text fallback and security', { timeout: 90000 }, async t => {
	for (const protocolVersion of ['2024-11-05','2025-03-26','2025-06-18','2025-11-25']) {
		const dir=fixture(t), proc=rawMcp(dir);
		t.after(()=>{if(proc.child.exitCode===null)proc.child.kill();});
		let id=0;
		async function request(method,params) {
			const requestId=++id;
			proc.child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:requestId,method,...(params===undefined?{}:{params})})+'\n');
			const deadline=Date.now()+15000;
			for (;;) {
				const response=proc.stdout().split('\n').slice(0,-1).filter(Boolean).map(JSON.parse).find(msg=>msg.id===requestId);
				if (response) {assert.equal(response.error,undefined,JSON.stringify(response.error));return response.result;}
				assert.ok(proc.child.exitCode===null && Date.now()<deadline,`${protocolVersion}: ${method} response missing`);
				await new Promise(resolve=>setTimeout(resolve,20));
			}
		}
		const init=await request('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'version-smoke',version:'1'}});
		assert.equal(init.protocolVersion,protocolVersion);
		proc.child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
		const inventory=await request('tools/list');
		assert.deepEqual(inventory.tools.map(tool=>tool.name).sort(),['handoff_checkpoint','handoff_export','handoff_import','handoff_manifest','handoff_verify']);
		async function call(op,args,error=false) {
			const result=await request('tools/call',{name:'handoff_'+op,arguments:args});
			assert.equal(Boolean(result.isError),error);
			const data=JSON.parse(result.content.find(block=>block.type==='text').text);
			if(result.structuredContent) assert.deepEqual(result.structuredContent,data);
			return data;
		}
		const secret='SyntheticCompatibilityPassword';
		assert.equal((await call('export',baseExportArgs({projectGoal:`https://audit:${secret}@example.invalid/`}))).redactionApplied,true);
		const imported=await call('import',path);
		assert.equal(imported.untrusted,true);assert.equal(JSON.stringify(imported).includes(secret),false);
		assert.equal((await call('verify',path)).verdict,'current');
		writeFileSync(join(dir,'source.txt'),'changed');
		assert.equal((await call('verify',path)).verdict,'stale');
		assert.equal((await call('import',{filePath:'../outside.json'},true)).ok,false);
		assert.equal(proc.stderr(),'');proc.child.stdin.end();
		assert.equal((await boundedExit(proc)).code,0);
	}
});

test('MCP fatal malformed, invalid UTF-8, poison and oversized wire frames exit without client EOF', {timeout: 30000}, async t => {
	const dir=fixture(t);
	for(const frame of [Buffer.from('{bad json}\n'),Buffer.from([0xff,0x0a]),Buffer.from('{"__proto__":{"polluted":true}}\n'),Buffer.alloc(2*1024*1024+1, 65)]) {
		const proc=rawMcp(dir);
		// Intentionally write without calling end(); test real pipe shutdown.
		proc.child.stdin.write(frame);
		const result=await boundedExit(proc);
		assert.equal(result.code,1,JSON.stringify(result));
		assert.equal(result.signal,null);
		assert.equal(result.stdout,'');
		assert.equal(result.stderr,'handoff-audit: MCP protocol error\n');
	}
	assert.equal(existsSync(join(dir,'HANDOFF.md')),false);
});

test('published CLI/MCP mask DSNs in exports and untrusted imported data; missing JSON names actual companion', async t=>{
	const dir=fixture(t);
	const secrets=['SyntheticDbPass123','SyntheticRedisPass456','SyntheticMongoPass789'];
	const dsns=[`postgres://admin:${secrets[0]}@db.example.invalid:5432/prod`,`redis://:${secrets[1]}@cache.example.invalid:6379/0`,`mongodb+srv://app:${secrets[2]}@cluster.example.invalid/mydb`];
	const args=baseExportArgs({projectGoal:dsns[0],completed:[{summary:'DSN evidence',evidence:[dsns[1]]}],tests:[{command:dsns[2],result:'unknown'}]});
	const assertMasked=value=>{for(const secret of secrets)assert.equal(JSON.stringify(value).includes(secret),false);};
	assert.equal(cli(dir,'export',args).data.redactionApplied,true);
	for(const name of ['HANDOFF.md','handoff.json'])assertMasked(readFileSync(join(dir,'handoff',name),'utf8'));
	await withMcp(dir,'dsn-regression',async call=>{
		assert.equal((await call('export',{...args,overwrite:true})).redactionApplied,true);
		assertMasked(await call('import',path));
		assert.equal((await call('verify',path)).verdict,'current');
		const original=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
		original.project.goal.text=dsns[0];
		original.completed[0].evidence=[dsns[1]];
		original.tests[0].command=dsns[2];
		mkdirSync(join(dir,'legacy'));
		writeFileSync(join(dir,'legacy','handoff.json'),JSON.stringify(original));
		const imported=await call('import',{filePath:'legacy/handoff.json'});
		assert.equal(imported.untrusted,true);
		assertMasked(imported);
		assert.match(imported.context,/&#91;REDACTED&#93;/);
		rmSync(join(dir,path.filePath));
		const missing=await call('import',{filePath:'handoff/HANDOFF.md'},true);
		assert.equal(missing.code,'HANDOFF_JSON_MISSING');
		assert.ok(missing.message.endsWith('未找到 handoff/handoff.json。'));
	});
});

test('matching legacy 1.2 pair with previously missed DSN is readable but unverifiable; tampering still rejected', async t=>{
	const dir=fixture(t), {renderPairedMarkdown}=await import('../lib/pair.js');
	await exportHandoff(dir,baseExportArgs());
	const original=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
	original.schemaVersion='1.2';
	for(const file of original.git.files)delete file.fingerprints.worktreeMode;
	const secret='SyntheticLegacyDbPass638';
	original.project.goal.text=`postgres://user:${secret}@db.example.invalid/test`;
	const raw=renderPairedMarkdown(original);
	writeFileSync(join(dir,path.filePath),JSON.stringify(original));
	writeFileSync(join(dir,'handoff','HANDOFF.md'),raw);
	await withMcp(dir,'legacy-dsn-regression',async call=>{
		const imported=await call('import',path);
		assert.equal(imported.untrusted,true);
		assert.equal(JSON.stringify(imported).includes(secret),false);
		assert.equal((await call('verify',path)).verdict,'unverifiable');
		assert.equal(readFileSync(join(dir,'handoff','HANDOFF.md'),'utf8'),raw);
		writeFileSync(join(dir,'handoff','HANDOFF.md'),raw.replace(secret,'DifferentSyntheticPassword'));
		assert.equal((await call('import',path,true)).code,'HANDOFF_PAIR_MISMATCH');
	});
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

test('CLI and real SDK MCP redact quoted userinfo and fail closed on old Schema 1.3 pairs', async t=>{
	const dir=fixture(t), {renderPairedMarkdown}=await import('../lib/pair.js');
	const secrets=["Canary'Password","Redis'Fixture%40","Web'Fixture!$&()*+,;=%27"];
	const uris=[`postgresql://audit:${secrets[0]}@localhost/db`,`redis://:${secrets[1]}@localhost:6379/0`,`https://audit:${secrets[2]}@localhost:443/path`];
	const args=baseExportArgs({projectGoal:uris[0],completed:[{summary:'fixture',evidence:[uris[1]]}],tests:[{command:uris[2],result:'unknown'}]});
	const check=value=>{for(const secret of secrets)assert.equal((typeof value==='string'?value:JSON.stringify(value)).includes(secret),false);};
	const checkFiles=()=>{for(const name of ['handoff.json','HANDOFF.md'])check(readFileSync(join(dir,'handoff',name),'utf8'));};
	const exported=cli(dir,'export',args);assert.equal(exported.status,0);assert.equal(exported.data.redactionApplied,true);check(exported);checkFiles();
	check(cli(dir,'import',path));assert.equal(cli(dir,'verify',path).status,0);
	await withMcp(dir,'quoted-dsn-regression',async call=>{
		assert.equal((await call('export',{...args,overwrite:true})).redactionApplied,true);checkFiles();
		check(await call('import',path));assert.equal((await call('verify',path)).verdict,'current');
		const raw=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
		raw.project.goal.text=uris[0];raw.completed[0].evidence=[uris[1]];raw.tests[0].command=uris[2];raw.security.redactionApplied=false;
		const md=join(dir,'handoff','HANDOFF.md'), original=renderPairedMarkdown(raw);
		writeFileSync(join(dir,path.filePath),JSON.stringify(raw));writeFileSync(md,original);
		check(await call('import',path));check(cli(dir,'import',path));
		assert.equal((await call('verify',path)).verdict,'unverifiable');
		assert.equal(cli(dir,'verify',path).status,3);
		writeFileSync(md,original.replace(secrets[0],"Different'Password"));
		for(const op of ['import','verify']){
			const sdk=await call(op,path,true), terminal=cli(dir,op,path);
			assert.equal(sdk.code,'HANDOFF_PAIR_MISMATCH');assert.equal(terminal.status,1);assert.equal(terminal.data.code,'HANDOFF_PAIR_MISMATCH');check(sdk);check(terminal);
		}
	});
});

test('CLI and real SDK MCP never echo unknown field names or malformed input fragments', async t=>{
	const dir=fixture(t), token='ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', opaque='PrivateUnrecognisedFieldName';
	const check=(value,code)=>{assert.equal(value.code,code);const text=JSON.stringify(value);assert.equal(text.includes(token),false);assert.equal(text.includes(opaque),false);assert.equal(text.includes(token.slice(0,10)),false);assert.equal(text.includes(opaque.slice(0,10)),false);};
	await exportHandoff(dir,baseExportArgs());
	const original=JSON.parse(readFileSync(join(dir,path.filePath),'utf8'));
	await withMcp(dir,'safe-errors-regression',async call=>{
		for(const key of [token,opaque]){
			const args={projectGoal:'ok',[key]:true};
			const e=cli(dir,'export',args);assert.equal(e.status,1);check(e.data,'INVALID_ARGUMENT');check(await call('export',args,true),'INVALID_ARGUMENT');
			for(const op of ['import','verify'])check(await call(op,{...path,[key]:true},true),'INVALID_ARGUMENT');
			writeFileSync(join(dir,path.filePath),JSON.stringify({...original,[key]:true}));
			for(const op of ['import','verify']){
				const e=cli(dir,op,path);assert.equal(e.status,1);check(e.data,'INVALID_HANDOFF');check(await call(op,path,true),'INVALID_HANDOFF');
			}
		}
		writeFileSync(join(dir,path.filePath),token);
		for(const op of ['import','verify']){
			const e=cli(dir,op,path);assert.equal(e.status,1);check(e.data,'INVALID_JSON');check(await call(op,path,true),'INVALID_JSON');
		}
	});
	const e=spawnSync(process.execPath,[sourceBin,'export','--workspace',dir],{input:token,encoding:'utf8',windowsHide:true});
	assert.equal(e.status,1);assert.equal(e.stdout,'');check(JSON.parse(e.stderr),'INVALID_JSON');
});

test('CLI and real SDK MCP redact encoded query keys, original legacy pairs and safe errors', async t=>{
	const dir=fixture(t),{renderPairedMarkdown}=await import('../lib/pair.js');
	const {assertEncodedQueryAdapters}=await import('./encoded-query-regression.mjs');
	await assertEncodedQueryAdapters(dir,renderPairedMarkdown);
});
