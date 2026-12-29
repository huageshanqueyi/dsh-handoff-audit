/** Actual Codex App Server host integration, no model turn or account needed.
 * Run: node test/codex-host-smoke.mjs /absolute/codex /absolute/installed/lib/cli.js
 * The RPC method is part of Codex's own MCP conformance harness.
 * https://github.com/openai/codex/blob/main/scripts/mcp_conformance/run_codex_compliance.py
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const [codexArg, entryArg, mode] = process.argv.slice(2);
assert.ok(mode === undefined || mode === '--discovery-only', 'Unknown host test mode');
const discoveryOnly = mode === '--discovery-only';
assert.ok(codexArg && entryArg, 'Supply the actual Codex executable and installed handoff-audit CLI entry.');
const codex = resolve(codexArg), entry = resolve(entryArg);
assert.ok(existsSync(codex) && existsSync(entry));
const root = realpathSync(mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'handoff-codex-host-')));
const workspace = join(root, 'project 中文'), home = join(root, 'home'), codexHome = join(home, '.codex');
const ignore = join(home, '.config'), globalConfig = join(home, '.gitconfig');
mkdirSync(workspace); mkdirSync(codexHome, {recursive:true}); mkdirSync(ignore);
writeFileSync(globalConfig, '');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
	['PATH','LANG','LC_ALL','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','COMSPEC'].includes(key)));
Object.assign(env, {
	HOME:home, USERPROFILE:home, CODEX_HOME:codexHome, XDG_CONFIG_HOME:ignore,
	GIT_CONFIG_GLOBAL:globalConfig, GIT_CONFIG_NOSYSTEM:'1', GIT_TERMINAL_PROMPT:'0',
});
const run = (exe,args) => execFileSync(exe,args,{cwd:workspace,env,encoding:'utf8',timeout:60_000,windowsHide:true});
let child, stderr = '', failure;
try {
	run('git',['init','-b','main']);
	writeFileSync(join(workspace,'源文件.txt'),'first\n');
	run('git',['add','.']);
	run('git',['-c','user.name=Handoff Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','-m','fixture']);
	writeFileSync(join(workspace,'源文件.txt'),'second\n');
	const server='handoff_audit_test', q=JSON.stringify;
	// Use trusted explicit config; no ambient model/API credentials, no external MCP.
	writeFileSync(join(codexHome,'config.toml'),[
		'[mcp_servers.'+server+']',
		'command = '+q(process.execPath),
		'args = '+q([entry,'mcp','--workspace',workspace]),
		'startup_timeout_sec = 30',
		'tool_timeout_sec = 90',
		'[mcp_servers.'+server+'.env]',
		'GIT_CONFIG_GLOBAL = '+q(globalConfig),
		'GIT_CONFIG_NOSYSTEM = "1"',
		'XDG_CONFIG_HOME = '+q(ignore),
		'',
	].join('\n'));
	console.log(run(codex,['--version']).trim(), 'platform',process.platform,process.arch);
	assert.match(run(codex,['mcp','list']), /handoff_audit_test/);
	console.log('Actual Codex config discovery: PASS');
	child=spawn(codex,['app-server'],{cwd:workspace,env,stdio:['pipe','pipe','pipe'],windowsHide:true});
	child.stderr.on('data', chunk=>{stderr=(stderr+chunk.toString()).slice(-12000);});
	const pending=new Map(), lines=createInterface({input:child.stdout});
	let id=0;
	child.once('error', e=>{for(const p of pending.values())p.reject(e);});
	child.once('exit', code=>{for(const p of pending.values())p.reject(Error('App Server exited '+code));});
	const send = msg=>child.stdin.write(JSON.stringify(msg)+'\n');
	lines.on('line',line=>{
		let msg;
		try {msg=JSON.parse(line);} catch {return;}
		if (msg.method && msg.id !== undefined) {
			// No approval bypass, credential refresh, or model sampling.
			send({id:msg.id,error:{code:-32601,message:'Unsolicited server request is not permitted in this isolated smoke test'}});
			return;
		}
		if (pending.has(msg.id)) {
			const p=pending.get(msg.id);pending.delete(msg.id);clearTimeout(p.timer);
			msg.error?p.reject(Error(p.method+': '+JSON.stringify(msg.error))):p.resolve(msg.result);
		}
	});
	const request=(method,params)=>new Promise((resolve,reject)=>{
		const requestId=++id;
		const timer=setTimeout(()=>{pending.delete(requestId);reject(Error('Timeout: '+method));},100_000);
		timer.unref();
		pending.set(requestId,{resolve,reject,method,timer});send({id:requestId,method,params});
	});
	const init=await request('initialize',{clientInfo:{name:'handoff-host-smoke',version:'1.0.0'},capabilities:{experimentalApi:true}});
	assert.ok(init.userAgent);
	send({method:'initialized'});
	const inventory=await request('mcpServerStatus/list',{serverName:server});
	const found=inventory.data.find(s=>s.name===server);
	assert.ok(found, 'Expected real MCP server inventory');
	assert.deepEqual(Object.keys(found.tools).sort(),['handoff_checkpoint','handoff_export','handoff_import','handoff_manifest','handoff_verify']);
	console.log('Actual Codex MCP discovery: PASS');
	if (discoveryOnly) {
		console.log('Actual Codex configuration and MCP inventory only: PASS. No direct tool calls or model turn were attempted.');
	} else {
		const created=await request('thread/start',{cwd:workspace,ephemeral:true});
		const threadId=created.thread.id;
		assert.equal(typeof threadId,'string');
		console.log('Actual ephemeral Codex thread: PASS');
		async function call(name,args,error=false) {
			const r=await request('mcpServer/tool/call',{threadId,server,tool:'handoff_'+name,arguments:args});
			assert.equal(Boolean(r.isError),error,JSON.stringify(r));
			const text=r.content.find(c=>c.type==='text')?.text;
			const data=r.structuredContent??JSON.parse(text);
			assert.equal(typeof data,'object');
			return data;
		}
		const pair={filePath:'handoff/handoff.json'};
		const output=await call('export',{sourceAgent:'Codex',projectGoal:'Actual Codex direct tool call test',outputDir:'handoff'});
		assert.equal(output.schemaVersion,'1.3');
		assert.equal(output.gitVerification,'verified');
		assert.equal(JSON.parse(readFileSync(join(workspace,pair.filePath),'utf8')).sourceAgent,'Codex');
		assert.equal((await call('import',pair)).untrusted,true);
		assert.equal((await call('verify',pair)).verdict,'current');
		writeFileSync(join(workspace,'源文件.txt'),'third\n');
		assert.equal((await call('verify',pair)).verdict,'stale');
		assert.equal((await call('import',{filePath:'../outside.json'},true)).ok,false);

        writeFileSync(join(workspace,'.gitignore'),'.dsh-handoff-checkpoints/\n');
        assert.equal((await call('checkpoint',{action:'acquire',owner:'codex-native'})).ok,true);
        assert.equal((await call('checkpoint',{action:'save',owner:'codex-native',handoff:{projectGoal:'Native checkpoint'}})).saved,true);
        assert.equal((await call('checkpoint',{action:'recover'})).verification.verdict,'current');
        const manifest=await call('manifest',{action:'capture',selectedFiles:['源文件.txt']});
        assert.equal((await call('manifest',{action:'verify',selectedFiles:['源文件.txt'],expected:manifest.manifest})).comparison.verdict,'current');
        await call('checkpoint',{action:'release',owner:'codex-native'});
		const jsonPath=join(workspace,pair.filePath), old=readFileSync(jsonPath,'utf8');
		const tampered=JSON.parse(old);tampered.project.goal.text='changed';
		writeFileSync(jsonPath,JSON.stringify(tampered));
		assert.equal((await call('verify',pair,true)).ok,false);
		console.log('Actual Codex thread export/import/current/stale/traversal/tampered pair: PASS. No model turn or account used.');
	}
} catch(e) {
	failure=e;
	console.error('Codex host smoke failed:',e.message);
	if(stderr) console.error(stderr);
} finally {
	if(child && child.exitCode===null){child.stdin.end(); child.kill(); await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,3000))]);}
	rmSync(root,{recursive:true,force:true});
}
if(failure) process.exitCode=1;
