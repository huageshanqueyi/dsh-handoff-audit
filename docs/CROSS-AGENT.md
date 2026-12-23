# 跨 Agent 双向交接 / Cross-agent handoff

Same core, same Schema 1.3 (read 1.0–1.2), same pair. DSH uses native tools; Codex and Antigravity use MCP or CLI. No conversation migration or cloud sync. All sending and receiving hosts should upgrade together; v0.2.0 cannot read Schema 1.3. The 0.2.1 security update is unreleased.

| Surface | Export | Import | Verify |
| --- | --- | --- | --- |
| DSH / MCP | handoff_export | handoff_import | handoff_verify |
| CLI | handoff-audit export | handoff-audit import | handoff-audit verify |

## Prerequisites

Install the same trusted package version on all hosts (0.2.1 for Schema 1.3), open matching repository-relative workspaces, and configure the recipient's server with an explicit absolute local project root. Install the shared Skill before taking a snapshot. Pair integrity is not a signature; claims and sourceAgent are caller-reported. Transfer both files manually (and the actual relevant code state via your own authorized workflow). Don't commit the handoff pair inadvertently; you can agree on a dedicated ignored handoff directory first. Relative identity is not proof that two repositories are the same owner.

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
- SDK protocol integration exercises real independent child processes, all three directions, tampering, root replacement, traversal, global ignores, and hidden flags. DSH integration exercises actual rc.2/rc.4 host and cross-adapter registry calls. No SDK client role name is evidence of an authenticated Codex or Antigravity model session. Linux, Windows and native ARM64/Intel macOS CI run CLI, MCP and pack installation. Model-driven handoff and Antigravity UI are not verified by CI.

### Real host and platform validation (2026-12-23)

- Codex CLI 0.180.0: actual App Server initialized, discovered all three MCP tools and created an ephemeral thread on Linux x64, macOS 26.7.3 ARM64 and macOS 26.7.3 Intel x64. Calls to export/import/verify, current/stale, traversal rejection and tampered-pair rejection passed using the installed v0.2.0 tarball. These were direct tool calls to a real host, not authenticated model-selected turns. [Linux evidence](https://github.com/huageshanqueyi/dsh-handoff-audit/actions/runs/51232882392/job/158250336928) · [ARM64 macOS](https://github.com/huageshanqueyi/dsh-handoff-audit/actions/runs/51232882392/job/158250337002) · [Intel macOS](https://github.com/huageshanqueyi/dsh-handoff-audit/actions/runs/51244671227/job/158289245135).
- A local authenticated Codex model invocation could not initialize because the execution environment has a read-only state filesystem; no model-selected invocation occurred. An earlier local standalone App Server thread probe was also blocked by nested sandbox restrictions. Neither restriction was bypassed.
- Antigravity CLI 1.6.2: official installation and registration/listing of the enabled local stdio configuration passed with the actual tarball in a disposable environment. Google sign-in was deferred in that earlier environment; this result did not establish model-selected calls.
- Independent Antigravity Remote Agent Linux (Ubuntu 24.04.5, Node 22.23.5) audit of published v0.2.0: 2 environment/install, 9 SDK stdio, 1 CLI fallback, 4 cross-adapter/protocol and 21 security checks passed. 7 native MCP and 4 live host handoff steps were blocked. The supplied logs and runner distinguish independent SDK clients from authenticated host calls. It reproduced missing-JSON error wording, DSN userinfo redaction gaps and a fatal-wire shutdown hang; output schema declaration was suggested and the old tagged installation text was stale. The v0.2.1 fixes and regressions address these findings without changing Schema 1.3. Google [Plugins documentation](https://antigravity.google/docs/plugins/) distinguishes remote plugins from local-only stdio plugins. Use the local Antigravity client for the remaining authenticated tests.
- User-supplied Windows Antigravity 2.42.0 native acceptance log, Node 26.13.0, portable MinGit 2.56.1.windows.2, v0.2.1 pinned to 76dbdae: all three tools discovered, 21 model-selected native calls. Export/import, untrusted flags, tamper/path rejection and seven synthetic DSN redaction cases passed. Git initial current, edited stale and overwrite current did not pass: system scope contained four inactive LFS definitions and two include.path entries. A diagnostic subprocess with system config disabled identified the cause; that is not the shipped fix. This branch adds system-scope detection, metadata-only unconditional system includes, effective ignore preservation and active-filter checks in the isolated Git environment. The user-supplied logs are not independently reproduced here.
- User-supplied retest of exact commit 386da3c5dfebad611210a9f8b61bbf37b03a980b in Windows Antigravity 2.42.0: 23 authenticated native MCP calls, verified export/import, current → stale → current, tamper/path rejection and seven synthetic DSN redaction cases passed, with system Git config retained. Active LFS and canary non-execution were confirmed via separate CLI/SDK tests, not native calls. The subsequent URI authority and safe-error fixes require fresh native host validation of the new SHA and independent security review.
- Scope: this source release supports all three adapters, but does not claim authenticated model-session interoperability has been certified. The remaining live verification is deferred to a follow-up patch.
