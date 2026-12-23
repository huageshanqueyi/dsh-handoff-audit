import assert from 'node:assert/strict';
import { existsSync, unlinkSync, utimesSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportHandoff, importHandoff, verifyHandoff } from '../lib/index.js';
import { baseExportArgs, cleanup, commitAll, git, gitEnv, initRepo, makeTempDir } from './helpers.mjs';

test('Git 临时仓库：采集分支、Commit、暂存/未暂存/未跟踪/重命名改动且排除交接产物', async () => {
	const dir = makeTempDir('git-dirty');
	try {
		initRepo(dir, 'main');
		mkdirSync(join(dir, 'src'));
		writeFileSync(join(dir, 'src', '修改 文件.ts'), 'const a = 1;\r\n');
		writeFileSync(join(dir, 'old name.txt'), 'old\r\n');
		writeFileSync(join(dir, 'delete me.txt'), 'bye\r\n');
		const commit = commitAll(dir, 'initial');

		writeFileSync(join(dir, 'src', '修改 文件.ts'), 'const a = 2;\r\n');
		writeFileSync(join(dir, 'staged 文件.txt'), 'staged\r\n');
		git(dir, ['add', 'staged 文件.txt']);
		writeFileSync(join(dir, 'untracked 文件.txt'), 'untracked\r\n');
		git(dir, ['mv', 'old name.txt', 'new name.txt']);
		rmSync(join(dir, 'delete me.txt'));

		const result = await exportHandoff(dir, baseExportArgs({ projectName: undefined, outputDir: 'handoff artifacts' }));
		assert.equal(result.gitVerification, 'verified');
		assert.equal(result.projectName, dir.split(/[\\/]/).pop());

		const doc = JSON.parse(readFileSync(join(dir, 'handoff artifacts', 'handoff.json'), 'utf8'));
		assert.equal(doc.git.verification, 'verified');
		assert.equal(doc.git.isRepository, true);
		assert.equal(doc.git.branch, 'main');
		assert.equal(doc.git.commit, commit);
		assert.equal(doc.git.shortCommit, commit.slice(0, 7));
		assert.equal(doc.git.detached, false);
		assert.equal(doc.git.dirty, true);
		assert.equal(doc.git.reason, null);

		const byPath = new Map(doc.git.files.map((file) => [file.path, file]));
		assert.ok(byPath.has('src/修改 文件.ts'));
		assert.deepEqual((({ fingerprints, ...status }) => status)(byPath.get('src/修改 文件.ts')), {
			path: 'src/修改 文件.ts', status: ' M', staged: false, unstaged: true, untracked: false, conflicted: false,
		});
		assert.deepEqual((({ fingerprints, ...status }) => status)(byPath.get('staged 文件.txt')), {
			path: 'staged 文件.txt', status: 'A ', staged: true, unstaged: false, untracked: false, conflicted: false,
		});
		assert.deepEqual((({ fingerprints, ...status }) => status)(byPath.get('untracked 文件.txt')), {
			path: 'untracked 文件.txt', status: '??', staged: false, unstaged: false, untracked: true, conflicted: false,
		});
		for (const file of doc.git.files) {
			assert.match(file.fingerprints.index, /^[a-f0-9]{64}$/);
			assert.match(file.fingerprints.worktree, /^[a-f0-9]{64}$/);
		}
		assert.ok(byPath.has('new name.txt'));
		assert.equal(byPath.get('new name.txt').originalPath, 'old name.txt');
		assert.ok(byPath.has('delete me.txt'));
		assert.equal(byPath.get('delete me.txt').status, ' D');
		assert.equal(byPath.has('handoff artifacts/HANDOFF.md'), false);
		assert.equal(byPath.has('handoff artifacts/handoff.json'), false);

		const verified = await verifyHandoff(dir, { filePath: 'handoff artifacts/handoff.json' });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
		assert.ok(verified.warnings.some((warning) => warning.includes('未提交改动')));
		assert.equal(verified.checks.find((check) => check.id === 'workingTree').status, 'passed');
		assert.equal(verified.checks.find((check) => check.id === 'missingFiles').status, 'passed');
	} finally {
		cleanup(dir);
	}
});

test('Git 临时仓库：干净工作区导出不包含交接文件自身，核验无警告', async () => {
	const dir = makeTempDir('git-clean');
	try {
		initRepo(dir, 'feature/test');
		writeFileSync(join(dir, 'README.md'), '# Demo\n');
		const commit = commitAll(dir, 'init');
		const result = await exportHandoff(dir, baseExportArgs({ outputDir: '.' }));
		assert.equal(result.gitVerification, 'verified');
		const doc = JSON.parse(readFileSync(join(dir, 'handoff.json'), 'utf8'));
		assert.equal(doc.git.branch, 'feature/test');
		assert.equal(doc.git.commit, commit);
		assert.equal(doc.git.dirty, false);
		assert.equal(doc.git.workspacePath, '.');
		assert.deepEqual(doc.git.files, []);

		const verified = await verifyHandoff(dir, { filePath: 'handoff.json' });
		assert.equal(verified.verdict, 'current');
		assert.deepEqual(verified.staleReasons, []);
		assert.deepEqual(verified.warnings, []);
		assert.equal(verified.checks.find((check) => check.id === 'uncommittedChanges').status, 'passed');
	} finally {
		cleanup(dir);
	}
});

test('Git 临时仓库：detached HEAD 与空仓库（无提交）', async () => {
	const dir = makeTempDir('git-detached');
	try {
		initRepo(dir, 'main');
		writeFileSync(join(dir, 'a.txt'), 'a\n');
		const commit = commitAll(dir, 'init');
		git(dir, ['checkout', '--detach', commit]);
		const result = await exportHandoff(dir, baseExportArgs());
		assert.equal(result.gitVerification, 'verified');
		const doc = JSON.parse(readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8'));
		assert.equal(doc.git.branch, null);
		assert.equal(doc.git.detached, true);
		assert.equal(doc.git.commit, commit);
		const verified = await verifyHandoff(dir, { filePath: 'handoff/handoff.json' });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
	} finally {
		cleanup(dir);
	}

	const empty = makeTempDir('git-empty');
	try {
		initRepo(empty, 'main');
		const result = await exportHandoff(empty, baseExportArgs());
		assert.equal(result.gitVerification, 'verified');
		const doc = JSON.parse(readFileSync(join(empty, 'handoff', 'handoff.json'), 'utf8'));
		assert.equal(doc.git.commit, null);
		assert.equal(doc.git.shortCommit, null);
		assert.equal(doc.git.dirty, false);
		const verified = await verifyHandoff(empty, { filePath: 'handoff/handoff.json' });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
	} finally {
		cleanup(empty);
	}
});

test('子目录工作区：仅采集本工作区、保留仓库相对路径并正确核验', async () => {
	const dir = makeTempDir('git-subdir');
	try {
		initRepo(dir, 'main');
		mkdirSync(join(dir, 'packages', 'app'), { recursive: true });
		writeFileSync(join(dir, 'packages', 'app', 'index.ts'), 'export const x = 1;\n');
		commitAll(dir, 'init');
		writeFileSync(join(dir, 'packages', 'app', 'index.ts'), 'export const x = 2;\n');

		const workspace = join(dir, 'packages', 'app');
		const result = await exportHandoff(workspace, baseExportArgs({ outputDir: 'handoff', projectName: undefined }));
		assert.equal(result.projectName, dir.split(/[\\/]/).pop());
		const doc = JSON.parse(readFileSync(join(workspace, 'handoff', 'handoff.json'), 'utf8'));
		assert.equal(doc.project.name, dir.split(/[\\/]/).pop());
		assert.ok(doc.git.files.some((file) => file.path === 'packages/app/index.ts'));
		assert.equal(doc.git.files.some((file) => file.path.endsWith('handoff/HANDOFF.md')), false);

		const verified = await verifyHandoff(workspace, { filePath: 'handoff/handoff.json' });
		assert.equal(verified.verdict, 'current', JSON.stringify(verified.staleReasons));
	} finally {
		cleanup(dir);
	}
});

test('内容指纹识别 Git 状态未变化的工作区、暂存区与未跟踪内容漂移', async () => {
	const dir = makeTempDir('fingerprint-drift');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'tracked.txt'), 'initial');
		writeFileSync(join(dir, 'staged.txt'), 'initial');
		commitAll(dir);
		writeFileSync(join(dir, 'tracked.txt'), 'first');
		writeFileSync(join(dir, 'staged.txt'), 'first');
		git(dir, ['add', 'staged.txt']);
		writeFileSync(join(dir, 'untracked.txt'), 'first');
		await exportHandoff(dir, baseExportArgs());
		const before = await verifyHandoff(dir, { filePath: 'handoff' });
		assert.equal(before.verdict, 'current');
		assert.equal(before.checks.find(check => check.id === 'fingerprints').status, 'passed');

		for (const [name, staged] of [['tracked.txt', false], ['staged.txt', true], ['untracked.txt', false]]) {
			writeFileSync(join(dir, name), 'second');
			if (staged) git(dir, ['add', name]);
			const changed = await verifyHandoff(dir, { filePath: 'handoff' });
			assert.equal(changed.verdict, 'stale');
			assert.equal(changed.checks.find(check => check.id === 'workingTree').status, 'passed');
			assert.equal(changed.checks.find(check => check.id === 'fingerprints').status, 'failed');
			assert.ok(changed.staleReasons.some(reason => reason.includes(name)));
			writeFileSync(join(dir, name), 'first');
			if (staged) git(dir, ['add', name]);
		}
		assert.equal((await verifyHandoff(dir, { filePath: 'handoff' })).verdict, 'current');
	} finally { cleanup(dir); }
});

test('旧 schema 1.0 的 dirty 快照仍可导入但不能完整核验', async () => {
	const dir = makeTempDir('legacy-schema');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'a.txt'), 'initial');
		commitAll(dir);
		writeFileSync(join(dir, 'a.txt'), 'changed');
		await exportHandoff(dir, baseExportArgs());
		const filename = join(dir, 'handoff', 'handoff.json');
		const doc = JSON.parse(readFileSync(filename, 'utf8'));
		doc.schemaVersion = '1.0';
		delete doc.evidenceOrigin;
		delete doc.git.metadataRedacted;
		delete doc.git.workspacePath;
		for (const file of doc.git.files) delete file.fingerprints;
		writeFileSync(filename, JSON.stringify(doc));
		const { renderHandoffMarkdown } = await import('../lib/markdown.js');
		writeFileSync(join(dir, 'handoff', 'HANDOFF.md'), renderHandoffMarkdown(doc));
		const result = await verifyHandoff(dir, { filePath: 'handoff' });
		assert.equal(result.schemaVersion, '1.0');
		assert.equal(result.verdict, 'unverifiable');
		assert.equal(result.checks.find(check => check.id === 'fingerprints').status, 'unverified');
	} finally { cleanup(dir); }
});

test('敏感文件只记录 Git 元数据，不生成内容指纹；结果不得误报 current', async () => {
	const dir = makeTempDir('secret-fingerprint');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'README.md'), 'initial');
		commitAll(dir);
		writeFileSync(join(dir, '.env'), 'synthetic dummy value');
		await exportHandoff(dir, baseExportArgs());
		const doc = JSON.parse(readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8'));
		assert.deepEqual(doc.git.files.find(file => file.path === '.env').fingerprints, { index: null, worktree: null, worktreeMode: null });
		assert.equal(JSON.stringify(doc).includes('synthetic dummy value'), false);
		const verdict = await verifyHandoff(dir, { filePath: 'handoff' });
		assert.equal(verdict.verdict, 'unverifiable');
		assert.equal(verdict.checks.find(check => check.id === 'fingerprints').status, 'unverified');
	} finally { cleanup(dir); }
});

test('Git 分支与文件名疑似凭据在导出前脱敏，且核验不误报一致', async () => {
	const dir = makeTempDir('metadata-mask');
	try {
		initRepo(dir, 'feature/token=syntheticTestValue0123456789');
		writeFileSync(join(dir, 'README.md'), 'initial');
		commitAll(dir);
		writeFileSync(join(dir, 'token=syntheticFileValue0123456789.txt'), 'test');
		const exported = await exportHandoff(dir, baseExportArgs());
		const raw = readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8');
		const md = readFileSync(join(dir, 'handoff', 'HANDOFF.md'), 'utf8');
		assert.equal(exported.redactionApplied, true);
		for (const name of ['syntheticTestValue0123456789', 'syntheticFileValue0123456789']) {
			assert.equal(raw.includes(name), false);
			assert.equal(md.includes(name), false);
		}
		assert.equal(JSON.parse(raw).git.metadataRedacted, true);
		const result = await verifyHandoff(dir, { filePath: 'handoff' });
		assert.equal(result.verdict, 'unverifiable');
		assert.equal(JSON.stringify(result).includes('syntheticTestValue0123456789'), false);
		assert.equal(JSON.stringify(result).includes('syntheticFileValue0123456789'), false);
	} finally { cleanup(dir); }
});

test('超过单文件指纹预算的文件不被误判为完整一致', async () => {
	const dir = makeTempDir('fingerprint-limit');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'README.md'), 'initial');
		commitAll(dir);
		// Sparse fixture avoids allocating 17 MiB of JS memory.
		const { truncateSync } = await import('node:fs');
		writeFileSync(join(dir, 'large.bin'), '');
		truncateSync(join(dir, 'large.bin'), 17 * 1024 * 1024);
		await exportHandoff(dir, baseExportArgs());
		const doc = JSON.parse(readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8'));
		assert.equal(doc.git.files.find(file => file.path === 'large.bin').fingerprints.worktree, null);
		assert.equal((await verifyHandoff(dir, { filePath: 'handoff' })).verdict, 'unverifiable');
	} finally { cleanup(dir); }
});

test('Git 检查不运行仓库 clean/process/filter 或 fsmonitor 命令', async () => {
	const dir = makeTempDir('unsafe-git-config');
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'a.txt'), 'initial');
		writeFileSync(join(dir, '.gitattributes'), '*.txt filter=unsafe\n');
		commitAll(dir);
		await exportHandoff(dir, baseExportArgs());
		const marker = join(dir, 'filter-ran');
		const monitor = join(dir, 'monitor-ran');
		const quote = s => '"' + s.replaceAll('\\', '/') + '"';
		// A real filter would create this marker and pass its stdin through.
		const clean = `${quote(process.execPath)} -e "require('fs').writeFileSync('filter-ran','x');process.stdin.pipe(process.stdout)"`;
		git(dir, ['config', 'filter.unsafe.clean', clean]);
		// Demonstrate the fixture actually invokes a clean filter with ordinary Git.
		utimesSync(join(dir, 'a.txt'), new Date(), new Date(Date.now() + 5000));
		git(dir, ['status', '--porcelain']);
		assert.equal(existsSync(marker), true);
		unlinkSync(marker);
		git(dir, ['config', 'core.fsmonitor', `${quote(process.execPath)} -e "require('fs').writeFileSync('monitor-ran','x')"`]);
		writeFileSync(join(dir, 'a.txt'), 'content changed');
		const before = await verifyHandoff(dir, { filePath: 'handoff' });
		assert.equal(before.verdict, 'unverifiable');
		assert.equal(existsSync(marker), false);
		assert.equal(existsSync(monitor), false);
		git(dir, ['config', 'filter.unsafe.process', clean]);
		const exported = await exportHandoff(dir, baseExportArgs({ outputDir: 'other' }));
		assert.equal(exported.gitVerification, 'unverified');
		assert.equal(existsSync(marker), false);
		assert.equal(existsSync(monitor), false);
		// A branch with only fsmonitor is checked in the isolated config.
		git(dir, ['config', '--remove-section', 'filter.unsafe']);
		const safe = await exportHandoff(dir, baseExportArgs({ outputDir: 'safe' }));
		assert.equal(safe.gitVerification, 'verified');
		assert.equal(existsSync(monitor), false);
	} finally { cleanup(dir); }
});

test('兄弟工作区：状态、暂存指纹、核验输出均只包含所选子目录', async () => {
	const dir = makeTempDir('siblings');
	try {
		initRepo(dir);
		const a = join(dir, 'app'), b = join(dir, 'app-private');
		mkdirSync(a); mkdirSync(b);
		writeFileSync(join(a, 'public.txt'), 'initial');
		writeFileSync(join(b, 'sibling-secret-name.txt'), 'initial');
		commitAll(dir);
		writeFileSync(join(a, 'public.txt'), 'changed A');
		writeFileSync(join(b, 'sibling-secret-name.txt'), 'changed B');
		git(dir, ['add', 'app-private/sibling-secret-name.txt']);
		writeFileSync(join(b, 'untracked-private.txt'), 'private');
		await exportHandoff(a, baseExportArgs());
		const raw = readFileSync(join(a, 'handoff', 'handoff.json'), 'utf8');
		const doc = JSON.parse(raw);
		assert.deepEqual(doc.git.files.map(x => x.path), ['app/public.txt']);
		assert.match(doc.git.files[0].fingerprints.index, /^[a-f0-9]{64}$/);
		assert.doesNotMatch(raw, /sibling-secret-name|untracked-private/);
		writeFileSync(join(b, 'sibling-secret-name.txt'), 'more private changes');
		git(dir, ['add', 'app-private/sibling-secret-name.txt']);
		assert.equal((await verifyHandoff(a, { filePath: 'handoff' })).verdict, 'current');
		// Legacy or malicious snapshots may contain sibling paths; no lookup or
		// path disclosure is allowed even in warnings and stale reasons.
		doc.git.files.push({ path: 'app-private/sibling-secret-name.txt', status: 'M ', staged: true, unstaged: false, untracked: false, conflicted: false, fingerprints: { index: null, worktree: null } });
		doc.schemaVersion = '1.1'; delete doc.git.workspacePath;
		for (const file of doc.git.files) delete file.fingerprints.worktreeMode;
		const { renderPairedMarkdown } = await import('../lib/pair.js');
		writeFileSync(join(a, 'handoff', 'legacy.json'), JSON.stringify(doc));
		writeFileSync(join(a, 'handoff', 'HANDOFF.md'), renderPairedMarkdown(doc));
		const report = await verifyHandoff(a, { filePath: 'handoff/legacy.json' });
		assert.notEqual(report.verdict, 'current');
		assert.doesNotMatch(JSON.stringify(report), /sibling-secret-name|untracked-private/);
	} finally { cleanup(dir); }
});

test('全局 core.excludesFile 和默认 XDG 忽略文件保护文件名与内容指纹', async () => {
	const dir = makeTempDir('global-ignore'), config = makeTempDir('global-config');
	const previousGlobal = process.env.GIT_CONFIG_GLOBAL, previousXdg = process.env.XDG_CONFIG_HOME;
	try {
		initRepo(dir);
		writeFileSync(join(dir, 'tracked.txt'), 'initial');
		commitAll(dir);
		const cfg = join(config, 'global.gitconfig');
		const ignore = join(config, 'global ignore');
		writeFileSync(cfg, '');
		writeFileSync(ignore, 'private-note.txt\nprivate-directory/\n');
		process.env.GIT_CONFIG_GLOBAL = cfg;
		process.env.XDG_CONFIG_HOME = config;
		const configuredEnv = { ...gitEnv, GIT_CONFIG_GLOBAL: cfg, XDG_CONFIG_HOME: config };
		git(dir, ['config', '--global', 'core.excludesFile', ignore.replaceAll('\\', '/')], { env: configuredEnv });
		writeFileSync(join(dir, 'private-note.txt'), 'not for export');
		mkdirSync(join(dir, 'private-directory')); writeFileSync(join(dir, 'private-directory', 'file.txt'), 'private');
		writeFileSync(join(dir, 'allowed.txt'), 'visible');
		assert.doesNotMatch(git(dir, ['status', '--porcelain', '--untracked-files=all'], {env: configuredEnv}), /private-note|private-directory/);
		const exported = await exportHandoff(dir, baseExportArgs());
		assert.equal(exported.gitVerification, 'verified', JSON.stringify(exported.warnings));
		const raw = readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8');
		assert.deepEqual(JSON.parse(raw).git.files.map(x => x.path), ['allowed.txt']);
		assert.doesNotMatch(raw, /private-note|private-directory/);
		assert.doesNotMatch(readFileSync(join(dir, 'handoff', 'HANDOFF.md'), 'utf8'), /private-note|private-directory/);
		assert.equal((await verifyHandoff(dir, {filePath:'handoff'})).verdict, 'current');
		// No explicitly configured rule: preserve the XDG default as Git does.
		git(dir, ['config', '--global', '--unset', 'core.excludesFile'], {env: configuredEnv});
		mkdirSync(join(config, 'git')); writeFileSync(join(config, 'git', 'ignore'), readFileSync(ignore));
		assert.doesNotMatch(git(dir, ['status', '--porcelain', '--untracked-files=all'], {env: configuredEnv}), /private-note|private-directory/);
		assert.equal((await verifyHandoff(dir, {filePath:'handoff'})).verdict, 'current');
		// An unreadable/non-regular explicitly configured rules file must fail closed.
		git(dir, ['config', '--global', 'core.excludesFile', config.replaceAll('\\', '/')], {env: configuredEnv});
		const unavailable = await exportHandoff(dir, baseExportArgs({overwrite:true}));
		assert.equal(unavailable.gitVerification, 'unverified');
		const refused = JSON.parse(readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8'));
		assert.deepEqual(refused.git.files, []);
		assert.match(refused.git.reason, /忽略规则/);
	} finally {
		process.env.GIT_CONFIG_GLOBAL = previousGlobal;
		process.env.XDG_CONFIG_HOME = previousXdg;
		cleanup(dir); cleanup(config);
	}
});

test('工作区身份：干净兄弟目录不可互换，相同仓库相对目录跨设备可核验，旧 schema 1.1 不确定', async () => {
	const dir = makeTempDir('workspace-id'), cloneBase = makeTempDir('workspace-clone');
	try {
		initRepo(dir);
		for (const name of ['A', 'B']) {
			mkdirSync(join(dir, name));
			writeFileSync(join(dir, name, 'file.txt'), 'same');
		}
		commitAll(dir);
		const a = join(dir, 'A'), b = join(dir, 'B');
		await exportHandoff(a, baseExportArgs());
		const saved = JSON.parse(readFileSync(join(a, 'handoff', 'handoff.json'), 'utf8'));
		assert.equal(saved.git.workspacePath, 'A');
		const {validateHandoffDocument}=await import('../lib/schema.js');
		for(const path of ['/absolute','C:/absolute','A/../B','A//B','A/./B','A\\B']) {
			const invalid=structuredClone(saved);invalid.git.workspacePath=path;
			assert.throws(()=>validateHandoffDocument(invalid),e=>e.code==='INVALID_HANDOFF');
		}
		assert.equal(saved.git.dirty, false);
		assert.equal((await verifyHandoff(a, {filePath:'handoff'})).verdict, 'current');
		cpSync(join(a,'handoff'), join(b,'handoff'), {recursive:true});
		const wrong = await verifyHandoff(b,{filePath:'handoff'});
		assert.equal(wrong.verdict,'stale');
		assert.equal(wrong.checks.find(c=>c.id==='workspaceScope').status,'failed');
		const clone = join(cloneBase, 'another-checkout');
		git(cloneBase, ['clone', '--quiet', dir, clone]);
		cpSync(join(a,'handoff'), join(clone,'A','handoff'), {recursive:true});
		assert.equal((await verifyHandoff(join(clone,'A'),{filePath:'handoff'})).verdict, 'current');
		const legacy = structuredClone(saved); legacy.schemaVersion = '1.1'; delete legacy.git.workspacePath;
		const { renderPairedMarkdown } = await import('../lib/pair.js');
		writeFileSync(join(a,'handoff','handoff.json'),JSON.stringify(legacy));
		writeFileSync(join(a,'handoff','HANDOFF.md'),renderPairedMarkdown(legacy));
		assert.ok((await importHandoff(a,{filePath:'handoff'})).warnings.some(w=>w.includes('工作区范围')));
		const old = await verifyHandoff(a,{filePath:'handoff'});
		assert.equal(old.verdict,'unverifiable');
		assert.equal(old.checks.find(c=>c.id==='workspaceIdentity').status,'unverified');
	} finally { cleanup(dir); cleanup(cloneBase); }
});

test('索引 assume-unchanged 隐藏修改不再误判 current，且原索引不变', async () => {
	const dir = makeTempDir('assume-unchanged');
	try {
		initRepo(dir); writeFileSync(join(dir,'file.txt'),'initial'); commitAll(dir);
		await exportHandoff(dir,baseExportArgs());
		git(dir,['update-index','--assume-unchanged','file.txt']);
		writeFileSync(join(dir,'file.txt'),'changed');
		assert.doesNotMatch(git(dir,['status','--porcelain']),/file.txt/);
		const before = readFileSync(join(dir,'.git','index'));
		const verified=await verifyHandoff(dir,{filePath:'handoff'});
		assert.equal(verified.verdict,'unverifiable');
		assert.match(verified.checks.find(c=>c.id==='gitSnapshot').detail,/assume-unchanged/);
		assert.deepEqual(readFileSync(join(dir,'.git','index')),before);
		assert.equal((await exportHandoff(dir,baseExportArgs({overwrite:true}))).gitVerification,'unverified');
		assert.deepEqual(readFileSync(join(dir,'.git','index')),before);
	} finally { cleanup(dir); }
});

test('索引 skip-worktree 隐藏修改不再误判 current，且仅检查当前子目录', async () => {
	const dir=makeTempDir('skip-worktree');
	try {
		initRepo(dir);
		for (const name of ['A','B']) { mkdirSync(join(dir,name));writeFileSync(join(dir,name,'file.txt'),'initial'); }
		commitAll(dir);const a=join(dir,'A'),b=join(dir,'B');
		await exportHandoff(a,baseExportArgs());
		await exportHandoff(b,baseExportArgs());
		git(dir,['update-index','--skip-worktree','B/file.txt']);
		writeFileSync(join(b,'file.txt'),'changed');
		assert.doesNotMatch(git(dir,['status','--porcelain']),/B\/file.txt/);
		const before=readFileSync(join(dir,'.git','index'));
		assert.equal((await verifyHandoff(a,{filePath:'handoff'})).verdict,'current');
		const verified=await verifyHandoff(b,{filePath:'handoff'});
		assert.equal(verified.verdict,'unverifiable');
		assert.match(verified.checks.find(c=>c.id==='gitSnapshot').detail,/skip-worktree/);
		assert.deepEqual(readFileSync(join(dir,'.git','index')),before);
	} finally { cleanup(dir); }
});

test('全局配置发现不会启用外部过滤器或未经解析的 include', async () => {
	const dir=makeTempDir('global-filter'), config=makeTempDir('global-filter-config');
	const previous=process.env.GIT_CONFIG_GLOBAL;
	try {
		initRepo(dir); writeFileSync(join(dir,'tracked.txt'),'initial');
		writeFileSync(join(dir,'.gitattributes'),'*.txt filter=unsafe\n'); commitAll(dir);
		const cfg=join(config,'global.gitconfig'), marker=join(dir,'global-filter-ran');
		writeFileSync(cfg,''); process.env.GIT_CONFIG_GLOBAL=cfg;
		const env={...gitEnv,GIT_CONFIG_GLOBAL:cfg};
		const node='"'+process.execPath.replaceAll('\\','/')+'"';
		git(dir,['config','--global','filter.unsafe.clean',node+' -e "require(\'fs\').writeFileSync(\'global-filter-ran\',\'x\');process.stdin.pipe(process.stdout)"'],{env});
		utimesSync(join(dir,'tracked.txt'), new Date(), new Date(Date.now()+5000));
		assert.equal((await exportHandoff(dir,baseExportArgs())).gitVerification,'unverified');
		assert.equal(existsSync(marker), false);
		git(dir,['config','--global','--remove-section','filter.unsafe'],{env});
		git(dir,['config','--global','include.path',join(config,'unresolved.config').replaceAll('\\','/')],{env});
		assert.equal((await exportHandoff(dir,baseExportArgs({overwrite:true}))).gitVerification,'unverified');
		assert.equal(existsSync(marker), false);
	} finally { process.env.GIT_CONFIG_GLOBAL=previous;cleanup(dir);cleanup(config); }
});

test('系统 Git LFS 默认声明和 include 不阻塞普通仓库，保留系统与全局忽略规则并检出 stale', async () => {
	const dir = makeTempDir('system-lfs'), cfgDir = makeTempDir('system-lfs-config');
	const previous = Object.fromEntries(['GIT_CONFIG_NOSYSTEM','GIT_CONFIG_SYSTEM','GIT_CONFIG_GLOBAL','XDG_CONFIG_HOME'].map(k=>[k,process.env[k]]));
	try {
		initRepo(dir); writeFileSync(join(dir,'tracked.txt'),'initial'); commitAll(dir);
		const system = join(cfgDir,'system.gitconfig'), included=join(cfgDir,'included.gitconfig'), global=join(cfgDir,'global.gitconfig');
		const ignore=join(cfgDir,'system-ignore'), globalIgnore=join(cfgDir,'global-ignore');
		const marker=join(dir,'filter-ran'), node='"'+process.execPath.replaceAll('\\','/')+'"';
		const clean=node+' -e "require(\'fs\').writeFileSync(\'filter-ran\',\'x\');process.stdin.pipe(process.stdout)"';
		for(const file of [system,included,global]) writeFileSync(file,'');
		writeFileSync(ignore,'system-private.txt\n');
		writeFileSync(globalIgnore,'global-private.txt\n');
		const set=(file,...args)=>git(dir,['config','--file',file,...args]);
		set(system,'filter.lfs.clean',clean); set(system,'filter.lfs.smudge',clean);
		set(system,'filter.lfs.process',clean); set(system,'filter.lfs.required','true');
		set(system,'--add','include.path',included.replaceAll('\\','/'));
		set(system,'--add','include.path',join(cfgDir,'absent-include').replaceAll('\\','/'));
		set(included,'core.excludesFile',ignore.replaceAll('\\','/'));
		Object.assign(process.env,{GIT_CONFIG_NOSYSTEM:'0',GIT_CONFIG_SYSTEM:system,GIT_CONFIG_GLOBAL:global,XDG_CONFIG_HOME:cfgDir});
		writeFileSync(join(dir,'system-private.txt'),'secret');
		const index=readFileSync(join(dir,'.git','index'));
		const initial=await exportHandoff(dir,baseExportArgs());
		assert.equal(initial.gitVerification,'verified',JSON.stringify(initial.warnings));
		assert.deepEqual(JSON.parse(readFileSync(join(dir,'handoff','handoff.json'),'utf8')).git.files,[]);
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'current');
		writeFileSync(join(dir,'tracked.txt'),'changed');
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'stale');
		assert.equal((await exportHandoff(dir,baseExportArgs({overwrite:true}))).gitVerification,'verified');
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'current');
		assert.deepEqual(readFileSync(join(dir,'.git','index')),index);
		assert.equal(existsSync(marker),false);
		// Global core.excludesFile overrides the expanded system value.
		set(global,'core.excludesFile',globalIgnore.replaceAll('\\','/'));
		writeFileSync(join(dir,'global-private.txt'),'private');
		assert.equal((await exportHandoff(dir,baseExportArgs({overwrite:true}))).gitVerification,'verified');
		const doc=JSON.parse(readFileSync(join(dir,'handoff','handoff.json'),'utf8'));
		assert.deepEqual(doc.git.files.map(x=>x.path).sort(),['system-private.txt','tracked.txt']);
		assert.equal(existsSync(marker),false);
	} finally { for(const [k,v] of Object.entries(previous)) { if(v===undefined) delete process.env[k];else process.env[k]=v; } cleanup(dir);cleanup(cfgDir); }
});

test('系统 LFS 例外不执行实际启用的过滤器，拒绝索引/工作树属性及不支持的系统配置', async () => {
	const dir=makeTempDir('system-lfs-active'), cfgDir=makeTempDir('system-lfs-active-config');
	const previous=Object.fromEntries(['GIT_CONFIG_NOSYSTEM','GIT_CONFIG_SYSTEM','GIT_CONFIG_GLOBAL','XDG_CONFIG_HOME'].map(k=>[k,process.env[k]]));
	try {
		initRepo(dir); writeFileSync(join(dir,'tracked.txt'),'initial'); commitAll(dir);
		const system=join(cfgDir,'system.gitconfig'), global=join(cfgDir,'global.gitconfig'), marker=join(dir,'filter-ran');
		writeFileSync(system,''); writeFileSync(global,'');
		const node='"'+process.execPath.replaceAll('\\','/')+'"';
		const clean=node+' -e "require(\'fs\').writeFileSync(\'filter-ran\',\'x\');process.stdin.pipe(process.stdout)"';
		const set=(...args)=>git(dir,['config','--file',system,...args]);
		set('filter.lfs.clean',clean); set('filter.lfs.required','true');
		Object.assign(process.env,{GIT_CONFIG_NOSYSTEM:'0',GIT_CONFIG_SYSTEM:system,GIT_CONFIG_GLOBAL:global,XDG_CONFIG_HOME:cfgDir});
		assert.equal((await exportHandoff(dir,baseExportArgs())).gitVerification,'verified');
		const check=async()=>{
			assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'unverifiable');
			assert.equal((await exportHandoff(dir,baseExportArgs({overwrite:true}))).gitVerification,'unverified');
			assert.equal(existsSync(marker),false);
		};
		writeFileSync(join(dir,'.gitattributes'),'*.txt filter=lfs\n');
		await check();
		git(dir,['add','.gitattributes']); // fixture Git ignores system config
		unlinkSync(join(dir,'.gitattributes'));
		await check(); // cached-only attributes
		git(dir,['reset','--quiet','HEAD','--','.gitattributes']);
		writeFileSync(join(dir,'.git','info','attributes'),'*.txt filter=lfs\n');
		await check();
		unlinkSync(join(dir,'.git','info','attributes'));
		mkdirSync(join(cfgDir,'git'));writeFileSync(join(cfgDir,'git','attributes'),'*.txt filter=lfs\n');
		await check(); // default global attribute data cannot be ignored
		unlinkSync(join(cfgDir,'git','attributes'));
		set('filter.other.clean',clean); await check();
		set('--remove-section','filter.other');
		set('includeIf.gitdir:elsewhere.path',join(cfgDir,'missing').replaceAll('\\','/'));await check();
	} finally { for(const [k,v] of Object.entries(previous)) { if(v===undefined) delete process.env[k];else process.env[k]=v; } cleanup(dir);cleanup(cfgDir); }
});
