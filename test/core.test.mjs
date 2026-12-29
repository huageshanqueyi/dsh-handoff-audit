import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
	HandoffError,
	apply,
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
		assert.deepEqual([...commands.keys()].sort(), ['handoff-checkpoint', 'handoff-export', 'handoff-import', 'handoff-manifest', 'handoff-verify']);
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

test('URI authority scanner covers RFC userinfo punctuation, percent escapes, repeated @ and distinct embedded URIs', () => {
	const cases = [
		["postgresql://audit:Canary'Password@localhost/db", 'postgresql://[REDACTED]@localhost/db'],
		["https://audit:Alpha!$&'()*+,;=._~-:%40%2F@[2001:db8::1]:443/path?q=1#section", 'https://[REDACTED]@[2001:db8::1]:443/path?q=1#section'],
		["rediss://:Redis'Canary%27%40@localhost:6379/0", 'rediss://[REDACTED]@localhost:6379/0'],
		["amqps://name:Canary'@example@broker.example.invalid/vhost", 'amqps://[REDACTED]@broker.example.invalid/vhost'],
		["custom+scheme.1://only'user@host.example.invalid", 'custom+scheme.1://[REDACTED]@host.example.invalid'],
		["'https://one.example.invalid'+'https://audit:Canary'Password@two.example.invalid/a'", "'https://one.example.invalid'+'https://[REDACTED]@two.example.invalid/a'"],
		['https://host.example.invalid/path?token=https://other.example.invalid/PrivateQueryValue&mode=read', 'https://host.example.invalid/path?token=[REDACTED]&mode=read'],
		['https://host.example.invalid/path?redirect=https://user:Canary%27Password@other.example.invalid/a', 'https://host.example.invalid/path?redirect=https://[REDACTED]@other.example.invalid/a'],
		["https://host.example.invalid/a'b@c?email=user@example.invalid#foo@bar", "https://host.example.invalid/a'b@c?email=user@example.invalid#foo@bar"],
		["'redis://localhost:6379/0'", "'redis://localhost:6379/0'"],
		['https://example.invalid/path/ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'https://example.invalid/path/[REDACTED TOKEN]'],
	];
	for (const [input,expected] of cases) {
		assert.equal(redactSecrets(input),expected);
		assert.equal(redactSecrets(expected),expected);
	}
});

test('URL query keys use one tolerant form decode, retaining raw keys, order and non-secret URL components', () => {
	const cases = [
		['https://example.invalid/?token=RawFixture&mode=read', 'https://example.invalid/?token=[REDACTED]&mode=read'],
		['https://example.invalid/?%74oken=SyntheticQueryCredential', 'https://example.invalid/?%74oken=[REDACTED]'],
		['https://example.invalid/?api%5Fkey=SyntheticQueryCredential', 'https://example.invalid/?api%5Fkey=[REDACTED]'],
		['HTTPS://EXAMPLE.invalid:443/a%2fb?%54%4f%4B%45%4e=One&ApI%5fKeY=Two&%74oken=Three&empty=&mode=Read+Only#section', 'HTTPS://EXAMPLE.invalid:443/a%2fb?%54%4f%4B%45%4e=[REDACTED]&ApI%5fKeY=[REDACTED]&%74oken=[REDACTED]&empty=&mode=Read+Only#section'],
		['https://example.invalid/?%74oken=A%26B%23C%3dD+E&normal=a%26b%3Dc&%74oken=%ZZbad#%61ccess_token=Fragment', 'https://example.invalid/?%74oken=[REDACTED]&normal=a%26b%3Dc&%74oken=[REDACTED]#%61ccess_token=[REDACTED]'],
		['https://example.invalid/?%ZZ=ordinary&%FF=badutf8&token%=ordinary&%2574oken=once&to+ken=space&api%2Bkey=plus&tokenizer=yes&%74oken=%', 'https://example.invalid/?%ZZ=ordinary&%FF=badutf8&token%=ordinary&%2574oken=once&to+ken=space&api%2Bkey=plus&tokenizer=yes&%74oken=[REDACTED]'],
		['https://example.invalid/?cookie=CookieFixture&mode=read&%70assword=SecretFixture&flag', 'https://example.invalid/?cookie=[REDACTED]&mode=read&%70assword=[REDACTED]&flag'],
		['https://example.invalid/?redirect=https://nested.invalid/a?%74oken=NestedFixture&mode=read', 'https://example.invalid/?redirect=https://nested.invalid/a?%74oken=[REDACTED]&mode=read'],
		['https://example.invalid/?%74oken=https://nested.invalid/a?%61pi_key=NestedFixture&mode=read', 'https://example.invalid/?%74oken=[REDACTED]&mode=read'],
		['https://example.invalid/?redirect=https%3A%2F%2Fnested.invalid%2F%3Fmode%3Dread&x=1', 'https://example.invalid/?redirect=https%3A%2F%2Fnested.invalid%2F%3Fmode%3Dread&x=1'],
		['https://example.invalid/?%78-amz-%73ignature=SignedFixture&normal=%E4%B8%AD%E6%96%87&%74oken=', 'https://example.invalid/?%78-amz-%73ignature=[REDACTED]&normal=%E4%B8%AD%E6%96%87&%74oken=[REDACTED]'],
	];
	for (const [input, expected] of cases) {
		assert.equal(redactSecrets(input), expected);
		assert.equal(redactSecrets(expected), expected);
	}
});

// Independent expected vocabulary, rather than importing the implementation's
// list: a mistaken deletion from the common key pattern must fail this test.
const commonKeyFamilies = [
	['api','key'], ['access','token'], ['refresh','token'], ['auth','token'],
	['id','token'], ['client','secret'], ['secret','key'], ['private','key'], ['session','id'],
];
const expectedCommonKeys = [
	...commonKeyFamilies.flatMap(([a,b])=>[a+b,a+'_'+b,a+'-'+b]),
	'password','passwd','pwd','secret','token','authorization','credential','cookie','set-cookie',
];
const expectedUrlOnlyKeys = [
	'key','sig','signature','auth','session','code','x-amz-signature','x-amz-credential','x-amz-security-token',
];
const mixedCase = key=>[...key].map((c,i)=>i%2===0?c.toUpperCase():c).join('');
const pct = char=>'%'+char.charCodeAt(0).toString(16).padStart(2,'0');
const keyForms = key=>[
	key,mixedCase(key),pct(key[0])+key.slice(1),
	[...mixedCase(key)].map((c,i)=>i%2===0?pct(c):c).join(''),
	[...key].map(pct).join(''),
];

test('shared vocabulary preserves every established prose key alias, quoted and unquoted', () => {
	for(const key of expectedCommonKeys) {
		for(const spelling of [key,mixedCase(key)]) {
			for(const value of ['SyntheticFamilyCredential','"Synthetic Family Credential"']) {
				const input=spelling+'='+value;
				const output=redactSecrets(input);
				assert.ok(output.includes('[REDACTED]'),spelling);
				assert.ok(!output.includes('Synthetic'),spelling);
				assert.equal(redactSecrets(output),output,spelling);
			}
		}
	}
	// URL-only keys must not start masking unrelated ordinary prose.
	for(const key of ['code','key','sig','signature','session','auth']) {
		const ordinary=key+'=ExampleLabel';assert.equal(redactSecrets(ordinary),ordinary);
	}
});

test('all common and URL-only key aliases match plain, case-mixed and encoded query/fragment names', () => {
	for(const key of [...expectedCommonKeys,...expectedUrlOnlyKeys]) {
		for(const spelling of keyForms(key)) {
			const input='https://example.invalid/a%2fb?'+spelling+'=SyntheticFamilyCredential&mode=read&'+spelling+'=Encoded%26Value#'+spelling+'=FragmentValue';
			const expected='https://example.invalid/a%2fb?'+spelling+'=[REDACTED]&mode=read&'+spelling+'=[REDACTED]#'+spelling+'=[REDACTED]';
			assert.equal(redactSecrets(input),expected,spelling);
			assert.equal(redactSecrets(expected),expected,spelling);
		}
	}
});

test('near-miss URL names do not activate generic substring rules; known token names still redact', () => {
	const normal=['client_id','client-secret-name','token_type','api-key-label','not-cookie','custom-token','my-password','session_identifier','not%2dcookie','client%255Fsecret','client+secret','client_secret%ZZ'];
	for(const name of normal) {
		const input='https://example.invalid/path?'+name+"='label'&mode=read&x=1";
		assert.equal(redactSecrets(input),input,name);
		assert.equal(redactSecrets(input+'#'+name+'=label'),input+'#'+name+'=label',name);
	}
	const input='https://example.invalid/?not-cookie=label&client%2dsecret=SensitiveFixture&client_id=public';
	assert.equal(redactSecrets(input),'https://example.invalid/?not-cookie=label&client%2dsecret=[REDACTED]&client_id=public');
	assert.equal(redactSecrets('https://example.invalid/?ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789=label&mode=read'),'https://example.invalid/?[REDACTED TOKEN]=label&mode=read');
	assert.equal(redactSecrets('https://example.invalid/?redirect=https://nested.invalid/?client%2Dsecret=SensitiveFixture&mode=read'),'https://example.invalid/?redirect=https://nested.invalid/?client%2Dsecret=[REDACTED]&mode=read');
});

test('shared core redacts encoded query credentials and accepts only the original historical pair', async () => {
	const {initRepo,commitAll}=await import('./helpers.mjs');
	const {importHandoff,verifyHandoff}=await import('../lib/core.js');
	const {renderPairedMarkdown}=await import('../lib/pair.js');
	const {renderHandoffMarkdown}=await import('../lib/markdown.js');
	const dir=makeTempDir('legacy-encoded-query');
	try {
		initRepo(dir);writeFileSync(join(dir,'source.txt'),'demo');commitAll(dir);
		const secret='SyntheticQueryCredential';
		const uri='https://example.invalid/?%74oken='+secret+'&api%5Fkey='+secret+'&mode=read';
		const checked='https://example.invalid/?%74oken=[REDACTED]&api%5Fkey=[REDACTED]&mode=read';
		const safe=value=>assert.equal(JSON.stringify(value).includes(secret),false);
		const result=await exportHandoff(dir,baseExportArgs({projectGoal:uri}));
		assert.equal(result.redactionApplied,true);safe(result);
		const json=join(dir,'handoff','handoff.json'),md=join(dir,'handoff','HANDOFF.md');
		const raw=JSON.parse(readFileSync(json,'utf8'));
		assert.equal(raw.project.goal.text,checked);
		safe(raw);safe(readFileSync(md,'utf8'));
		const imported=await importHandoff(dir,{filePath:'handoff'});safe(imported);
		assert.equal(imported.untrusted,true);
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'current');
		raw.project.goal.text=uri;raw.security.redactionApplied=false;
		const rawJson=JSON.stringify(raw),originalMarkdown=renderPairedMarkdown(raw);
		writeFileSync(json,rawJson);writeFileSync(md,originalMarkdown);
		const legacy=await importHandoff(dir,{filePath:'handoff'});
		assert.equal(legacy.untrusted,true);safe(legacy);
		assert.ok(legacy.warnings.some(x=>x.includes('重新导出')));
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'unverifiable');
		assert.equal(readFileSync(json,'utf8'),rawJson);assert.equal(readFileSync(md,'utf8'),originalMarkdown);
		const sanitized=validateHandoffDocument(raw).document;
		const marker=originalMarkdown.match(/\n<!-- dsh-handoff-pair-v1: [a-f0-9]{64} -->\n$/)[0];
		const reject=async()=>{
			for(const fn of [importHandoff,verifyHandoff]) await assert.rejects(()=>fn(dir,{filePath:'handoff'}),e=>{
				assert.equal(e.code,'HANDOFF_PAIR_MISMATCH');safe(String(e));return true;
			});
		};
		// A sanitized body with either the original or sanitized digest cannot
		// authenticate the unchanged raw JSON, even though its values redact alike.
		writeFileSync(md,renderHandoffMarkdown(sanitized)+marker);await reject();
		writeFileSync(md,renderPairedMarkdown(sanitized));await reject();
		writeFileSync(md,originalMarkdown.replace(secret,'DifferentQueryFixture'));await reject();
		writeFileSync(md,originalMarkdown);writeFileSync(json,rawJson.replace(secret,'DifferentQueryFixture'));await reject();
	} finally {cleanup(dir);}
});

test('shared core accepts only exact original Schema 1.3 pairs newly redacted, never just the sanitized rendering', async () => {
	const {initRepo,commitAll}=await import('./helpers.mjs');
	const {importHandoff,verifyHandoff}=await import('../lib/core.js');
	const {renderPairedMarkdown}=await import('../lib/pair.js');
	const {renderHandoffMarkdown}=await import('../lib/markdown.js');
	const dir=makeTempDir('legacy-13-credentials');
	try {
		initRepo(dir);writeFileSync(join(dir,'source.txt'),'demo');commitAll(dir);
		const secret="Canary'Password";
		const uri='postgresql://audit:'+secret+'@localhost/db';
		const result=await exportHandoff(dir,baseExportArgs({projectGoal:uri}));
		assert.equal(result.redactionApplied,true);
		const json=join(dir,'handoff','handoff.json'), md=join(dir,'handoff','HANDOFF.md');
		for(const file of [json,md]) assert.equal(readFileSync(file,'utf8').includes(secret),false);
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'current');
		const raw=JSON.parse(readFileSync(json,'utf8'));raw.project.goal.text=uri;raw.security.redactionApplied=false;
		const originalMarkdown=renderPairedMarkdown(raw);
		const originalJson=JSON.stringify(raw);
		writeFileSync(json,originalJson);writeFileSync(md,originalMarkdown);
		const imported=await importHandoff(dir,{filePath:'handoff'});
		assert.equal(imported.untrusted,true);
		assert.equal(JSON.stringify(imported).includes(secret),false);
		assert.equal(imported.warnings.some(x=>x.includes('重新导出')),true);
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'unverifiable');
		assert.equal(readFileSync(md,'utf8'),originalMarkdown);
		assert.equal(readFileSync(json,'utf8'),originalJson);
		// Same original digest but a Markdown body that only matches after
		// redaction is not a valid historical pair.
		const marker=originalMarkdown.match(/\n<!-- dsh-handoff-pair-v1: [a-f0-9]{64} -->\n$/)[0];
		writeFileSync(md,renderHandoffMarkdown(validateHandoffDocument(raw).document)+marker);
		for(const fn of [importHandoff,verifyHandoff]) await assert.rejects(()=>fn(dir,{filePath:'handoff'}),e=>e.code==='HANDOFF_PAIR_MISMATCH');
		writeFileSync(md,originalMarkdown.replace(secret,"Different'Canary"));
		for(const fn of [importHandoff,verifyHandoff]) await assert.rejects(()=>fn(dir,{filePath:'handoff'}),e=>e.code==='HANDOFF_PAIR_MISMATCH');
		writeFileSync(md,originalMarkdown);
		writeFileSync(json,JSON.stringify({...raw,project:{...raw.project,goal:{...raw.project.goal,text:uri.replace(secret,"Different'Canary")}}}));
		for(const fn of [importHandoff,verifyHandoff]) await assert.rejects(()=>fn(dir,{filePath:'handoff'}),e=>e.code==='HANDOFF_PAIR_MISMATCH');
	} finally {cleanup(dir);}
});

test('shared core and DSH definitions hide unknown field names, parser excerpts and untrusted host exceptions', async () => {
	const {importHandoff,verifyHandoff}=await import('../lib/core.js');
	const {createCommandDefinitions}=await import('../lib/commands.js');
	const {createToolDefinitions}=await import('../lib/tool-definitions.js');
	const {publicError}=await import('../lib/errors.js');
	const dir=makeTempDir('safe-dsh-errors');
	const token='ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', arbitrary='PrivateUnrecognisedFieldName';
	const assertSafe=value=>{
		const text=typeof value==='string'?value:JSON.stringify(value);
		assert.equal(text.includes(token),false);
		assert.equal(text.includes(arbitrary),false);
		assert.equal(text.includes(token.slice(0,10)),false);
		assert.equal(text.includes(arbitrary.slice(0,10)),false);
	};
	const signal=new AbortController().signal, agent={};
	const ctx={get:name=>name==='workingDirectory'?{ensure:async()=>dir}:undefined};
	const tools=new Map(createToolDefinitions(ctx).map(x=>[x.name,x]));
	const cmds=new Map(createCommandDefinitions(ctx).map(x=>[x.name,x]));
	const rejectSafe=(code,location)=>e=>{assert.equal(e.code,code);assertSafe(e.message);if(location)assert.match(e.message,location);return true;};
	try {
		await exportHandoff(dir,baseExportArgs());
		const json=join(dir,'handoff','handoff.json'), original=JSON.parse(readFileSync(json,'utf8'));
		for(const key of [token,arbitrary,'__proto__','constructor','prototype']){
			const bad=JSON.parse(JSON.stringify(original));Object.defineProperty(bad.project.goal,key,{value:'x',enumerable:true});
			writeFileSync(json,JSON.stringify(bad));
			for(const [op,fn] of [['import',importHandoff],['verify',verifyHandoff]]){
				await assert.rejects(()=>fn(dir,{filePath:'handoff'}),rejectSafe('INVALID_HANDOFF',/project\.goal/));
				await assert.rejects(()=>tools.get('handoff_'+op).execute({filePath:'handoff'},{agent,signal}),rejectSafe('INVALID_HANDOFF',/project\.goal/));
				const result=await cmds.get('handoff-'+op).handler({agent,signal,rawInput:'handoff'});
				assert.equal(result.kind,'error');assert.match(result.text,/INVALID_HANDOFF.*|project\.goal/);assertSafe(result.text);
			}
			const badArgs=JSON.parse(JSON.stringify({projectGoal:'ok'}));Object.defineProperty(badArgs,key,{value:'x',enumerable:true});
			await assert.rejects(()=>exportHandoff(dir,badArgs),rejectSafe('INVALID_ARGUMENT',/未知字段/));
			await assert.rejects(()=>tools.get('handoff_export').execute(badArgs,{agent,signal}),rejectSafe('INVALID_ARGUMENT',/未知字段/));
			const cmd=await cmds.get('handoff-export').handler({agent,signal,rawInput:JSON.stringify(badArgs)});
			assert.equal(cmd.kind,'error');assert.match(cmd.text,/INVALID_ARGUMENT/);assertSafe(cmd.text);
		}
		for(const rawInput of [token,arbitrary,'"'+token+'"}','{"projectGoal":"ok"}'+arbitrary]){
			const result=await cmds.get('handoff-export').handler({agent,signal,rawInput});
			assert.equal(result.kind,'error');assert.match(result.text,/INVALID_JSON/);assertSafe(result.text);
			writeFileSync(json,rawInput);
			for(const op of ['import','verify']){
				await assert.rejects(()=>tools.get('handoff_'+op).execute({filePath:'handoff'},{agent,signal}),rejectSafe('INVALID_JSON'));
				const result=await cmds.get('handoff-'+op).handler({agent,signal,rawInput:'handoff'});
				assert.equal(result.kind,'error');assert.match(result.text,/INVALID_JSON/);assertSafe(result.text);
			}
		}
		const brokenCtx={get:name=>name==='workingDirectory'?{ensure:async()=>{throw new Error(arbitrary+' '+token);}}:undefined};
		for(const tool of createToolDefinitions(brokenCtx)) await assert.rejects(()=>tool.execute({}, {agent,signal}),rejectSafe('OPERATION_FAILED'));
		for(const cmd of createCommandDefinitions(brokenCtx)){
			const result=await cmd.handler({agent,signal,rawInput:cmd.name==='handoff-export'?'{"projectGoal":"test"}':cmd.name==='handoff-checkpoint'?'{"action":"status"}':cmd.name==='handoff-manifest'?'{"action":"capture","selectedFiles":["a.txt"]}':'handoff'});
			assert.equal(result.kind,'error');assert.match(result.text,/OPERATION_FAILED/);assertSafe(result.text);
		}
		assertSafe(publicError(new SyntaxError(arbitrary)));
		const foreign=publicError(new HandoffError('FOREIGN_UNKNOWN_PRIVATE_VALUE',arbitrary));
		assert.equal(foreign.code,'OPERATION_FAILED');assertSafe(foreign);
		const {safeToolError}=await import('../lib/errors.js');
		assert.match(safeToolError(new HandoffError('INVALID_ARGUMENT','password: '+token)).message,/\(INVALID_ARGUMENT\)$/);

	} finally {cleanup(dir);}
});

test('newly recognized URI credentials in an ignored legacy legend also prevent a current verdict', async () => {
	const {initRepo,commitAll}=await import('./helpers.mjs');
	const {importHandoff,verifyHandoff}=await import('../lib/core.js');
	const {renderPairedMarkdown}=await import('../lib/pair.js');
	const dir=makeTempDir('legacy-legend-secret');
	try {
		initRepo(dir);writeFileSync(join(dir,'source.txt'),'demo');commitAll(dir);
		await exportHandoff(dir,baseExportArgs());
		const json=join(dir,'handoff','handoff.json'),md=join(dir,'handoff','HANDOFF.md');
		const doc=JSON.parse(readFileSync(json,'utf8')),secret="OnlyLegend'Canary";
		doc.verificationLegend.stated='postgresql://audit:'+secret+'@localhost/db';
		writeFileSync(json,JSON.stringify(doc));writeFileSync(md,renderPairedMarkdown(doc));
		const imported=await importHandoff(dir,{filePath:'handoff'});
		assert.equal(JSON.stringify(imported).includes(secret),false);
		assert.ok(imported.warnings.some(x=>x.includes('脱敏')));
		assert.equal((await verifyHandoff(dir,{filePath:'handoff'})).verdict,'unverifiable');
	}finally{cleanup(dir);}
});

test('future DSH missing registration or lifecycle service fails closed before registration', () => {
	let registrations = 0;
	const register = () => { ++registrations; return () => {}; };
	for (const ctx of [{}, {tools: null, effect() {}}, {tools: {}, effect() {}}, {tools: {register}}]) {
		assert.throws(() => apply(ctx), /incompatible DSH tools\/lifecycle service/);
	}
	assert.equal(registrations, 0);
});

test('future DSH registration failure rolls back existing tools and disables dangling callbacks', async () => {
	for (const missingDisposer of [true, false]) {
		const registered = new Map();
		const leaked = [];
		const ctx = {
			tools: { register(definition) {
				if (registered.size === 1 && !missingDisposer) throw Error('synthetic internal host error');
				registered.set(definition.name, definition);
				leaked.push(definition);
				if (registered.size === 2) return undefined;
				return () => registered.delete(definition.name);
			}},
			effect(callback) { return callback(); },
		};
		assert.throws(() => apply(ctx), /incompatible DSH tool registration/);
		assert.equal(registered.has('handoff_export'), false);
		for (const definition of leaked) {
			await assert.rejects(() => definition.execute({projectGoal:'must not run'}, {agent:{}}),
				error => error instanceof HandoffError && error.code === 'OPERATION_FAILED');
		}
	}
});

test('DSH unload disables retained tool callbacks and missing workspace fails closed', async () => {
	const tools = new Map();
	let dispose;
	apply({
		tools: {register(definition) {
			tools.set(definition.name, definition);
			return () => tools.delete(definition.name);
		}},
		effect(callback) { dispose = callback(); },
	});
	assert.equal(tools.size, 5);
	const execute = tools.get('handoff_export').execute;
	await assert.rejects(() => execute({projectGoal:'must not run'}, {agent:{}}),
		error => error instanceof HandoffError && error.code === 'WORKSPACE_UNAVAILABLE');
	dispose();
	assert.equal(tools.size, 0);
	await assert.rejects(() => execute({projectGoal:'must not run'}, {agent:{}}),
		error => error instanceof HandoffError && error.code === 'OPERATION_FAILED');
});

test('future DSH lifecycle activation throwing after the setup callback disables registrations', async () => {
	const registered = new Map();
	let leaked;
	assert.throws(() => apply({
		tools: {register(definition) {
			registered.set(definition.name, definition);
			if (definition.name === 'handoff_export') leaked = definition;
			return () => registered.delete(definition.name);
		}},
		effect(callback) { callback(); throw Error('unexpected future host activation failure'); },
	}), /incompatible DSH tool registration\/lifecycle/);
	assert.equal(registered.size, 0);
	await assert.rejects(() => leaked.execute({projectGoal:'must not run'}, {agent:{}}),
		error => error instanceof HandoffError && error.code === 'OPERATION_FAILED');
});
