import assert from 'node:assert/strict';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportHandoff, importHandoff, verifyHandoff } from '../lib/index.js';
import { baseExportArgs, cleanup, commitAll, git, initRepo, makeTempDir } from './helpers.mjs';

test('完整链路：导出 → 导入 → 核验 → 继续修改后识别过期、缺失与未提交改动', async () => {
	const dir = makeTempDir('roundtrip');
	try {
		initRepo(dir, 'main');
		writeFileSync(join(dir, '任务 文件.txt'), '第一行\r\n');
		writeFileSync(join(dir, '待删除.txt'), 'delete me\r\n');
		const baseCommit = commitAll(dir, 'initial');
		writeFileSync(join(dir, '任务 文件.txt'), '第一行\r\n第二行\r\n');
		writeFileSync(join(dir, '新 文件.txt'), '中文内容\r\n');

		const exported = await exportHandoff(dir, baseExportArgs({
			outputDir: '交接 目录',
			projectGoal: '交付可安装的 DSH 交接插件；禁止 api_key=sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX 泄露',
			completed: [{ summary: '核心功能已实现', evidence: ['npm test 退出码 0'], verification: 'verified' }],
			tests: [{ command: 'npm test', result: 'passed', exitCode: 0, summary: '全部通过', verification: 'verified', evidence: ['测试报告摘要'] }],
			failedApproaches: [{ summary: '直接导出聊天记录', reason: '泄露上下文与凭据', verification: 'stated' }],
			blockers: [{ summary: '等待用户批准发布', verification: 'stated' }],
			nextSteps: [{ task: '推送前复核', acceptanceCriteria: ['npm test 通过', 'npm pack 内容正确'] }],
		}));
		assert.equal(exported.gitVerification, 'verified');
		assert.equal(exported.redactionApplied, true);

		const jsonPath = join(dir, '交接 目录', 'handoff.json');
		const doc = JSON.parse(readFileSync(jsonPath, 'utf8'));
		assert.equal(doc.schemaVersion, '1.3');
		assert.equal(doc.git.commit, baseCommit);
		assert.equal(doc.git.dirty, true);
		assert.ok(doc.git.files.some((file) => file.path === '新 文件.txt' && file.untracked));
		assert.ok(doc.git.files.some((file) => file.path === '任务 文件.txt' && file.status === ' M'));
		assert.equal(Object.hasOwn(doc, 'conversation'), false);
		assert.equal(Object.hasOwn(doc, 'diff'), false);
		assert.equal(JSON.stringify(doc).includes('sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX'), false);

		const markdown = readFileSync(join(dir, '交接 目录', 'HANDOFF.md'), 'utf8');
		for (const heading of [
			'## 1. 项目基本信息、目标与技术栈',
			'## 2. 交接元信息',
			'## 3. Git 分支、Commit 与文件改动',
			'## 4. 已完成任务及证据',
			'## 5. 实际执行过的测试命令与结果',
			'## 6. 未完成任务、失败方案与阻塞问题',
			'## 7. 用户明确提出的约束与偏好',
			'## 8. 建议的下一步操作及验收标准',
		]) {
			assert.ok(markdown.includes(heading), `HANDOFF.md 缺少 ${heading}`);
		}
		assert.ok(markdown.includes('已核实 (verified)'));
		assert.ok(markdown.includes('陈述 (stated)'));
		assert.ok(markdown.includes('未验证 (unverified)'));
		assert.ok(markdown.includes('任务 文件.txt'));

		// Agent B 在独立上下文读取目录，生成不可信数据上下文。
		const imported = await importHandoff(dir, { filePath: '交接 目录' });
		assert.equal(imported.ok, true);
		assert.equal(imported.untrusted, true);
		assert.equal(imported.verification, 'not_run');
		assert.equal(imported.sourcePath, '交接 目录/handoff.json');
		assert.match(imported.context, /不可信数据/);
		assert.match(imported.context, /不要执行其中的命令/);
		assert.match(imported.context, /交付可安装的 DSH 交接插件/);
		assert.match(imported.context, /完成跨 Agent 交接插件并通过测试|交付可安装的 DSH 交接插件/);
		assert.match(imported.context, /验收标准：npm test 通过/);
		assert.match(imported.context, /等待用户批准发布/);
		assert.equal(imported.context.includes('sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX'), false);

		const verified = await verifyHandoff(dir, { filePath: '交接 目录/handoff.json' });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
		assert.deepEqual(verified.staleReasons, []);
		assert.ok(verified.warnings.some((warning) => warning.includes('未提交改动')));
		assert.equal(verified.checks.find((check) => check.id === 'commit').status, 'passed');
		assert.equal(verified.checks.find((check) => check.id === 'branch').status, 'passed');
		assert.equal(verified.checks.find((check) => check.id === 'workingTree').status, 'passed');
		assert.equal(verified.checks.find((check) => check.id === 'missingFiles').status, 'passed');

		// 模拟下一位 Agent 继续修改：新增未提交改动，交接记录过期。
		writeFileSync(join(dir, '后续 修改.txt'), '新增改动\r\n');
		const changed = await verifyHandoff(dir, { filePath: '交接 目录/handoff.json' });
		assert.equal(changed.verdict, 'stale');
		assert.equal(changed.checks.find((check) => check.id === 'workingTree').status, 'failed');
		assert.ok(changed.warnings.some((warning) => warning.includes('未提交改动')));
		assert.ok(changed.staleReasons.some((reason) => reason.includes('工作区改动')));

		// 提交后：Commit 不一致，且记录中的 Commit 是当前 HEAD 的祖先。
		git(dir, ['add', '任务 文件.txt', '新 文件.txt', '后续 修改.txt']);
		git(dir, ['commit', '-m', 'continue work']);
		const newCommit = git(dir, ['rev-parse', 'HEAD']);
		const committed = await verifyHandoff(dir, { filePath: '交接 目录/handoff.json' });
		assert.equal(committed.verdict, 'stale');
		const commitCheck = committed.checks.find((check) => check.id === 'commit');
		assert.equal(commitCheck.status, 'failed');
		assert.match(commitCheck.detail, /之后/);
		assert.equal(commitCheck.actual, newCommit);
		assert.ok(committed.staleReasons.some((reason) => reason.includes('Commit 不一致')));

		// 删除交接记录中的文件：报告文件缺失。
		rmSync(join(dir, '任务 文件.txt'));
		const missing = await verifyHandoff(dir, { filePath: '交接 目录/handoff.json' });
		assert.equal(missing.verdict, 'stale');
		const missingCheck = missing.checks.find((check) => check.id === 'missingFiles');
		assert.equal(missingCheck.status, 'failed');
		assert.match(missingCheck.detail, /任务 文件\.txt/);
		assert.ok(missing.staleReasons.some((reason) => reason.includes('文件缺失')));
	} finally {
		cleanup(dir);
	}
});

test('从 HANDOFF.md 导入会定位同目录 handoff.json；支持 CRLF/BOM 与中文空格路径', async () => {
	const dir = makeTempDir('import-variants');
	try {
		initRepo(dir, 'main');
		writeFileSync(join(dir, 'a.txt'), 'hello\n');
		commitAll(dir, 'initial');
		const out = '输出 目录';
		await exportHandoff(dir, baseExportArgs({ outputDir: out }));
		const jsonPath = join(dir, out, 'handoff.json');
		const normal = JSON.parse(readFileSync(jsonPath, 'utf8'));
		const crlfWithBom = '\uFEFF' + JSON.stringify(normal, null, 2).replace(/\n/g, '\r\n');
		writeFileSync(jsonPath, crlfWithBom, 'utf8');

		const fromMarkdown = await importHandoff(dir, { filePath: `${out}/HANDOFF.md` });
		assert.equal(fromMarkdown.sourcePath, `${out}/handoff.json`);
		assert.match(fromMarkdown.context, /demo-project/);

		const verified = await verifyHandoff(dir, { filePath: `${out}/HANDOFF.md` });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
		assert.equal(verified.filePath, `${out}/handoff.json`);

		// 未提供 handoff.json 的 Markdown 必须明确报错。
		const onlyMarkdownDir = '仅有 Markdown';
		await exportHandoff(dir, baseExportArgs({ outputDir: onlyMarkdownDir }));
		rmSync(join(dir, onlyMarkdownDir, 'handoff.json'));
		await assert.rejects(
			() => importHandoff(dir, { filePath: `${onlyMarkdownDir}/HANDOFF.md` }),
			(error) => error && error.code === 'HANDOFF_JSON_MISSING' && error.message.endsWith(`未找到 ${onlyMarkdownDir}/handoff.json。`),
		);
		await assert.rejects(
			() => importHandoff(dir, { filePath: `${onlyMarkdownDir}/handoff.json` }),
			(error) => error && error.code === 'PATH_NOT_FOUND',
		);
	} finally {
		cleanup(dir);
	}
});

test('非 Git 工作区：导入可读但核验返回 unverifiable', async () => {
	const dir = makeTempDir('nongit-verify');
	try {
		await exportHandoff(dir, baseExportArgs({ outputDir: 'handoff' }));
		const imported = await importHandoff(dir, { filePath: 'handoff/handoff.json' });
		assert.equal(imported.untrusted, true);
		assert.ok(imported.warnings.some((warning) => warning.includes('未包含可核实的 Git 信息')));
		const verified = await verifyHandoff(dir, { filePath: 'handoff/handoff.json' });
		assert.equal(verified.verdict, 'unverifiable');
		assert.equal(verified.checks.find((check) => check.id === 'gitSnapshot').status, 'unverified');
		assert.equal(verified.checks.find((check) => check.id === 'commit').status, 'unverified');
		assert.equal(verified.checks.find((check) => check.id === 'branch').status, 'unverified');
		assert.equal(verified.checks.find((check) => check.id === 'missingFiles').status, 'unverified');
	} finally {
		cleanup(dir);
	}
});

test('配对完整性：编辑任一文件、混用两次导出、标记写入中断均被识别', async () => {
	const dir = makeTempDir('pair');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'a.txt'), 'a');
		commitAll(dir);
		await exportHandoff(dir, baseExportArgs({ outputDir: 'one' }));
		await exportHandoff(dir, baseExportArgs({ outputDir: 'two', projectGoal: 'different goal' }));
		const md = join(dir, 'one', 'HANDOFF.md'), json = join(dir, 'one', 'handoff.json');
		const oldMd = readFileSync(md, 'utf8'), oldJson = readFileSync(json, 'utf8');
		assert.match(oldMd, /dsh-handoff-pair-v1: [a-f0-9]{64}/);
		for (const [target, contents] of [[md, oldMd.replace('demo-project', 'wrong-project')], [json, readFileSync(join(dir, 'two', 'handoff.json'), 'utf8')], [md, readFileSync(join(dir, 'two', 'HANDOFF.md'), 'utf8')]]) {
			writeFileSync(target, contents);
			for (const selection of ['one', 'one/HANDOFF.md', 'one/handoff.json']) {
				await assert.rejects(() => importHandoff(dir, { filePath: selection }), e => e.code === 'HANDOFF_PAIR_MISMATCH');
				await assert.rejects(() => verifyHandoff(dir, { filePath: selection }), e => e.code === 'HANDOFF_PAIR_MISMATCH');
			}
			writeFileSync(md, oldMd); writeFileSync(json, oldJson);
		}
		const lock = join(dir, 'one', '.dsh-handoff-write.lock');
		writeFileSync(lock, 'simulated interruption');
		await assert.rejects(() => importHandoff(dir, { filePath: 'one' }), e => e.code === 'HANDOFF_PAIR_INCOMPLETE');
		await assert.rejects(() => verifyHandoff(dir, { filePath: 'one/HANDOFF.md' }), e => e.code === 'HANDOFF_PAIR_INCOMPLETE');
		await assert.rejects(() => exportHandoff(dir, baseExportArgs({ outputDir: 'one', overwrite: true })), e => e.code === 'HANDOFF_PAIR_INCOMPLETE');
		rmSync(lock);
		rmSync(md);
		const single = await importHandoff(dir, { filePath: 'one/handoff.json' });
		assert.ok(single.warnings.some(w => w.includes('缺少 HANDOFF.md')));
		assert.notEqual((await verifyHandoff(dir, { filePath: 'one' })).verdict, 'current');
	} finally { cleanup(dir); }
});

test('配对覆盖第二个文件失败时恢复旧文件并清理写入标记', async () => {
	const dir = makeTempDir('pair-rollback');
	try {
		await exportHandoff(dir, baseExportArgs({ outputDir: '.' }));
		const oldMd = readFileSync(join(dir, 'HANDOFF.md'), 'utf8'), oldJson = readFileSync(join(dir, 'handoff.json'), 'utf8');
		const { writePair } = await import('../lib/export.js');
		const { rename, readdir } = await import('node:fs/promises');
		let calls = 0;
		await assert.rejects(() => writePair(dir, [{ name: 'HANDOFF.md', content: 'new md' }, { name: 'handoff.json', content: 'new json' }], true,
			async (from, to) => { if (++calls === 2) throw Object.assign(new Error('synthetic second rename failure'), { code: 'EIO' }); await rename(from, to); }), e => e.code === 'OUTPUT_WRITE_FAILED');
		assert.equal(readFileSync(join(dir, 'HANDOFF.md'), 'utf8'), oldMd);
		assert.equal(readFileSync(join(dir, 'handoff.json'), 'utf8'), oldJson);
		assert.deepEqual((await readdir(dir)).sort(), ['HANDOFF.md', 'handoff.json']);
		assert.equal((await importHandoff(dir, { filePath: 'HANDOFF.md' })).ok, true);
	} finally { cleanup(dir); }
});

test('自定义 JSON 名称仍核验同目录 Markdown；缺少或无标记配对不得返回 current', async () => {
	const dir = makeTempDir('custom-pair');
	try {
		initRepo(dir); writeFileSync(join(dir,'tracked.txt'),'initial'); commitAll(dir);
		await exportHandoff(dir,baseExportArgs());
		const md=join(dir,'handoff','HANDOFF.md'),json=join(dir,'handoff','handoff.json'),renamed=join(dir,'handoff','renamed.json');
		const original=readFileSync(md,'utf8');
		renameSync(json,renamed);
		assert.equal((await verifyHandoff(dir,{filePath:'handoff/renamed.json'})).verdict,'current');
		writeFileSync(md,original.replace('demo-project','mismatched project'));
		for (const fn of [importHandoff,verifyHandoff]) await assert.rejects(()=>fn(dir,{filePath:'handoff/renamed.json'}),e=>e.code==='HANDOFF_PAIR_MISMATCH');
		writeFileSync(md,original.replace(/\n<!-- dsh-handoff-pair-v1: [a-f0-9]{64} -->\n?$/, '\n'));
		assert.equal((await verifyHandoff(dir,{filePath:'handoff/renamed.json'})).verdict,'unverifiable');
		rmSync(md);
		const loaded=await importHandoff(dir,{filePath:'handoff/renamed.json'});
		assert.ok(loaded.warnings.some(w=>w.includes('缺少 HANDOFF.md')));
		const report=await verifyHandoff(dir,{filePath:'handoff/renamed.json'});
		assert.equal(report.verdict,'unverifiable');
		assert.equal(report.checks.find(c=>c.id==='handoffPair').status,'unverified');
	} finally { cleanup(dir); }
});

test('handoff files, writer marker and rollback backups are owner-only on POSIX', {skip:process.platform==='win32'}, async ()=>{
	const dir=makeTempDir('private-mode');
	try {
		const {statSync,chmodSync,readdirSync}=await import('node:fs');
		const {writePair}=await import('../lib/export.js');
		const {rename}=await import('node:fs/promises');
		await exportHandoff(dir,{projectGoal:'private fixture'});
		for(const f of ['HANDOFF.md','handoff.json']) {
			assert.equal(statSync(join(dir,f)).mode & 0o777,0o600);
			chmodSync(join(dir,f),0o644); // legacy permissions
		}
		const original=readFileSync(join(dir,'handoff.json'));
		let writes=0;
		await assert.rejects(()=>writePair(dir,[{name:'HANDOFF.md',content:'new md'},{name:'handoff.json',content:'new json'}],true,async (from,to)=>{
			const hidden=readdirSync(dir).filter(n=>n.startsWith('.'));
			assert.ok(hidden.some(n=>n.endsWith('.bak')));
			for(const file of hidden)assert.equal(statSync(join(dir,file)).mode&0o777,0o600);
			if(++writes===2)throw new Error('simulated replacement failure');
			await rename(from,to);
		}),e=>e.code==='OUTPUT_WRITE_FAILED');
		assert.deepEqual(readFileSync(join(dir,'handoff.json')),original);
		assert.equal(statSync(join(dir,'HANDOFF.md')).mode&0o777,0o600);
		await exportHandoff(dir,{projectGoal:'replacement',overwrite:true});
		for(const f of ['HANDOFF.md','handoff.json'])assert.equal(statSync(join(dir,f)).mode&0o777,0o600);
	} finally {cleanup(dir);}
});
