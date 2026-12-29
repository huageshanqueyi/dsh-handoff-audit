/**
 * Real isolated-profile integration test.
 *
 * Usage:
 *   npm pack --pack-destination <dir>
 *   node test/dsh-profile-smoke.mjs <dshPrefix> <tarball>
 *
 * It installs the tarball with the real `dsh plugin --profile ... add`
 * command, boots the profile, calls all three tools, removes the plugin with
 * the real CLI, boots again and verifies that the tools are gone.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, commitAll, initRepo, makeTempDir, projectRoot } from './helpers.mjs';

const [rawPrefix, rawTarball] = process.argv.slice(2);
assert.ok(rawPrefix && rawTarball, 'Usage: node test/dsh-profile-smoke.mjs <dshPrefix> <tarball>');
const prefix = resolve(rawPrefix);
const tarball = resolve(rawTarball);
const dshCli = join(prefix, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const childScript = fileURLToPath(new URL('./dsh-profile-boot-child.mjs', import.meta.url));
// DSH_HOME is disposable: test the actual Web profile used in the install guide.
const profileName = 'web';
const tempRoot = makeTempDir('profile');
const home = join(tempRoot, 'home');
const workspace = join(tempRoot, 'workspace');
mkdirSync(workspace, { recursive: true });

initRepo(workspace, 'main');
writeFileSync(join(workspace, 'src file.txt'), 'line 1\r\n');
commitAll(workspace, 'profile smoke initial');
writeFileSync(join(workspace, 'src file.txt'), 'line 1\r\nline 2\r\n');
writeFileSync(join(workspace, '中文 文件.txt'), '未跟踪\r\n');

const env = {
	...process.env,
	DSH_HOME: home,
	DSH_TELEMETRY_DISABLED: '1',
	npm_config_store_dir: join(tempRoot, 'pnpm-store'),
};
// Ensure a locally installed pnpm (if the caller set PNPM_BIN) is found.
if (process.env.PNPM_BIN) {
	const pnpmDir = resolve(process.env.PNPM_BIN, '..');
	env.PATH = `${pnpmDir}${process.platform === 'win32' ? ';' : ':'}${env.PATH ?? ''}`;
}

function runCli(args) {
	const result = spawnSync(process.execPath, [dshCli, ...args], {
		cwd: projectRoot,
		env,
		encoding: 'utf8',
		timeout: 180_000,
		windowsHide: true,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(
			`dsh ${args.join(' ')} failed (exit ${String(result.status)}):\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
		);
	}
	return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function runBootChild(phase) {
	const result = spawnSync(process.execPath, [childScript, prefix, profileName, workspace, phase], {
		cwd: workspace,
		env: { ...env, DSH_HOME: home },
		encoding: 'utf8',
		timeout: 120_000,
		windowsHide: true,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(
			`profile boot child (${phase}) failed (exit ${String(result.status)}):\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
		);
	}
	const line = `${result.stdout ?? ''}`.split(/\r?\n/).reverse().find((entry) => entry.startsWith('HANDOFF_PROFILE_RESULT='));
	assert.ok(line, `profile boot child (${phase}) did not emit a result line:\n${result.stdout ?? ''}\n${result.stderr ?? ''}`);
	return JSON.parse(line.slice('HANDOFF_PROFILE_RESULT='.length));
}

const profileDir = join(home, 'profiles', profileName);
let installed = false;
try {
	const addOutput = runCli(['plugin', '--profile', profileName, 'add', tarball]);
	installed = true;
	assert.match(addOutput, /dsh-handoff-audit/);
	const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
	assert.ok(manifest.dependencies?.['dsh-handoff-audit'], 'package.json records the installed dependency');
	assert.ok(manifest.dsh?.profile?.bundles?.includes('dsh-handoff-audit'), 'plugin bundle is selected in the profile');
	const installedManifest = JSON.parse(readFileSync(join(profileDir, 'node_modules', 'dsh-handoff-audit', 'package.json'), 'utf8'));
	const expectedManifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
	assert.equal(installedManifest.version, expectedManifest.version, 'installed package must be the candidate, not a registry fallback');
	assert.equal(installedManifest.engines?.dsh, expectedManifest.engines?.dsh, 'installed package preserves exact compatibility range');


	const dumpBefore = runCli(['--profile', profileName, '--dump-config']);
	assert.ok(dumpBefore.includes('name: dsh-handoff-audit'), 'composed config includes the plugin row');

	const exported = runBootChild('export');
	assert.deepEqual(exported.tools.sort(), ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify']);
	assert.equal(exported.exported, 'handoff/handoff.json');
	const continued = runBootChild('continue');
	assert.deepEqual(continued.tools.sort(), ['handoff_checkpoint', 'handoff_export', 'handoff_import', 'handoff_manifest', 'handoff_verify']);
	assert.equal(continued.imported, 'handoff/handoff.json');
	assert.equal(continued.verdictBefore, 'current');
	assert.equal(continued.verdictAfter, 'stale');
	assert.equal(continued.continued, true);
	assert.match(readFileSync(join(workspace, 'continued.txt'), 'utf8'), /continued by Agent B/);
	const exportedDoc = JSON.parse(readFileSync(join(workspace, 'handoff', 'handoff.json'), 'utf8'));
	assert.equal(exportedDoc.schemaVersion, '1.3');

	const removeOutput = runCli(['plugin', '--profile', profileName, 'remove', 'dsh-handoff-audit']);
	installed = false;
	assert.match(removeOutput, /dsh-handoff-audit/);
	const manifestAfter = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
	assert.equal(manifestAfter.dependencies?.['dsh-handoff-audit'], undefined, 'dependency removed from profile');
	assert.equal(manifestAfter.dsh?.profile?.bundles?.includes('dsh-handoff-audit'), false, 'bundle deselected on removal');
	const dumpAfter = runCli(['--profile', profileName, '--dump-config']);
	assert.equal(dumpAfter.includes('name: dsh-handoff-audit'), false, 'composed config no longer includes the plugin');

	const absent = runBootChild('absent');
	assert.deepEqual(absent, { phase: 'absent', tools: [] });
} finally {
	if (installed) {
		try {
			runCli(['plugin', '--profile', profileName, 'remove', 'dsh-handoff-audit']);
		} catch {
			// Preserve the original test failure.
		}
	}
	cleanup(tempRoot);
}

console.log('Real DSH isolated profile: CLI install, Agent A export boot, Agent B import/verify/continue boot, CLI uninstall and absence check passed.');
