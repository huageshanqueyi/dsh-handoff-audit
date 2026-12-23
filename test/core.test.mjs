import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	HandoffError,
	exportHandoff,
	normalizeExportArgs,
	redactSecrets,
	sanitizeText,
	validateHandoffDocument,
} from '../lib/index.js';
import { registerCommands } from '../lib/commands.js';
import { baseExportArgs, cleanup, makeTempDir } from './helpers.mjs';

test('redactSecrets 覆盖常见凭据、URL 与私钥并保持幂等', () => {
	const source = [
		'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789',
		'Cookie: session=supersecret; token=anothersecret',
		'api_key=sk-proj-1234567890abcdefghijklmnop',
		'github_pat_1234567890abcdefghijklmnop',
		'AKIA1234567890ABCDEF',
		'https://user:password@example.com/path?token=querysecret&x=1#access_token=fragmentsecret',
		'password: hunter2',
		'密码：我的秘密口令',
		'-----BEGIN OPENSSH PRIVATE KEY-----',
		'b3BlbnNzaC1rZXktdjEAAAAA',
		'-----END OPENSSH PRIVATE KEY-----',
	].join('\n');
	const redacted = redactSecrets(source);
	for (const secret of [
		'abcdefghijklmnopqrstuvwxyz0123456789',
		'supersecret',
		'anothersecret',
		'sk-proj-1234567890abcdefghijklmnop',
		'github_pat_1234567890abcdefghijklmnop',
		'AKIA1234567890ABCDEF',
		'user:password',
		'querysecret',
		'fragmentsecret',
		'hunter2',
		'我的秘密口令',
		'b3BlbnNzaC1rZXktdjEAAAAA',
	]) {
		assert.equal(redacted.includes(secret), false, `仍包含敏感值：${secret}`);
	}
	assert.match(redacted, /\[REDACTED/);
	assert.equal(redactSecrets(redacted), redacted, '脱敏应幂等');
	assert.equal(redactSecrets('npm test passed, 42 tokens, no secrets here.'), 'npm test passed, 42 tokens, no secrets here.');
});

test('sanitizeText 归一化 CRLF、BOM、ANSI 与不可见控制字符', () => {
	const raw = '\uFEFF第一行\r\n\u001B[31m第二行\u001B[0m\r第三行\u202E隐藏\u200B';
	const cleaned = sanitizeText(raw);
	assert.equal(cleaned, '第一行\n第二行\n第三行隐藏');
});

test('redactSecrets masks URI/DSN userinfo and secret parameters across schemes', () => {
	const cases = [
		['postgres://admin:SyntheticDbPass123@db.example.invalid:5432/prod', 'postgres://[REDACTED]@db.example.invalid:5432/prod'],
		['redis://:SyntheticRedisPass456@cache.example.invalid:6379/0', 'redis://[REDACTED]@cache.example.invalid:6379/0'],
		['mongodb+srv://app:SyntheticMongoPass789@cluster.example.invalid/mydb', 'mongodb+srv://[REDACTED]@cluster.example.invalid/mydb'],
		['MYSQL://user:p%40ss%2Fword@db.example.invalid/db?password=querySecret&mode=read', 'MYSQL://[REDACTED]@db.example.invalid/db?password=[REDACTED]&mode=read'],
		['amqps://user:p@ss@broker.example.invalid/vhost', 'amqps://[REDACTED]@broker.example.invalid/vhost'],
		['sftp://user@files.example.invalid/path', 'sftp://[REDACTED]@files.example.invalid/path'],
		['https://host.example.invalid/a@b?email=user@example.invalid', 'https://host.example.invalid/a@b?email=user@example.invalid'],
		['redis://cache.example.invalid/0', 'redis://cache.example.invalid/0'],
		['custom+scheme.1://name:secret@host.example.invalid#token=secretFragment', 'custom+scheme.1://[REDACTED]@host.example.invalid#token=[REDACTED]'],
	];
	for (const [input, expected] of cases) {
		assert.equal(redactSecrets(input), expected);
		assert.equal(redactSecrets(expected), expected);
	}
});

test('normalizeExportArgs 校验诚实状态与未知字段', () => {
	const normalized = normalizeExportArgs(baseExportArgs());
	assert.equal(normalized.projectGoal, '完成跨 Agent 交接插件并通过测试');
	assert.equal(normalized.completed[0].verification, 'stated');
	assert.equal(normalized.tests[0].result, 'passed');
	assert.equal(normalized.nextSteps[0].acceptanceCriteria.length, 2);

	assert.throws(
		() => normalizeExportArgs(baseExportArgs({ completed: [{ summary: '无证据却标 verified', verification: 'verified' }] })),
		(error) => error instanceof HandoffError && error.code === 'VERIFIED_REQUIRES_EVIDENCE',
	);
	assert.throws(
		() => normalizeExportArgs(baseExportArgs({ tests: [{ command: 'npm test', result: 'passed', verification: 'verified' }] })),
		(error) => error instanceof HandoffError && error.code === 'VERIFIED_REQUIRES_EVIDENCE',
	);
	assert.throws(
		() => normalizeExportArgs(baseExportArgs({ unexpected: true })),
		(error) => error instanceof HandoffError && error.code === 'INVALID_ARGUMENT',
	);
	assert.throws(
		() => normalizeExportArgs({ projectGoal: '   ' }),
		(error) => error instanceof HandoffError && error.code === 'INVALID_ARGUMENT',
	);
	assert.throws(
		() => normalizeExportArgs(baseExportArgs({ completed: [{ summary: 'x', extra: 1 }] })),
		(error) => error instanceof HandoffError && error.code === 'INVALID_ARGUMENT',
	);
	assert.throws(
		() => normalizeExportArgs(baseExportArgs({ tests: [{ command: 'x', result: 'maybe' }] })),
		(error) => error instanceof HandoffError && error.code === 'INVALID_ARGUMENT',
	);
});

test('非 Git 工作区导出：基础交接可用并标明 Git 无法核实', async () => {
	const dir = makeTempDir('nongit');
	try {
		const result = await exportHandoff(dir, baseExportArgs({ outputDir: '交接 目录' }));
		assert.equal(result.ok, true);
		assert.equal(result.gitVerification, 'unverified');
		assert.equal(result.markdownPath, '交接 目录/HANDOFF.md');
		assert.equal(result.jsonPath, '交接 目录/handoff.json');
		assert.equal(result.overwritten, false);
		assert.ok(result.warnings.some((warning) => warning.includes('不是 Git 仓库')));

		const json = JSON.parse(readFileSync(join(dir, '交接 目录', 'handoff.json'), 'utf8'));
		assert.equal(json.kind, 'dsh-handoff-audit');
		assert.equal(json.schemaVersion, '1.3');
		assert.equal(json.git.verification, 'unverified');
		assert.equal(json.git.isRepository, false);
		assert.equal(json.git.branch, null);
		assert.equal(json.git.commit, null);
		assert.deepEqual(json.git.files, []);
		assert.equal(json.project.goal.verification, 'stated');
		assert.equal(json.constraints[0].verification, 'stated');
		assert.equal(json.nextSteps[0].verification, 'unverified');
		assert.deepEqual(json.security, {
			redactionApplied: false,
			rawConversationIncluded: false,
			fullCodeOrDiffIncluded: false,
			localOnly: true,
		});

		const markdown = readFileSync(join(dir, '交接 目录', 'HANDOFF.md'), 'utf8');
		assert.match(markdown, /无法核实/);
		assert.match(markdown, /状态说明与安全声明/);
		assert.ok(!markdown.includes('&&#'), 'Markdown 实体不应被二次转义');

		const validated = validateHandoffDocument(JSON.parse(readFileSync(join(dir, '交接 目录', 'handoff.json'), 'utf8')));
		assert.equal(validated.document.schemaVersion, '1.3');
		assert.equal(validated.redactedDuringImport, false);
	} finally {
		cleanup(dir);
	}
});

test('默认导出到工作区根目录；默认不覆盖，显式 overwrite 才替换', async () => {
	const dir = makeTempDir('overwrite');
	try {
		const first = await exportHandoff(dir, { projectGoal: '第一次目标' });
		assert.equal(first.outputDir, '.');
		assert.equal(first.markdownPath, 'HANDOFF.md');
		assert.equal(first.jsonPath, 'handoff.json');
		const before = readFileSync(join(dir, 'handoff.json'), 'utf8');

		await assert.rejects(
			() => exportHandoff(dir, { projectGoal: '第二次目标', outputDir: '.' }),
			(error) => error instanceof HandoffError && error.code === 'OUTPUT_EXISTS',
		);
		assert.equal(readFileSync(join(dir, 'handoff.json'), 'utf8'), before, '失败时不得改动原文件');

		const replaced = await exportHandoff(dir, { projectGoal: '第二次目标', outputDir: '.', overwrite: true });
		assert.equal(replaced.overwritten, true);
		const after = JSON.parse(readFileSync(join(dir, 'handoff.json'), 'utf8'));
		assert.equal(after.project.goal.text, '第二次目标');
		const leftover = readFileSync(join(dir, 'HANDOFF.md'), 'utf8');
		assert.match(leftover, /第二次目标/);
	} finally {
		cleanup(dir);
	}
});

test('导出前脱敏并阻止目录穿越/绝对输出路径', async () => {
	const dir = makeTempDir('redact-export');
	try {
		const secret = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX';
		const result = await exportHandoff(dir, baseExportArgs({
			projectGoal: `完成需求，使用 api_key=${secret} 调试`,
			completed: [{ summary: '配置服务', evidence: ['Authorization: Bearer abcdefghijklmnopqrstuvwxyz'], verification: 'verified' }],
			constraints: [`不要泄露 ${secret}`, '参考 https://user:pass@example.com/x?token=abc123'],
		}));
		assert.equal(result.redactionApplied, true);
		assert.ok(result.warnings.some((warning) => warning.includes('疑似凭据')));
		const jsonText = readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8');
		const markdown = readFileSync(join(dir, 'handoff', 'HANDOFF.md'), 'utf8');
		for (const leaked of [secret, 'abcdefghijklmnopqrstuvwxyz', 'user:pass', 'abc123']) {
			assert.equal(jsonText.includes(leaked), false, `JSON 泄露 ${leaked}`);
			assert.equal(markdown.includes(leaked), false, `Markdown 泄露 ${leaked}`);
		}
		const json = JSON.parse(jsonText);
		assert.equal(json.security.redactionApplied, true);
		assert.ok(json.project.goal.text.includes('[REDACTED'));

		for (const bad of ['../outside', 'a/../../outside', 'C:\\outside', '/tmp/outside']) {
			await assert.rejects(
				() => exportHandoff(dir, { projectGoal: 'x', outputDir: bad }),
				(error) => error instanceof HandoffError && ['PATH_TRAVERSAL', 'PATH_MUST_BE_RELATIVE', 'PATH_OUTSIDE_WORKSPACE'].includes(error.code),
			);
		}
		writeFileSync(join(dir, 'existing-file'), 'not a directory');
		await assert.rejects(
			() => exportHandoff(dir, { projectGoal: 'x', outputDir: 'existing-file' }),
			(error) => error instanceof HandoffError && error.code === 'OUTPUT_NOT_DIRECTORY',
		);
	} finally {
		cleanup(dir);
	}
});

test('Markdown 转义用户内容，避免 HTML/Markdown 注入与双重转义', async () => {
	const dir = makeTempDir('markdown');
	try {
		await exportHandoff(dir, baseExportArgs({
			projectGoal: '# 标题\n<script>alert(1)</script> [链接](https://evil.example) `code`',
			completed: [{ summary: '第一行\n第二行 | 竖线', verification: 'stated' }],
		}));
		const markdown = readFileSync(join(dir, 'handoff', 'HANDOFF.md'), 'utf8');
		assert.equal(markdown.includes('<script>'), false);
		assert.equal(markdown.includes('[链接]('), false);
		assert.equal(markdown.includes('&&#'), false);
		assert.ok(markdown.includes('&lt;script&gt;'));
		assert.ok(markdown.includes('&#91;链接&#93;'));
		assert.ok(markdown.includes('&#35; 标题'));
	} finally {
		cleanup(dir);
	}
});

test('validateHandoffDocument 拒绝恶意或损坏的交接结构', async () => {
	const dir = makeTempDir('validate');
	try {
		await exportHandoff(dir, baseExportArgs());
		const valid = JSON.parse(readFileSync(join(dir, 'handoff', 'handoff.json'), 'utf8'));
		const mutate = (fn) => {
			const copy = structuredClone(valid);
			fn(copy);
			return copy;
		};
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.kind = 'other'; })), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF_KIND');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.schemaVersion = '9.9'; })), (error) => error instanceof HandoffError && error.code === 'UNSUPPORTED_SCHEMA_VERSION');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { delete doc.project; })), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.security.rawConversationIncluded = true; })), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.completed[0].verification = 'verified'; doc.completed[0].evidence = []; })), (error) => error instanceof HandoffError && error.code === 'VERIFIED_REQUIRES_EVIDENCE');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.extra = 1; })), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF');
		assert.throws(() => validateHandoffDocument(mutate((doc) => { doc.project.goal.verification = 'verified'; })), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF');
		const proto = JSON.parse(`{"__proto__":{"polluted":true},"kind":"dsh-handoff-audit","schemaVersion":"1.0"}`);
		assert.throws(() => validateHandoffDocument(proto), (error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF');

		// 即使文件被手工改成恶意路径，验证器也会在读取前拒绝越界路径。
		assert.throws(
			() => validateHandoffDocument(mutate((doc) => {
				doc.git.verification = 'verified';
				doc.project.isGitRepository = true;
				doc.git.isRepository = true;
				doc.git.branch = 'main';
				doc.git.commit = '0123456789abcdef0123456789abcdef01234567';
				doc.git.shortCommit = '0123456';
				doc.git.dirty = true;
				doc.git.files = [{ path: '../outside.txt', status: ' M', staged: false, unstaged: true, untracked: false, conflicted: false }];
				doc.git.reason = null;
			})),
			(error) => error instanceof HandoffError && error.code === 'INVALID_HANDOFF',
		);
	} finally {
		cleanup(dir);
	}
});

test('斜杠指令注册、执行与清理', async () => {
	const dir = makeTempDir('commands');
	try {
		const commands = new Map();
		const scope = {
			commands: {
				register(definition) {
					commands.set(definition.name, definition);
					return () => commands.delete(definition.name);
				},
			},
			effect(callback) {
				return callback();
			},
			get(name) {
				if (name === 'workingDirectory') return { ensure: async () => dir };
				return undefined;
			},
		};
		const ctx = {
			inject(deps, callback) {
				if (deps.includes('commands')) callback(scope);
			},
		};
		registerCommands(ctx);
		assert.deepEqual([...commands.keys()].sort(), ['handoff-export', 'handoff-import', 'handoff-verify']);
		const signal = new AbortController().signal;
		const exportResult = await commands.get('handoff-export').handler({
			agent: {},
			rawInput: JSON.stringify({ projectGoal: '通过斜杠指令导出', outputDir: 'out dir' }),
			signal,
		});
		assert.equal(exportResult.kind, 'success', exportResult.text);
		assert.ok(exportResult.text.includes('out dir/handoff.json'));
		const importResult = await commands.get('handoff-import').handler({
			agent: {},
			rawInput: '"out dir"',
			signal,
		});
		assert.equal(importResult.kind, 'success', importResult.text);
		assert.ok(importResult.text.includes('不可信数据'));
		const verifyResult = await commands.get('handoff-verify').handler({
			agent: {},
			rawInput: 'out dir/handoff.json',
			signal,
		});
		assert.equal(verifyResult.kind, 'success', verifyResult.text);
		assert.match(verifyResult.text, /交接核验报告/);

		const empty = await commands.get('handoff-import').handler({ agent: {}, rawInput: '   ', signal });
		assert.equal(empty.kind, 'error');
		const invalidJson = await commands.get('handoff-export').handler({ agent: {}, rawInput: '{bad', signal });
		assert.equal(invalidJson.kind, 'error');
		const notObject = await commands.get('handoff-export').handler({ agent: {}, rawInput: '[]', signal });
		assert.equal(notObject.kind, 'error');
		// 模拟卸载清理
		for (const name of [...commands.keys()]) commands.delete(name);
		assert.equal(commands.size, 0);
	} finally {
		cleanup(dir);
	}
});

test('完整遮盖引号内多词密码、Cookie 及中文值，保持幂等', () => {
	const original = [
		'password = "synthetic phrase with spaces"',
		"client_secret = 'synthetic key with spaces'",
		'cookie = "synthetic_cookie=test; other=synthetic_value"',
		'password: synthetic unquoted phrase',
		'密码：synthetic Chinese phrase',
	].join('\n');
	const redacted = redactSecrets(original);
	for (const fragment of ['synthetic', 'with spaces', 'other=']) assert.equal(redacted.includes(fragment), false);
	assert.equal(redactSecrets(redacted), redacted);
});

test('超出 1 MiB 的导出在任何文件写入前失败，且不覆盖旧文件', async () => {
	const dir = makeTempDir('oversize-export');
	try {
		await exportHandoff(dir, baseExportArgs());
		const filename = join(dir, 'handoff', 'handoff.json');
		const before = readFileSync(filename, 'utf8');
		await assert.rejects(
			() => exportHandoff(dir, baseExportArgs({ overwrite: true, constraints: Array.from({length: 200}, (_, i) => '字'.repeat(7980) + i) })),
			error => error instanceof HandoffError && error.code === 'HANDOFF_TOO_LARGE',
		);
		assert.equal(readFileSync(filename, 'utf8'), before);
	} finally { cleanup(dir); }
});

test('Git 不可核实的 Markdown 用未核实而非否，旧版严格配对仍有效', async () => {
	const dir=makeTempDir('git-presentation');
	try {
		await exportHandoff(dir,baseExportArgs());
		const doc=JSON.parse(readFileSync(join(dir,'handoff','handoff.json'),'utf8'));
		const md=readFileSync(join(dir,'handoff','HANDOFF.md'),'utf8');
		assert.equal(doc.project.isGitRepository,false); // keep existing schema
		assert.match(md,/是否为 Git 仓库：未核实/);
		assert.match(md,/项目目标 \[陈述 \(stated\)\]/);
		const { renderHandoffMarkdown }=await import('../lib/markdown.js');
		const { checkPair }=await import('../lib/pair.js');
		const old=renderHandoffMarkdown(doc,true)+'\n'+md.match(/<!-- dsh-handoff-pair-v1: [a-f0-9]{64} -->\n$/)[0];
		assert.match(old,/是否为 Git 仓库：否/);
		assert.equal(checkPair(old,doc,doc),'matched');
		assert.equal(checkPair(old.replace('是否为 Git 仓库：否','是否为 Git 仓库：是'),doc,doc),'mismatch');
	} finally {cleanup(dir);}
});
