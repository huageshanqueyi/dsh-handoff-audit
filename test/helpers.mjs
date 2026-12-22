/** Shared fixtures for the handoff test suite (independent OS temp dirs). */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('..', import.meta.url));

export function makeTempDir(label = 'case') {
	return mkdtempSync(join(tmpdir(), `dsh-handoff-test-${label}-`));
}

export function cleanup(dir) {
	rmSync(dir, { recursive: true, force: true });
}

// Hermetic Git fixtures: don't inherit a developer/runner's external
// filters or ignore rules. Tests for global config override these explicitly.
const fixtureConfig = mkdtempSync(join(tmpdir(), 'dsh-handoff-test-config-'));
mkdirSync(join(fixtureConfig, 'git'));
writeFileSync(join(fixtureConfig, 'global.gitconfig'), '');
process.env.GIT_CONFIG_GLOBAL = join(fixtureConfig, 'global.gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.XDG_CONFIG_HOME = fixtureConfig;
process.on('exit', () => rmSync(fixtureConfig, { recursive: true, force: true }));

export const gitEnv = {
	...process.env,
	GIT_AUTHOR_NAME: 'Handoff Test',
	GIT_AUTHOR_EMAIL: 'test@example.com',
	GIT_COMMITTER_NAME: 'Handoff Test',
	GIT_COMMITTER_EMAIL: 'test@example.com',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_TERMINAL_PROMPT: '0',
};

export function git(cwd, args, options = {}) {
	return execFileSync('git', args, {
		cwd,
		env: gitEnv,
		encoding: 'utf8',
		windowsHide: true,
		...options,
	}).trim();
}

export function initRepo(dir, branch = 'main') {
	git(dir, ['init', '-b', branch]);
	git(dir, ['config', 'user.name', 'Handoff Test']);
	git(dir, ['config', 'user.email', 'test@example.com']);
	git(dir, ['config', 'core.autocrlf', 'false']);
	git(dir, ['config', 'commit.gpgsign', 'false']);
}

export function commitAll(dir, message = 'initial commit') {
	git(dir, ['add', '-A']);
	git(dir, ['commit', '-m', message]);
	return git(dir, ['rev-parse', 'HEAD']);
}

export function baseExportArgs(overrides = {}) {
	return {
		projectGoal: '完成跨 Agent 交接插件并通过测试',
		outputDir: 'handoff',
		projectName: 'demo-project',
		sourceAgent: 'DSH Test',
		techStack: ['TypeScript', 'Node.js'],
		completed: [
			{ summary: '实现核心模块', evidence: ['npm run build 退出码 0'], verification: 'stated' },
		],
		tests: [
			{ command: 'npm test', result: 'passed', exitCode: 0, summary: '42 项通过', verification: 'stated' },
		],
		incomplete: [{ summary: '补充发布文档', verification: 'stated' }],
		failedApproaches: [{ summary: '尝试直接复制会话历史', reason: '包含无关上下文与潜在凭据', verification: 'stated' }],
		blockers: [{ summary: '等待用户确认发布', verification: 'stated' }],
		constraints: ['不要推送远程仓库', '不要修改真实文章'],
		nextSteps: [
			{ task: '补充文档并重新运行测试', acceptanceCriteria: ['npm test 全部通过', 'README 与 CHANGELOG 已更新'] },
		],
		...overrides,
	};
}
