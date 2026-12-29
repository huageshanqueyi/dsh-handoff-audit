import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, link, truncate } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { captureWorkspaceManifest, verifyWorkspaceManifest, validateWorkspaceManifest, MAX_MANIFEST_FILES, MAX_MANIFEST_FILE_BYTES, MAX_MANIFEST_TOTAL_BYTES } from '../lib/workspace-manifest.js';

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), 'handoff-manifest-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'root');
  const other = join(base, 'other');
  await Promise.all([mkdir(root), mkdir(other)]);
  return { root, other };
}
const hash = text => createHash('sha256').update('workspace-manifest:file:v1\0').update(text).digest('hex');

test('explicit subset is deterministic and portable, changed selected bytes become stale', async t => {
  const { root, other } = await setup(t);
  for (const folder of [root, other]) {
    await mkdir(join(folder, 'src'));
    await writeFile(join(folder, 'src', 'a.js'), 'selected raw contents\n');
    await writeFile(join(folder, 'z.txt'), '');
  }
  await writeFile(join(root, 'unselected.txt'), 'unselected data');
  const manifest = await captureWorkspaceManifest(root, ['z.txt', 'src/a.js']);
  assert.deepEqual(manifest, { version: 1, algorithm: 'sha256', scope: 'explicit-files', files: [
    { path: 'src/a.js', state: 'hashed', sha256: hash('selected raw contents\n') },
    { path: 'z.txt', state: 'hashed', sha256: hash('') },
  ] });
  const json = JSON.stringify(manifest);
  assert.ok(!json.includes(root) && !json.includes('selected raw contents') && !json.includes('unselected'));
  assert.deepEqual(validateWorkspaceManifest(JSON.parse(json)), manifest);
  assert.deepEqual(await verifyWorkspaceManifest(other, manifest, ['src/a.js', 'z.txt']), { verdict: 'current', scope: 'explicit-files', matched: 2, stale: 0, unavailable: 0 });
  // Whole-workspace identity is deliberately NOT verified.
  await writeFile(join(other, 'not-selected'), 'different unselected bytes');
  assert.equal((await verifyWorkspaceManifest(other, manifest, ['z.txt', 'src/a.js'])).verdict, 'current');
  await writeFile(join(other, 'src', 'a.js'), 'changed');
  assert.deepEqual(await verifyWorkspaceManifest(other, manifest, ['z.txt', 'src/a.js']), { verdict: 'stale', scope: 'explicit-files', matched: 1, stale: 1, unavailable: 0 });
  await rm(join(other, 'src', 'a.js'));
  assert.equal((await verifyWorkspaceManifest(other, manifest, ['z.txt', 'src/a.js'])).verdict, 'stale');
  await rm(join(other, 'src'), { recursive: true });
  assert.equal((await verifyWorkspaceManifest(other, manifest, ['z.txt', 'src/a.js'])).verdict, 'stale');
});

test('selection is mandatory, safe relative and case alias unique before any filesystem operation', async t => {
  const { root } = await setup(t);
  const invalid = [null, [], [''], ['.'], ['../other/file'], ['src/../file'], ['/etc/passwd'], ['C:/path'], ['C:relative'], ['\\server\\file'], ['src\\file'], ['x//y'], ['.env'], ['src/.git/config'], ['credentials.json'], ['my-api-key.txt'], ['file.pem'], ['name:stream'], ['dir/nul.txt'], ['dir/CON .txt'], ['xiumi.json'], ['local-key.txt'], ['auth.json'], ['a/'.repeat(65)+'f'], ['foo.'], ['file\nname'], ['a', 'A'], ['a', 'a'], ['a'.repeat(256)], Array.from({ length: MAX_MANIFEST_FILES + 1 }, (_, i) => `f${i}`)];
  for (const value of invalid) {
    await assert.rejects(captureWorkspaceManifest(root, value), error => error.code === 'INVALID_ARGUMENT' && !error.message.includes(root));
  }
  // Invalid input is rejected even if the root cannot be resolved.
  await assert.rejects(captureWorkspaceManifest(join(root, 'missing-root'), ['../outside']), error => error.code === 'INVALID_ARGUMENT');
});

test('validation never permits untrusted path selection or extra raw content fields', async t => {
  const { root } = await setup(t);
  await writeFile(join(root, 'a'), 'file');
  const manifest = await captureWorkspaceManifest(root, ['a']);
  for (const selected of [[], ['b'], ['a', 'b']]) {
    await assert.rejects(verifyWorkspaceManifest(root, manifest, selected), error => error.code === 'INVALID_ARGUMENT');
  }
  for (const invalid of [
    { ...manifest, version: 2 }, { ...manifest, files: [] },
    { ...manifest, files: [{ path: '../bad', state:'hashed', sha256: hash('x') }] },
    { ...manifest, files: [{ path: '.ssh/id_ed25519', state:'hashed', sha256: hash('x') }] },
    { ...manifest, files: [{ path: 'a', state:'hashed', sha256: hash('x'), content: 'CANARY' }] },
    { ...manifest, files: [{ path: 'a', state:'missing', sha256: hash('x') }] },
    { ...manifest, files: [{ path: 'a', state:'hashed', sha256: 'CANARY' }] },
    { ...manifest, files: [{ ...manifest.files[0] }, { ...manifest.files[0], path: 'A' }] },
  ]) {
    await assert.rejects(verifyWorkspaceManifest(root, invalid, ['a']), error => error.code === 'INVALID_HANDOFF' && !error.message.includes('CANARY'));
  }
});

test('directories and unavailable/missing baselines never produce a current result', async t => {
  const { root } = await setup(t);
  await mkdir(join(root, 'dir'));
  const manifest = await captureWorkspaceManifest(root, ['dir', 'missing']);
  assert.deepEqual(manifest.files, [
    { path:'dir', state:'unavailable', sha256:null },
    { path:'missing', state:'missing', sha256:null },
  ]);
  assert.deepEqual(await verifyWorkspaceManifest(root, manifest, ['missing', 'dir']), { verdict:'unverifiable', scope:'explicit-files', matched:0, stale:0, unavailable:2 });
});

test('nested symlinks/junctions and hardlinks are refused rather than fingerprinted', async t => {
  const { root, other } = await setup(t);
  await writeFile(join(other, 'victim.txt'), 'outside canary');
  await symlink(other, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await link(join(other, 'victim.txt'), join(root, 'hard.txt'));
  const selected = ['hard.txt', 'linked/victim.txt'];
  if (process.platform !== 'win32') {
    await symlink(join(other, 'victim.txt'), join(root, 'symbolic.txt'));
    selected.push('symbolic.txt');
  }
  const manifest = await captureWorkspaceManifest(root, selected);
  assert.ok(manifest.files.every(file => file.state === 'unavailable' && file.sha256 === null));
  assert.equal(await readFile(join(other, 'victim.txt'), 'utf8'), 'outside canary');
  const clean = { ...manifest, files: manifest.files.map(file => ({ ...file, state:'hashed', sha256:hash('outside canary') })) };
  assert.equal((await verifyWorkspaceManifest(root, clean, selected)).verdict, 'unverifiable');
});

test('per-file and total byte bounds preserve fail-closed results', async t => {
  const { root } = await setup(t);
  await writeFile(join(root, 'oversized'), '');
  await truncate(join(root, 'oversized'), MAX_MANIFEST_FILE_BYTES + 1);
  const files = [];
  for (let i = 0; i < MAX_MANIFEST_TOTAL_BYTES / MAX_MANIFEST_FILE_BYTES + 1; i++) {
    const name = `f${i}`;
    await writeFile(join(root, name), '');
    await truncate(join(root, name), MAX_MANIFEST_FILE_BYTES);
    files.push(name);
  }
  const manifest = await captureWorkspaceManifest(root, [...files, 'oversized']);
  assert.equal(manifest.files.filter(file => file.state === 'hashed').length, files.length - 1);
  assert.equal(manifest.files.find(file => file.path === 'oversized').state, 'unavailable');
  assert.equal((await verifyWorkspaceManifest(root, manifest, [...files, 'oversized'])).verdict, 'unverifiable');
});

test('cancelled operation propagates cancellation rather than marking Current', async t => {
  const { root } = await setup(t);
  await writeFile(join(root, 'a'), 'file');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(captureWorkspaceManifest(root, ['a'], controller.signal), error => error.name === 'AbortError');
});
