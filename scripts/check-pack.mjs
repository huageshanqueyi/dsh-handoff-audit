/**
 * Verify the npm pack tarball contains every runtime/display asset and no
 * tests, temporary files, dependencies or credential-like files.
 *
 * Usage: node scripts/check-pack.mjs <tarball>
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';

const tarball = process.argv[2];
assert.ok(tarball, 'Usage: node scripts/check-pack.mjs <tarball>');
// GNU tar (including Git for Windows) interprets drive-letter paths as
// remote archives. Use the archive directory as cwd and a relative filename.
const absolute = resolve(tarball);
const output = execFileSync('tar', ['-tzf', `./${basename(absolute)}`], {
	cwd: dirname(absolute),
	encoding: 'utf8',
});
const entries = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
assert.ok(entries.length > 0, 'tarball is empty');

const required = [
	'package/package.json',
	'package/lib/index.js',
	'package/lib/index.d.ts',
	'package/lib/core.js',
	'package/lib/core.d.ts',
	'package/lib/cli.js',
	'package/lib/mcp.js',
	'package/lib/adapter.js',
	'package/lib/checkpoint.js',
	'package/lib/workspace-manifest.js',
	'package/lib/manifest-operation.js',
	'package/docs/CHECKPOINTS.md',
	'package/lib/tool-spec.js',
	'package/skills/handoff-audit/SKILL.md',
	'package/docs/INSTALL-DSH.md',
	'package/docs/INSTALL-CODEX.md',
	'package/docs/INSTALL-ANTIGRAVITY.md',
	'package/docs/CROSS-AGENT.md',
	'package/examples/codex-mcp.toml',
	'package/examples/antigravity-mcp.json',
	'package/examples/export-args.json',
	'package/lib/fingerprint.js',
	'package/lib/fingerprint.d.ts',
	'package/lib/pair.js',
	'package/lib/pair.d.ts',
	'package/cordis.patch.yml',
	'package/icon.svg',
	'package/locale/zh.json',
	'package/locale/en.json',
	'package/locale/ja.json',
	'package/docs/DETAIL.md',
	'package/docs/DETAIL.zh.md',
	'package/docs/DETAIL.ja.md',
	'package/docs/USAGE.md',
	'package/docs/USAGE.zh.md',
	'package/docs/USAGE.ja.md',
	'package/examples/handoff.json',
	'package/examples/HANDOFF.md',
	'package/README.md',
	'package/README.en.md',
	'package/README.ja.md',
	'package/CHANGELOG.md',
	'package/LICENSE',
];
for (const file of required) {
	assert.ok(entries.includes(file), `missing required packed file: ${file}`);
}

const allowedExact = new Set([
	'package/package.json',
	'package/cordis.patch.yml',
	'package/icon.svg',
	'package/README.md',
	'package/README.en.md',
	'package/README.ja.md',
	'package/CHANGELOG.md',
	'package/LICENSE',
]);
const allowedPrefixes = [
	'package/lib/',
	'package/locale/',
	'package/docs/',
	'package/examples/',
	'package/skills/',
];
const forbidden = [
	/(^|\/)node_modules\//,
	/(^|\/)test\//,
	/(^|\/)scripts\//,
	/(^|\/)\.git\//,
	/(^|\/)\.github\//,
	/(^|\/)\.scratch\//,
	/(^|\/)\.tmp-/,
	/(^|\/)\.env(?:\.|$)/,
	/(^|\/)id_rsa(?:\.|$)/,
	/\.log$/,
	/\.tgz$/,
	/\.tmp$/,
	/\.DS_Store$/,
	/Thumbs\.db$/,
];
for (const entry of entries) {
	for (const pattern of forbidden) {
		assert.equal(pattern.test(entry), false, `forbidden packed entry: ${entry}`);
	}
	const allowed = allowedExact.has(entry) || allowedPrefixes.some((prefix) => entry.startsWith(prefix));
	assert.ok(allowed, `unexpected packed entry: ${entry}`);
}
console.log(`Pack check passed: ${entries.length} files, all required assets present, no tests/temp/secret files.`);
