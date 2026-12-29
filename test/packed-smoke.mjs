/** Install the real npm tarball into an independent prefix, then exercise its
 * CLI and stdio server. No registry publish, no real project modifications. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertEncodedQueryAdapters } from './encoded-query-regression.mjs';
import { baseExportArgs, cleanup, commitAll, initRepo, makeTempDir, projectRoot } from './helpers.mjs';
import { cli, withMcp } from './adapter-helpers.mjs';

const arg = process.argv[2];
assert.ok(arg, 'Usage: npm run test:packed -- <tarball>');
assert.ok(process.env.npm_execpath, 'Run via npm run test:packed');
const install = makeTempDir('packed install'), workspace = join(install,'project 中文');
try {
	const prefix = join(install,'prefix');
	const installed = spawnSync(process.execPath,[process.env.npm_execpath,'install','--prefix',prefix,'--ignore-scripts','--no-audit','--no-fund',resolve(arg)],{
		encoding:'utf8',timeout:180000,windowsHide:true,
	});
	if (installed.error) throw installed.error;
	assert.equal(installed.status,0,installed.stderr);
	const packageDir=join(prefix,'node_modules','dsh-handoff-audit');
	const pkg=JSON.parse(readFileSync(join(packageDir,'package.json'),'utf8'));
	const expectedVersion=JSON.parse(readFileSync(join(projectRoot,'package.json'),'utf8')).version;
	assert.equal(pkg.version,expectedVersion);
	assert.equal(pkg.bin['handoff-audit'],'lib/cli.js');
	const bin=join(packageDir,pkg.bin['handoff-audit']);
	const shim=join(prefix,'node_modules','.bin',process.platform==='win32'?'handoff-audit.cmd':'handoff-audit');
	assert.ok(existsSync(shim));
	if (process.platform!=='win32') {
		const version=spawnSync(shim,['--version'],{encoding:'utf8'});
		assert.equal(version.status,0,version.stderr);
		assert.equal(version.stdout.trim(),expectedVersion);
	}
	mkdirSync(workspace);initRepo(workspace);
	writeFileSync(join(workspace,'source.txt'),'1');commitAll(workspace);
	writeFileSync(join(workspace,'source.txt'),'2');
	const pair={filePath:'handoff/handoff.json'};
	assert.equal(cli(workspace,'export',baseExportArgs({sourceAgent:'Codex'}),bin).status,0);
	await withMcp(workspace,'antigravity-role',async call=>{
		assert.equal((await call('import',pair)).untrusted,true);
		assert.equal((await call('verify',pair)).verdict,'current');
		writeFileSync(join(workspace,'source.txt'),'3');
		assert.equal((await call('verify',pair)).verdict,'stale');
		assert.equal((await call('export',baseExportArgs({sourceAgent:'Antigravity',overwrite:true}))).ok,true);
	},bin);
	assert.equal(cli(workspace,'import',pair,bin).data.untrusted,true);
	assert.equal(cli(workspace,'verify',pair,bin).data.verdict,'current');
	assert.equal(JSON.parse(readFileSync(join(workspace,pair.filePath),'utf8')).sourceAgent,'Antigravity');
	// Test both shipped adapters, not merely the sources. No real credentials.
	const secret="Canary'Password", token='ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
	const safe=value=>{const text=JSON.stringify(value);assert.equal(text.includes(secret),false);assert.equal(text.includes(token),false);assert.equal(text.includes(token.slice(0,10)),false);};
	const uri='postgresql://audit:'+secret+'@localhost/db';
	const args=baseExportArgs({projectGoal:uri,overwrite:true});
	const packedExport=cli(workspace,'export',args,bin);
	assert.equal(packedExport.status,0);assert.equal(packedExport.data.redactionApplied,true);safe(packedExport);
	for(const name of ['handoff.json','HANDOFF.md'])safe(readFileSync(join(workspace,'handoff',name),'utf8'));
	safe(cli(workspace,'import',pair,bin));assert.equal(cli(workspace,'verify',pair,bin).status,0);
	await withMcp(workspace,'packed-final-security',async call=>{
		assert.equal((await call('export',args)).redactionApplied,true);
		safe(await call('import',pair));assert.equal((await call('verify',pair)).verdict,'current');
		const bad={...args,[token]:true};
		const failed=cli(workspace,'export',bad,bin);assert.equal(failed.status,1);assert.equal(failed.data.code,'INVALID_ARGUMENT');safe(failed);
		const rejected=await call('export',bad,true);assert.equal(rejected.code,'INVALID_ARGUMENT');safe(rejected);
		const json=join(workspace,pair.filePath), original=readFileSync(json,'utf8');
		const tampered={...JSON.parse(original),[token]:true};
		writeFileSync(json,JSON.stringify(tampered));
		for(const op of ['import','verify']){
			const failed=cli(workspace,op,pair,bin);assert.equal(failed.status,1);assert.equal(failed.data.code,'INVALID_HANDOFF');safe(failed);
			const rejected=await call(op,pair,true);assert.equal(rejected.code,'INVALID_HANDOFF');safe(rejected);
		}
		writeFileSync(json,token);
		for(const op of ['import','verify']){
			const failed=cli(workspace,op,pair,bin);assert.equal(failed.status,1);assert.equal(failed.data.code,'INVALID_JSON');safe(failed);
			const rejected=await call(op,pair,true);assert.equal(rejected.code,'INVALID_JSON');safe(rejected);
		}
		writeFileSync(json,original);
		assert.equal((await call('verify',pair)).verdict,'current');
	},bin);
	const malformed=spawnSync(process.execPath,[bin,'export','--workspace',workspace],{input:token,encoding:'utf8',windowsHide:true});
	assert.equal(malformed.status,1);assert.equal(malformed.stdout,'');assert.equal(JSON.parse(malformed.stderr).code,'INVALID_JSON');safe(malformed.stderr);
	const {renderPairedMarkdown}=await import(pathToFileURL(join(packageDir,'lib','pair.js')).href);
	await assertEncodedQueryAdapters(workspace,renderPairedMarkdown,bin);

 writeFileSync(join(workspace,'.gitignore'),'.dsh-handoff-checkpoints/\n');
 assert.equal(cli(workspace,'checkpoint',{action:'acquire',owner:'packed-agent'},bin).status,0);
 assert.equal(cli(workspace,'checkpoint',{action:'save',owner:'packed-agent',handoff:{projectGoal:'Packed checkpoint'}},bin).data.saved,true);
 await withMcp(workspace,'packed-receiver',async call=>{assert.equal((await call('checkpoint',{action:'recover'})).verification.verdict,'current');const m=await call('manifest',{action:'capture',selectedFiles:['source.txt']});assert.equal((await call('manifest',{action:'verify',selectedFiles:['source.txt'],expected:m.manifest})).comparison.verdict,'current');await call('checkpoint',{action:'release',owner:'packed-agent'});},bin);
	assert.ok(existsSync(join(packageDir,'skills','handoff-audit','SKILL.md')));
	console.log('Installed npm tarball: CLI bin, UTF-8 project, real SDK MCP import/verify/stale/re-export, CLI return handoff and credential/error regressions passed.');
} finally {cleanup(install);}
