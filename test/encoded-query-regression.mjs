// Exercise the very same CLI/real SDK MCP regression against source-built
// code and a separately installed npm tarball. No real credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseExportArgs } from './helpers.mjs';
import { cli, sourceBin, withMcp } from './adapter-helpers.mjs';

export async function assertEncodedQueryAdapters(workspace, renderPairedMarkdown, bin=sourceBin) {
	const secret='SyntheticQueryCredential';
	const encoded='Synthetic%51ueryCredential%26%23';
	const uris=[
		'https://example.invalid/?%74oken='+secret+'&client%2dsecret='+secret+'&mode=read&client_id=public',
		'https://example.invalid/?api%5Fkey='+encoded+'&client_secret='+encoded+'&x-amz-security-token='+secret+'&view=full',
		'https://example.invalid/?redirect=https://nested.invalid/?%54OKEN='+secret+'&%43%6C%69%65%6E%74%2D%53%65%63%72%65%74='+secret+'&auth%5ftoken='+encoded+'&not-cookie=label&x=1',
	];
	const expected=[
		'https://example.invalid/?%74oken=[REDACTED]&client%2dsecret=[REDACTED]&mode=read&client_id=public',
		'https://example.invalid/?api%5Fkey=[REDACTED]&client_secret=[REDACTED]&x-amz-security-token=[REDACTED]&view=full',
		'https://example.invalid/?redirect=https://nested.invalid/?%54OKEN=[REDACTED]&%43%6C%69%65%6E%74%2D%53%65%63%72%65%74=[REDACTED]&auth%5ftoken=[REDACTED]&not-cookie=label&x=1',
	];
	const args=baseExportArgs({projectGoal:uris[0],completed:[{summary:'fixture',evidence:[uris[1]]}],tests:[{command:uris[2],result:'unknown'}],overwrite:true});
	const path={filePath:'handoff/handoff.json'}, json=join(workspace,path.filePath), md=join(workspace,'handoff','HANDOFF.md');
	const safe=value=>{const text=typeof value==='string'?value:JSON.stringify(value);for(const fragment of [secret,encoded,'Synthetic%51','DifferentQueryFixture'])assert.equal(text.includes(fragment),false);};
	const checkFiles=()=>{
		const raw=JSON.parse(readFileSync(json,'utf8'));
		assert.equal(raw.schemaVersion,'1.3');
		assert.deepEqual([raw.project.goal.text,raw.completed[0].evidence[0],raw.tests[0].command],expected);
		safe(raw);safe(readFileSync(md,'utf8'));
	};
	const exported=cli(workspace,'export',args,bin);
	assert.equal(exported.status,0);assert.equal(exported.data.redactionApplied,true);safe(exported);checkFiles();
	const imported=cli(workspace,'import',path,bin);assert.equal(imported.status,0);assert.equal(imported.data.untrusted,true);safe(imported);
	const verified=cli(workspace,'verify',path,bin);assert.equal(verified.status,0);assert.equal(verified.data.verdict,'current');safe(verified);
	await withMcp(workspace,'encoded-query-regression',async call=>{
		const out=await call('export',args);assert.equal(out.redactionApplied,true);safe(out);checkFiles();
		const incoming=await call('import',path);assert.equal(incoming.untrusted,true);safe(incoming);
		const current=await call('verify',path);assert.equal(current.verdict,'current');safe(current);
		const raw=JSON.parse(readFileSync(json,'utf8')), cleanJson=JSON.stringify(raw), cleanMd=readFileSync(md,'utf8');
		raw.project.goal.text=uris[0];raw.completed[0].evidence=[uris[1]];raw.tests[0].command=uris[2];raw.security.redactionApplied=false;
		const originalJson=JSON.stringify(raw),originalMd=renderPairedMarkdown(raw);
		writeFileSync(json,originalJson);writeFileSync(md,originalMd);
		const legacy=await call('import',path);assert.equal(legacy.untrusted,true);assert.ok(legacy.warnings.some(x=>x.includes('重新导出')));safe(legacy);
		const terminalImport=cli(workspace,'import',path,bin);assert.equal(terminalImport.status,0);safe(terminalImport);
		const legacyVerify=await call('verify',path);assert.equal(legacyVerify.verdict,'unverifiable');safe(legacyVerify);
		const terminalVerify=cli(workspace,'verify',path,bin);assert.equal(terminalVerify.status,3);safe(terminalVerify);
		assert.equal(readFileSync(json,'utf8'),originalJson);assert.equal(readFileSync(md,'utf8'),originalMd);
		const reject=async code=>{
			for(const op of ['import','verify']){
				const response=await call(op,path,true),terminal=cli(workspace,op,path,bin);
				assert.equal(response.code,code);assert.equal(terminal.status,1);assert.equal(terminal.data.code,code);
				safe(response);safe(terminal);
			}
		};
		writeFileSync(md,cleanMd);await reject('HANDOFF_PAIR_MISMATCH');
		writeFileSync(md,originalMd.replace(secret,'DifferentQueryFixture'));await reject('HANDOFF_PAIR_MISMATCH');
		writeFileSync(md,originalMd);writeFileSync(json,originalJson.replace(secret,'DifferentQueryFixture'));await reject('HANDOFF_PAIR_MISMATCH');
		writeFileSync(json,'{"projectGoal":"'+uris[0]+'"');await reject('INVALID_JSON');
		const bad={...args,[uris[0]]:true};
		const badExport=cli(workspace,'export',bad,bin);assert.equal(badExport.status,1);assert.equal(badExport.data.code,'INVALID_ARGUMENT');safe(badExport);
		const badSdk=await call('export',bad,true);assert.equal(badSdk.code,'INVALID_ARGUMENT');safe(badSdk);
		writeFileSync(json,cleanJson);writeFileSync(md,cleanMd);
		assert.equal((await call('verify',path)).verdict,'current');
	},bin);
	const malformed=spawnSync(process.execPath,[bin,'export','--workspace',workspace],{input:'{"projectGoal":"'+uris[0]+'"',encoding:'utf8',windowsHide:true});
	assert.equal(malformed.status,1);assert.equal(malformed.stdout,'');assert.equal(JSON.parse(malformed.stderr).code,'INVALID_JSON');safe(malformed.stderr);
}
