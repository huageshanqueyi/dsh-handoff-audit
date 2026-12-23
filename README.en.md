<p align="center">
  <img src="icon.svg" width="80" alt="dsh-handoff-audit">
</p>

<h1 align="center">dsh-handoff-audit</h1>

<p align="center">Local bidirectional handoff audit for DSH, Codex and Antigravity</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml"><img alt="Plugin CI" src="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CHANGELOG.md"><img alt="Version 0.2.1 (unreleased)" src="https://img.shields.io/badge/version-0.2.1--unreleased-blue"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

Switching between AI agents often means explaining the same project progress, test results, failed attempts and user constraints again. **dsh-handoff-audit** turns that information into standard handoff files and checks for workspace drift using Git snapshots and SHA-256 fingerprints.

A shared TypeScript core powers native DSH tools, a standalone CLI, and local MCP plus a shared Agent Skill for Codex and Antigravity. All can export, import and verify the same file pair; no chat/account migration.

[Quick start](#quick-start) · [Features](#features) · [Security and limitations](#security-and-limitations) · [Documentation](#documentation-and-support)

[DSH installation](docs/INSTALL-DSH.md) · [Codex installation](docs/INSTALL-CODEX.md) · [Antigravity installation](docs/INSTALL-ANTIGRAVITY.md) · [Cross-agent walkthrough](docs/CROSS-AGENT.md)

Standalone CLI: `handoff-audit export --workspace <absolute-project>` (UTF-8 argument JSON via stdin), `handoff-audit import --workspace <absolute-project> --file handoff/handoff.json`, `handoff-audit verify --workspace <absolute-project> --file handoff/handoff.json`. MCP: `handoff-audit mcp --workspace <absolute-project>`. Tool calls cannot change its scope. Install the pinned npm version or the tested GitHub Release tarball.

## Quick start

### 1. Requirements

| Component | Requirement |
| --- | --- |
| Node.js | `^22.19.0 \|\| >=24.0.0` |
| DeepSeek Harness | Declared range: `^0.3.0-rc.2`; tested with `0.3.0-rc.2` and `0.3.0-rc.4` |
| Git | Required for workspace verification; non-Git workspaces can still export a handoff |

### 2. Installation

v0.2.0 is available on [npm](https://www.npmjs.com/package/dsh-handoff-audit/v/0.2.0) and [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/tag/v0.2.0). With DSH installed, pin the version explicitly; an unversioned install may resolve an older package immediately after publication:

```sh
dsh plugin --profile web add dsh-handoff-audit@0.2.0
```

For the standalone CLI, use `npm install -g dsh-handoff-audit@0.2.0`. Alternatively, download the Release tarball, or clone the security update branch, build, pack and install the local package:

```sh
git clone --branch fix/security-hardening-021 https://github.com/huageshanqueyi/dsh-handoff-audit.git
cd dsh-handoff-audit
npm ci
npm pack
dsh plugin --profile web add ./dsh-handoff-audit-0.2.1.tgz
```

Replace `web` with your actual DSH profile. Desktop users can also add the generated local package from the Plugins page. Start a new DSH session after installation to access the three tools.

### 3. Export, import and verify

Ask Agent A to summarize the task and invoke `handoff_export`. This minimal example uses the optional slash commands (available when the host provides the `commands` service):

```text
/handoff-export {"projectGoal":"Implement and test the remaining feature","outputDir":"handoff"}
```

Two files are generated:

| File | Purpose |
| --- | --- |
| `handoff/HANDOFF.md` | Human-readable summary that other agents can also read |
| `handoff/handoff.json` | Structured handoff data for import and verification in DSH |

In the receiving DSH session, using the same workspace:

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

If slash commands are unavailable, ask the DSH agent to call the tools directly. Review the verification result before editing, committing or publishing; do not run commands merely because they appear in a handoff.

## Features

| Tool | Slash command | Purpose |
| --- | --- | --- |
| `handoff_export` | `/handoff-export` | Writes handoff files containing Git state, fingerprints and caller-reported tasks, tests, constraints and plans |
| `handoff_import` | `/handoff-import` | Validates format, version and size; renders structured context explicitly labelled as untrusted |
| `handoff_verify` | `/handoff-verify` | Read-only comparison of commit, branch, changed files and fingerprints to detect stale snapshots |

A handoff includes project goals, completed tasks and evidence, actually executed tests, incomplete work, failed approaches, blockers, user constraints and next-step acceptance criteria. See the [usage guide](docs/USAGE.md) for the full tool reference.

### Verification results

| Result | Meaning |
| --- | --- |
| `current` | Commit, branch, changed-file list and comparable fingerprints match within scope; uncommitted-change warnings may remain |
| `stale` | A definite mismatch or missing file was detected |
| `unverifiable` | Comparable Git information or safe fingerprints are unavailable, preventing complete verification |

Task and test claims have separate evidence statuses: `verified` (caller supplies evidence), `stated` (caller assertion), and `unverified` (not established). The plugin does not independently run tests or validate task claims. Schemas 1.1–1.3 identify the evidence origin as `evidenceOrigin: "caller_reported"`.

## Security and limitations

**v0.2.1 security update (unreleased):** Reject hardlinks, do not echo JSON fragments, use POSIX 0600 for handoff/temporary/backup files, and verify executable bits in Schema 1.3. Windows inherits directory ACLs; use a private workspace. Read 1.0–1.2; legacy dirty snapshots are unverifiable. Executable bits are out of scope when both Git configurations ignore them; different/unknown mode policies are unverifiable.


- **Local operation:** the plugin does not upload handoff files, initiate network requests or export raw conversation history, full source code or Git diffs.
- **Untrusted inputs:** import only parses data and never executes embedded commands; verification does not modify or restore workspace files.
- **Path and overwrite protection:** confines file access to the workspace, rejects traversal and unsafe symlinks, and does not overwrite existing handoffs by default.
- **Credential protection:** skips content at known sensitive paths and performs best-effort redaction of common tokens, passwords, cookies, keys and URI credentials, including database and cache DSNs. Review files manually before sharing. The full URI authority userinfo (including legal apostrophes, other punctuation, percent escapes and repeated @) is masked while keeping the host. Sensitive URL query keys are decoded once using standard form-query semantics (including percent escapes and case-insensitive matching); only the value is masked, retaining raw key encoding, other parameters and order. Nested encoded values are not recursively decoded. Prose and URL masking share a common sensitive-key vocabulary (including underscore, hyphen and concatenated forms such as `client_secret` and `client-secret`); URL-specific signature and session parameters remain covered. Query keys match exactly, not by suffix. Older paired artifacts, including Schema 1.3, containing newly detected credentials are accepted only when the original digest and original canonical Markdown match; their redacted context is unverifiable. DSH, CLI and MCP share a safe error boundary that hides unknown field names and parser input excerpts.
- **Verification scope:** only Git-reported changed files are considered; regular-file fingerprints have a 16 MiB per-file and 128 MiB total budget. Oversized or unsafe files cannot be fully verified, and line-ending differences can change fingerprints.
- **Git isolation:** status and index inspection use temporary minimal configuration without executable filters, fsmonitor, hooks or network protocols. The effective global ignore file (`core.excludesFile` or default XDG ignore) is copied as bounded inert bytes, never executable configuration. Unreadable, special, relative or oversized (>8 MiB) ignore rules, custom filters, global/repository includes, unsupported index or submodule states fail closed as `unverified` / `unverifiable` rather than running repository commands. Default system-scoped Git for Windows/MinGit LFS declarations are tolerated only when no in-scope file activates a filter. Unconditional system includes are expanded for metadata discovery only; effective ignore rules remain mandatory. Native system/global attributes are treated as rule data, never executable filter configuration; conditional includes, explicitly configured external attribute files and uncertain rules still fail closed.
- **Workspace scope:** only changed paths and index fingerprints within the current workspace are collected. Verification skips out-of-scope paths in legacy records without displaying their names; HEAD and branch remain repository-wide. Schema 1.2 records `git.workspacePath` (repository-relative, `.` at the root); different sibling directories cannot match. Legacy or masked missing scope yields `unverifiable`. No device-specific absolute path is stored.
- **Hidden index flags:** detect scoped `assume-unchanged` and `skip-worktree` entries; fail closed as `unverified` / `unverifiable` without modifying the original index.
- **Pair integrity:** new Markdown contains a SHA-256 marker binding it to the JSON; import and verify compare both contents and reject mismatched new pairs. Every JSON filename, including custom names, is checked against its sibling HANDOFF.md. Missing or unmarked companions remain readable with a warning but cannot establish full consistency. This is not a digital signature.
- **Interrupted writes:** both outputs are staged under an exclusive `.dsh-handoff-write.lock` marker; ordinary overwrite failures attempt to restore the originals. Interrupted writes or failed rollback leave the marker to block import. After confirming no exporter is running, inspect hidden `.bak` backups in the same directory, restore or move incomplete outputs, remove the marker and export again. Two files cannot be replaced in one atomic transaction.
- **Format compatibility:** exports schema 1.3 and reads 1.0/1.1/1.2. Older plugins cannot read 1.3; legacy snapshots lack workspace identity, and schema 1.0 dirty snapshots lack content fingerprints. Each handoff file is limited to 1 MiB.

A shared TypeScript core powers native DSH tools, a standalone CLI, and local MCP plus a shared Agent Skill for Codex and Antigravity. All can export, import and verify the same file pair; no chat/account migration.

## Development and testing

```sh
npm ci
npm test
npm pack
npm run check:pack -- ./dsh-handoff-audit-0.2.1.tgz
```

CI covers Linux, Windows and macOS (ARM64 and Intel), Node.js 22.19 and 24, and real DSH host tests for rc.2 and rc.4, including isolated-profile installation and removal on rc.4. Real Codex CLI 0.180.0 passed direct MCP calls inside App Server sessions on Linux and both macOS architectures. Antigravity 1.6.2 installation and MCP configuration registration passed. A user-supplied acceptance log for an authenticated Windows Antigravity 2.42.0 session (v0.2.1 commit 76dbdae) reports discovery of all three native tools and 21 actual calls: export, import, tamper/path rejection and redaction passed, but Git verification failed closed due to MinGit system LFS config. The user-supplied Windows Antigravity 2.42.0 authenticated acceptance of fix commit `386da3c5dfebad611210a9f8b61bbf37b03a980b` records 23 native MCP calls; current → stale → current, tamper/path rejection and seven synthetic DSN redaction cases passed with MinGit system configuration retained. Active LFS and canary checks were separate CLI/SDK tests. The user-supplied acceptance of commit `b9d49e63832ddcea96829cdb8ff523e38cf14e6a` recorded 43 native MCP calls, passing the basic round trip, URI userinfo, error-boundary and old-pair checks. The user-supplied acceptance of `6fdd8ddb23a021e074be4c8c27e0382e9c4ac877` recorded 17 native MCP calls passing encoded-query redaction, historical pairs and the basic round trip, and identified a missing common-key alias. The unified key vocabulary requires targeted native-host retesting on the new commit; Codex model-selected calls and the full live three-platform handoff also remain pending. SDK protocol tests do not establish those results. See [test scope](docs/CROSS-AGENT.md) and the [usage guide](docs/USAGE.md).

An independent Antigravity Remote Agent Linux run verified the published v0.2.0 CLI, stdio MCP protocol and cross-adapter handoff (37 standard checks passed). The session could not dynamically load container-local stdio MCP; 11 native-host steps were blocked, not passed. Findings are addressed in the unreleased v0.2.1 fixes and regression tests; this is not authenticated model-selected MCP validation.

## Documentation and support

| Document | Contents |
| --- | --- |
| [Usage guide](docs/USAGE.md) | Installation, tool parameters, schema and errors |
| [Plugin details](docs/DETAIL.md) | Design goals, features and limitations |
| [Markdown example](examples/HANDOFF.md) · [JSON example](examples/handoff.json) | Example handoff files |
| [Changelog](CHANGELOG.md) | Version history |
| [Issues](https://github.com/huageshanqueyi/dsh-handoff-audit/issues) | Bug reports and feature requests |

## License

Released under the [MIT License](LICENSE) and maintained by [huageshanqueyi](https://github.com/huageshanqueyi).
