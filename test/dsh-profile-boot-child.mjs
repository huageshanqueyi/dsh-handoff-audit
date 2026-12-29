/**
 * Child process used by test/dsh-profile-smoke.mjs: boots one real DSH
 * profile from an isolated DSH_HOME and exercises (or checks the absence of)
 * the installed handoff tools through the Host tool pipeline.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseExportArgs } from './helpers.mjs';

const [rawPrefix, profile, workspace, phase] = process.argv.slice(2);
assert.ok(rawPrefix && profile && workspace && ['export', 'continue', 'absent'].includes(phase), 'invalid child arguments');
const prefix = resolve(rawPrefix);
const workspaceDirectory = resolve(workspace);
const fromDsh = createRequire(resolve(prefix, 'node_modules/@deepseek-ai/dsh/package.json'));
const load = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);

process.chdir(workspaceDirectory);
const [{ runProfile }, { loadLayeredEnv }] = await Promise.all([
	load('@deepseek-ai/dsh/profile-boot'),
	load('@deepseek-ai/dsh-app-boot'),
]);
const environment = loadLayeredEnv('dsh');
let ctx;
let payload;
try {
	// Keep the disposable Web host on loopback and avoid cross-job port collisions.
	const args = profile === 'web' ? ['--host', '127.0.0.1', '--port', '0', '--no-open'] : [];
	const booted = await runProfile({ environment, profile, patchFiles: [], args });
	ctx = booted.ctx;
	const toolNames = ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify'];
	const present = toolNames.filter((name) => ctx.tools?.get(name) !== undefined);
	if (phase === 'absent') {
		assert.deepEqual(present, [], 'uninstalled plugin must not register any handoff tool');
		payload = { phase, tools: present };
	} else {
		assert.deepEqual(present.sort(), [...toolNames].sort(), 'installed plugin tools are visible in the profile');
		let callId = 0;
		const callTool = async (name, args) => {
			const batch = await ctx.tools.execute({
				calls: [{ type: 'tool-call', id: `profile-call-${++callId}`, name, arguments: JSON.stringify(args) }],
				signal: AbortSignal.timeout(30_000),
			});
			assert.equal(batch.results.length, 1);
			return batch.results[0].result;
		};
		const textOf = (result) => result.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');

		if (phase === 'export') {
			// Agent A (independent DSH session/process): export a handoff.
			const exported = await callTool('handoff_export', baseExportArgs({
				outputDir: 'handoff',
				projectGoal: '完成真实隔离 profile 的跨会话交接并继续下一步',
				completed: [{ summary: '准备模拟项目与隔离 profile', verification: 'stated' }],
				tests: [{ command: 'node --version', result: 'passed', exitCode: 0, verification: 'stated' }],
				constraints: ['不要覆盖已有交接文件', '继续前先运行 handoff_verify'],
				nextSteps: [{ task: '根据交接上下文创建 continued.txt', acceptanceCriteria: ['continued.txt 存在且包含继续标记'] }],
			}));
			assert.equal(exported.isError, false, textOf(exported));
			assert.equal(exported.value.ok, true);
			assert.equal(exported.value.gitVerification, 'verified');
			assert.ok(readFileSync(join(workspaceDirectory, 'handoff', 'handoff.json'), 'utf8').includes('"schemaVersion": "1.3"'));
			payload = {
				phase,
				tools: present,
				exported: exported.value.jsonPath,
				message: textOf(exported).split('\n')[0],
			};
		} else {
			// Agent B (a separate DSH process, no shared conversation state):
			// import the handoff, verify the workspace, then continue the task.
			const imported = await callTool('handoff_import', { filePath: 'handoff/handoff.json' });
			assert.equal(imported.isError, false, textOf(imported));
			assert.equal(imported.value.untrusted, true);
			assert.match(imported.value.context, /不可信数据/);
			assert.match(imported.value.context, /完成真实隔离 profile 的跨会话交接并继续下一步/);
			assert.match(imported.value.context, /不要覆盖已有交接文件/);
			assert.match(imported.value.context, /根据交接上下文创建 continued\.txt/);

			const before = await callTool('handoff_verify', { filePath: 'handoff/handoff.json' });
			assert.equal(before.isError, false, textOf(before));
			assert.equal(before.value.verdict, 'current', JSON.stringify(before.value.staleReasons));
			assert.ok(before.value.warnings.some((warning) => warning.includes('未提交改动')));

			// Perform the next step described by the imported handoff.
			assert.ok(imported.value.context.includes('continued.txt'), 'next step is present in imported context');
			writeFileSync(join(workspaceDirectory, 'continued.txt'), 'continued by Agent B from handoff context\r\n');

			const after = await callTool('handoff_verify', { filePath: 'handoff/handoff.json' });
			assert.equal(after.isError, false, textOf(after));
			assert.equal(after.value.verdict, 'stale', 'continuing the task changes the workspace after the handoff snapshot');
			assert.equal(after.value.checks.find((check) => check.id === 'workingTree').status, 'failed');
			assert.ok(after.value.warnings.some((warning) => warning.includes('未提交改动')));

			payload = {
				phase,
				tools: present,
				imported: imported.value.sourcePath,
				verdictBefore: before.value.verdict,
				verdictAfter: after.value.verdict,
				continued: true,
			};
		}
	}
} finally {
	if (ctx !== undefined) {
		// The present phase can dispose cleanly; some base-only compositions on
		// Windows keep a service alive during teardown, so never let teardown
		// block this short-lived verification process from reporting its result.
		await Promise.race([
			ctx.fiber.dispose().catch(() => undefined),
			new Promise((resolvePromise) => setTimeout(resolvePromise, 1500)),
		]);
	}
}
process.stdout.write(`\nHANDOFF_PROFILE_RESULT=${JSON.stringify(payload)}\n`, () => process.exit(0));
