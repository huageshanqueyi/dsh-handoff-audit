import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {cpSync,mkdirSync,readFileSync,writeFileSync,rmSync,symlinkSync,linkSync} from 'node:fs';
import {join} from 'node:path';
import {checkpoint,CHECKPOINT_DIR,verifyHandoff,exportHandoff,loadHandoff} from '../lib/core.js';
import {importLoadedHandoff} from '../lib/import.js';
import {verifyLoadedHandoff} from '../lib/verify.js';
import {baseExportArgs,cleanup,commitAll,initRepo,makeTempDir,git} from './helpers.mjs';
import {cli,withMcp,sourceBin} from './adapter-helpers.mjs';
function fixture(t,ignored=true){const dir=makeTempDir('checkpoint');t.after(()=>cleanup(dir));initRepo(dir);writeFileSync(join(dir,'source.txt'),'one');if(ignored)writeFileSync(join(dir,'.gitignore'),`${CHECKPOINT_DIR}/\n`);commitAll(dir);return dir;}
const a='DSH-session-1',b='Codex-session-2';const handoff={projectGoal:'build sample',completed:[{summary:'finished stage',evidence:['test log'],verification:'verified'}],tests:[{command:'npm test',result:'passed',summary:'done',verification:'stated'}],constraints:['password=example-secret']};
const save=(dir,owner=a)=>checkpoint(dir,{action:'save',owner,handoff});
test('checkpoint acquire/save/tick/recover and cooperative cross-Agent takeover, previous pair immutable',async t=>{
 const dir=fixture(t);assert.equal((await checkpoint(dir,{action:'status'})).owner,null);await checkpoint(dir,{action:'acquire',owner:a});
 await assert.rejects(checkpoint(dir,{action:'acquire',owner:b}),{code:'CHECKPOINT_OWNED'});
 const first=await save(dir);assert.equal(first.saved,true);await assert.rejects(exportHandoff(dir,{projectGoal:'bypass',outputDir:`${CHECKPOINT_DIR}/${first.id}`,overwrite:true}),{code:'INVALID_PATH'});const file=join(dir,first.checkpoint.jsonPath);const original=readFileSync(file,'utf8');assert.ok(!original.includes('example-secret'));
 assert.equal((await checkpoint(dir,{action:'recover'})).verification.verdict,'current');
 assert.equal((await checkpoint(dir,{action:'tick',owner:a})).saved,false);
 writeFileSync(join(dir,'source.txt'),'two');assert.equal((await verifyHandoff(dir,{filePath:first.checkpoint.jsonPath})).verdict,'stale');
 const next=await checkpoint(dir,{action:'tick',owner:a});assert.equal(next.saved,true);assert.notEqual(next.id,first.id);
 assert.equal(readFileSync(file,'utf8'),original);const recovered=await checkpoint(dir,{action:'recover'});assert.equal(recovered.kind,'automatic');assert.equal(recovered.imported.untrusted,true);assert.equal(recovered.verification.verdict,'current');assert.match(recovered.imported.context,/摘要截至/);
 assert.equal((await checkpoint(dir,{action:'recover',id:first.id})).verification.verdict,'stale');
 await assert.rejects(checkpoint(dir,{action:'takeover',owner:b,expectedOwner:a,confirm:false}),{code:'INVALID_ARGUMENT'});
 await assert.rejects(checkpoint(dir,{action:'takeover',owner:b,expectedOwner:'someone-else',confirm:true}),{code:'CHECKPOINT_OWNED'});
 await checkpoint(dir,{action:'takeover',owner:b,expectedOwner:a,confirm:true});await assert.rejects(save(dir,a),{code:'CHECKPOINT_OWNED'});
 assert.equal((await save(dir,b)).saved,true);await checkpoint(dir,{action:'release',owner:b});assert.equal((await checkpoint(dir,{action:'status'})).owner,null);
});
test('checkpoint storage must be ignored, never automatically edits git configuration',async t=>{
 const dir=fixture(t,false);await assert.rejects(checkpoint(dir,{action:'acquire',owner:a}),{code:'CHECKPOINT_NOT_IGNORED'});assert.equal((await checkpoint(dir,{action:'status'})).owner,null);
 writeFileSync(join(dir,'.gitignore'),`${CHECKPOINT_DIR}/\n`);await checkpoint(dir,{action:'acquire',owner:a});assert.equal((await save(dir)).saved,true);
});
test('clean tracked content under checkpoint directory is rejected even if ignored',async t=>{
 const dir=fixture(t);mkdirSync(join(dir,CHECKPOINT_DIR),{mode:0o700});writeFileSync(join(dir,CHECKPOINT_DIR,'tracked.txt'),'tracked');git(dir,['add','-f',`${CHECKPOINT_DIR}/tracked.txt`]);git(dir,['commit','-m','tracked checkpoint fixture']);
 await assert.rejects(checkpoint(dir,{action:'acquire',owner:a}),{code:'CHECKPOINT_NOT_IGNORED'});
});
test('parallel acquire serialized; interrupted mutex does not steal ownership; malformed input and tampered history fail closed',async t=>{
 const dir=fixture(t);const results=await Promise.allSettled([checkpoint(dir,{action:'acquire',owner:a}),checkpoint(dir,{action:'acquire',owner:b})]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const current=(await checkpoint(dir,{action:'status'})).owner;const first=await save(dir,current);mkdirSync(join(dir,CHECKPOINT_DIR,'.operation.lock'),{mode:0o700});
 assert.equal((await checkpoint(dir,{action:'status'})).busy,true);await assert.rejects(save(dir,current),{code:'CHECKPOINT_BUSY'});rmSync(join(dir,CHECKPOINT_DIR,'.operation.lock'),{recursive:true});
 await assert.rejects(checkpoint(dir,{action:'recover',id:'../escape'}),{code:'INVALID_ARGUMENT'});
 writeFileSync(join(dir,first.checkpoint.markdownPath),'tampered\n'+readFileSync(join(dir,first.checkpoint.markdownPath),'utf8'));await assert.rejects(checkpoint(dir,{action:'recover'}),{code:'HANDOFF_PAIR_MISMATCH'});
 await assert.rejects(checkpoint(dir,{action:'tick',owner:current}),{code:'HANDOFF_PAIR_MISMATCH'});
});
test('storage symlink, hardlinked lease, and unknown fields refused',async t=>{
 const dir=fixture(t), outside=makeTempDir('checkpoint-outside');t.after(()=>cleanup(outside));
 const path=join(dir,CHECKPOINT_DIR);if(process.platform!=='win32'){symlinkSync(outside,path,'dir');await assert.rejects(checkpoint(dir,{action:'acquire',owner:a}),{code:'CHECKPOINT_UNSAFE'});rmSync(path);}
 await checkpoint(dir,{action:'acquire',owner:a});const outsideLease=join(outside,'lease-copy');linkSync(join(path,'lease.json'),outsideLease);
 await assert.rejects(checkpoint(dir,{action:'status'}),{code:'CHECKPOINT_UNSAFE'});await assert.rejects(checkpoint(dir,{action:'save',owner:a,handoff:{projectGoal:'x',outputDir:'../outside'}}),{code:'INVALID_ARGUMENT'});
});
test('CLI and real SDK MCP checkpoint transfer and explicit non-Git manifest',async t=>{
 const dir=fixture(t);assert.equal(cli(dir,'checkpoint',{action:'acquire',owner:a}).status,0);assert.equal(cli(dir,'checkpoint',{action:'save',owner:a,handoff}).data.saved,true);
 await withMcp(dir,'agent-b',async call=>{const state=await call('checkpoint',{action:'status'});assert.equal(state.owner,a);const recovered=await call('checkpoint',{action:'recover'});assert.equal(recovered.verification.verdict,'current');await call('checkpoint',{action:'takeover',owner:b,expectedOwner:a,confirm:true});assert.equal((await call('checkpoint',{action:'save',owner:b,handoff})).saved,true);const captured=await call('manifest',{action:'capture',selectedFiles:['source.txt']});assert.equal((await call('manifest',{action:'verify',selectedFiles:['source.txt'],expected:captured.manifest})).comparison.verdict,'current');await call('manifest',{action:'capture',selectedFiles:['../outside']},true);});
 assert.equal(cli(dir,'checkpoint',{action:'release',owner:b}).status,0);
});
test('non-Git manual checkpoint remains explicitly unverifiable; no silent automatic approval',async t=>{
 const dir=makeTempDir('checkpoint-nongit');t.after(()=>cleanup(dir));writeFileSync(join(dir,'x.txt'),'x');await checkpoint(dir,{action:'acquire',owner:a});await save(dir);
 assert.equal((await checkpoint(dir,{action:'recover'})).verification.verdict,'unverifiable');assert.equal((await checkpoint(dir,{action:'tick',owner:a})).saved,false);
});

test('independently launched watcher really creates a timed snapshot after disk change', {timeout:45000}, async t=>{
 const dir=fixture(t);await checkpoint(dir,{action:'acquire',owner:a});await save(dir);
 const child=spawn(process.execPath,[sourceBin,'watch','--workspace',dir,'--owner',a,'--interval-seconds','10'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 const lines=createInterface({input:child.stdout});const iterator=lines[Symbol.asyncIterator]();let stderr='';child.stderr.on('data',chunk=>stderr+=chunk);
 const exited=once(child,'exit');t.after(()=>{lines.close();if(child.exitCode===null)child.kill();});
 const first=await iterator.next();assert.equal(first.done,false,stderr);assert.equal(JSON.parse(first.value).saved,false);
 writeFileSync(join(dir,'source.txt'),'watcher change');const second=await iterator.next();assert.equal(second.done,false,stderr);assert.equal(JSON.parse(second.value).saved,true);
 const recovered=await checkpoint(dir,{action:'recover'});assert.equal(recovered.kind,'automatic');assert.equal(recovered.verification.verdict,'current');
 child.kill();await exited;
});

test('cross-device simulation transfers one reviewed complete pair to another Git root, not lease or lock',async t=>{
 const source=fixture(t),dest=makeTempDir('transfer-target');t.after(()=>cleanup(dest));
 // clone local synthetic repo; no network, no account. Uncommitted source bytes are separately copied.
 git(dest,['clone','--no-local',source,'.']);writeFileSync(join(source,'source.txt'),'two');writeFileSync(join(dest,'source.txt'),'two');
 await checkpoint(source,{action:'acquire',owner:a});const first=await save(source);const from=join(source,CHECKPOINT_DIR,first.id), to=join(dest,'received');mkdirSync(to,{mode:0o700});
 for(const filename of ['HANDOFF.md','handoff.json'])cpSync(join(from,filename),join(to,filename));
 assert.equal((await checkpoint(dest,{action:'status'})).owner,null);
 assert.equal((await verifyHandoff(dest,{filePath:'received/handoff.json'})).verdict,'current');
 writeFileSync(join(dest,'source.txt'),'three');assert.equal((await verifyHandoff(dest,{filePath:'received/handoff.json'})).verdict,'stale');
});


test('partial ignore rules and ignore negation cannot permit any checkpoint pair write',async t=>{
 const dir=fixture(t,false);const partial=[`${CHECKPOINT_DIR}/.probe-*`,`${CHECKPOINT_DIR}/.operation.lock/`,`${CHECKPOINT_DIR}/lease.json`].join('\n')+'\n';
 writeFileSync(join(dir,'.gitignore'),partial);
 await assert.rejects(checkpoint(dir,{action:'acquire',owner:a}),{code:'CHECKPOINT_NOT_IGNORED'});
 assert.equal((await checkpoint(dir,{action:'status'})).owner,null);
 writeFileSync(join(dir,'.gitignore'),`${CHECKPOINT_DIR}/\n`);
 await checkpoint(dir,{action:'acquire',owner:a});
 writeFileSync(join(dir,'.gitignore'),partial);
 await assert.rejects(save(dir),{code:'CHECKPOINT_NOT_IGNORED'});
 assert.deepEqual((await checkpoint(dir,{action:'status'})).ids,[]);
 writeFileSync(join(dir,'.gitignore'),`${CHECKPOINT_DIR}/*\n!${CHECKPOINT_DIR}/*/\n`);
 await assert.rejects(save(dir),{code:'CHECKPOINT_NOT_IGNORED'});
 assert.deepEqual((await checkpoint(dir,{action:'status'})).ids,[]);
 writeFileSync(join(dir,'.gitignore'),`${CHECKPOINT_DIR}/\n`);
 assert.equal((await save(dir)).saved,true);
 assert.equal(git(dir,['status','--porcelain','--untracked-files=all']).includes(CHECKPOINT_DIR),false);
});

test('recover rendering and verification bind to the same loaded snapshot despite a replacement',async t=>{
 const dir=fixture(t);await checkpoint(dir,{action:'acquire',owner:a});
 const first=await save(dir);const loaded=await loadHandoff(dir,first.checkpoint.jsonPath);
 writeFileSync(join(dir,'source.txt'),'two');
 const second=await checkpoint(dir,{action:'save',owner:a,handoff:{projectGoal:'new synthetic goal'}});
 // Simulate external file synchronization after the initial validated read.
 for(const filename of ['HANDOFF.md','handoff.json'])cpSync(join(dir,CHECKPOINT_DIR,second.id,filename),join(dir,CHECKPOINT_DIR,first.id,filename));
 const rendered=importLoadedHandoff(loaded);const verified=await verifyLoadedHandoff(loaded);
 assert.match(rendered.context,/build sample/);
 assert.equal(rendered.generatedAt,verified.generatedAt);
 assert.equal(verified.verdict,'stale');
 assert.equal((await verifyHandoff(dir,{filePath:first.checkpoint.jsonPath})).verdict,'current');
});

test('CLI manifest verify and checkpoint recover return consistent verdict exit codes',async t=>{
 const dir=fixture(t);
 const selectedFiles=['source.txt'];const captured=cli(dir,'manifest',{action:'capture',selectedFiles});
 const req={action:'verify',selectedFiles,expected:captured.data.manifest};
 assert.equal(cli(dir,'manifest',req).status,0);
 await checkpoint(dir,{action:'acquire',owner:a});await save(dir);
 assert.equal(cli(dir,'checkpoint',{action:'recover'}).status,0);
 writeFileSync(join(dir,'source.txt'),'two');
 const stale=cli(dir,'manifest',req);assert.equal(stale.status,2);assert.equal(stale.data.comparison.verdict,'stale');
 const recovered=cli(dir,'checkpoint',{action:'recover'});assert.equal(recovered.status,2);assert.equal(recovered.data.verification.verdict,'stale');
 const missingFiles=['not-present.txt'];const missing=cli(dir,'manifest',{action:'capture',selectedFiles:missingFiles});
 const unknown=cli(dir,'manifest',{action:'verify',selectedFiles:missingFiles,expected:missing.data.manifest});
 assert.equal(unknown.status,3);assert.equal(unknown.data.comparison.verdict,'unverifiable');
 const other=makeTempDir('checkpoint-nongit-verdict');t.after(()=>cleanup(other));
 await checkpoint(other,{action:'acquire',owner:a});await save(other);
 const unverifiable=cli(other,'checkpoint',{action:'recover'});
 assert.equal(unverifiable.status,3);assert.equal(unverifiable.data.verification.verdict,'unverifiable');
});
