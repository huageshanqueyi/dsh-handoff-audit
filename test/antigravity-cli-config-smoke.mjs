/** Real local Antigravity CLI configuration smoke, no account or model turn.
 * Run with a verified agy executable and the installed package CLI entry:
 * node test/antigravity-cli-config-smoke.mjs /absolute/agy /absolute/installed/lib/cli.js
 * This verifies registration/discovery/removal, not model-native MCP invocation.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [agyArg, entryArg] = process.argv.slice(2);
assert.ok(agyArg && entryArg, 'Supply actual Antigravity CLI executable and handoff-audit CLI entry.');
const agy = resolve(agyArg), entry = resolve(entryArg);
assert.ok(existsSync(agy) && existsSync(entry));
const root = realpathSync(mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'handoff-agy-config-')));
const workspace = join(root, 'project 中文'), home = join(root, 'home');
const configHome = join(home, '.config'), server = 'handoff_audit_test';
mkdirSync(workspace); mkdirSync(configHome, {recursive:true});
// No ambient account, proxy or API credentials. No actual user config changes.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  ['PATH','LANG','LC_ALL','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','COMSPEC'].includes(key)));
Object.assign(env, {HOME:home, USERPROFILE:home, XDG_CONFIG_HOME:configHome,
  APPDATA:join(home,'AppData','Roaming'), LOCALAPPDATA:join(home,'AppData','Local')});
const run = args => execFileSync(agy,args,{cwd:workspace,env,encoding:'utf8',timeout:60_000,windowsHide:true});
try {
  const version=run(['--version']).trim();
  assert.ok(version);
  assert.match(run(['mcp','list']), /No MCP servers configured/i);
  const args=[entry,'mcp','--workspace',workspace];
  run(['mcp','add',server,'--',process.execPath,...args]);
  const config=JSON.parse(readFileSync(join(home,'.gemini','config','mcp_config.json'),'utf8'));
  assert.equal(config.mcpServers[server].command,process.execPath);
  assert.deepEqual(config.mcpServers[server].args,args);
  assert.match(run(['mcp','list']), /handoff_audit_test/);
  run(['mcp','remove',server]);
  assert.match(run(['mcp','list']), /No MCP servers configured/i);
  console.log(`Actual Antigravity CLI ${version}: isolated stdio config add/list/remove and exact argument preservation PASS (no model/native tool call).`);
} finally { rmSync(root,{recursive:true,force:true}); }
