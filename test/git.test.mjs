import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportHandoff, verifyHandoff } from '../lib/index.js';
import { baseExportArgs, cleanup, commitAll, git, initRepo, makeTempDir } from './helpers.mjs';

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
		assert.deepEqual(byPath.get('src/修改 文件.ts'), {
			path: 'src/修改 文件.ts', status: ' M', staged: false, unstaged: true, untracked: false, conflicted: false,
		});
		assert.deepEqual(byPath.get('staged 文件.txt'), {
			path: 'staged 文件.txt', status: 'A ', staged: true, unstaged: false, untracked: false, conflicted: false,
		});
		assert.deepEqual(byPath.get('untracked 文件.txt'), {
			path: 'untracked 文件.txt', status: '??', staged: false, unstaged: false, untracked: true, conflicted: false,
		});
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

test('子目录工作区：以 Git 仓库根目录采集并正确核验', async () => {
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
