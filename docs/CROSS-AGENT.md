# 跨 Agent 双向交接 / Cross-agent handoff

Same core, same Schema 1.2 (read 1.0/1.1), same pair. DSH uses native tools; Codex and Antigravity use MCP or CLI. No conversation migration or cloud sync.

| Surface | Export | Import | Verify |
| --- | --- | --- | --- |
| DSH / MCP | handoff_export | handoff_import | handoff_verify |
| CLI | handoff-audit export | handoff-audit import | handoff-audit verify |

## Prerequisites

Install a trusted 0.2.0 local package, open matching repository-relative workspaces, and configure the recipient's server with an explicit absolute local project root. Install the shared Skill before taking a snapshot. Pair integrity is not a signature; claims and sourceAgent are caller-reported. Transfer both files manually (and the actual relevant code state via your own authorized workflow). Don't commit the handoff pair inadvertently; you can agree on a dedicated ignored handoff directory first. Relative identity is not proof that two repositories are the same owner.

## Example: Codex → Antigravity → DSH → Codex

1. Codex calls `handoff_export` using [export-args.json](../examples/export-args.json) as a parameter example, with real task data and sourceAgent Codex. Or send that UTF-8 JSON via CLI stdin.
2. Antigravity calls `handoff_import` and `handoff_verify` with `{"filePath":"handoff/handoff.json"}`. A successful import is not verification. If current, continue only within user authorization; otherwise reconcile state and re-verify before editing.
3. When handing back, Antigravity calls export with updated evidence, sourceAgent Antigravity, and the same outputDir. Existing files require explicit user consent to overwrite (or use a new directory). DSH receives using its native import and verify tools. After authorized edits DSH exports an updated pair with sourceAgent DSH.
4. Codex imports and verifies the new pair. If source code changed before the new export, the earlier pair becomes stale; re-export records the new state.

DSH → Codex → DSH and Antigravity → Codex → Antigravity use identical receive/send steps. Re-exporting into the same directory avoids older handoff files appearing in the new Git snapshot. If using multiple directories, account for other untracked files.

CLI example (POSIX, using actual absolute project directory):

```sh
handoff-audit export --workspace "/absolute/project" < /tmp/export-args.json
handoff-audit import --workspace "/absolute/project" --file handoff/handoff.json
handoff-audit verify --workspace "/absolute/project" --file handoff/handoff.json
```

PowerShell 7: `Get-Content -Raw -Encoding UTF8 C:/Temp/export-args.json | handoff-audit export --workspace "C:/Projects/my project"`. Set $OutputEncoding to UTF-8 if required. Input JSON stays outside the workspace or is deliberately ignored. Exit status 0/current, 2/stale, 3/unverifiable, 1/error. MCP reports isError and structured verdict; no shell execution. The same schema and input names are shared with DSH; [full argument reference](USAGE.md).

## Security and test scope

- Local stdio only; protocol stdout separated from diagnostic stderr. Explicit absolute startup root, relative-only file arguments, no model-controlled root, one audit at a time, bounded input. Existing core safeguards remain in effect. No automatic commits/push/publish.
- The server is not an OS sandbox: trusted install, Node binary, PATH, OS permissions and stable directory tree are required. Concurrent malicious filesystem changes can race path checks; do not run on an actively adversarial filesystem. MCP host may send tool results to its cloud model; the service itself makes no outbound calls.
- SDK protocol integration exercises real independent child processes, all three directions, tampering, root replacement, traversal, global ignores, and hidden flags. DSH integration exercises actual rc.2/rc.4 host and cross-adapter registry calls. No SDK client role name is evidence of an authenticated Codex or Antigravity model session. Actual Antigravity UI and model-driven handoff are not verified by CI. Windows and Linux CI run CLI, MCP, pack installation; local macOS runtime is not separately certified.

### Actual Codex host check (development environment)

Codex CLI 0.172.0-alpha.2: isolated config was recognized by `codex mcp list`; the real local App Server initialized, connected via stdio and listed all three tools (server version 0.2.0). The subsequent ephemeral thread creation failed because the nested filesystem sandbox could not create a NETLINK_ROUTE socket (operation not permitted). Direct real-thread tool calls and model-driven handoff therefore remain unverified. No sandbox restrictions were bypassed. Antigravity host was unavailable; SDK roles are not host sessions.
