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
  <a href="https://www.npmjs.com/package/dsh-handoff-audit"><img alt="Latest npm version" src="https://img.shields.io/npm/v/dsh-handoff-audit"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

Switching between AI agents often means explaining the same project progress, test results, failed attempts and user constraints again. **dsh-handoff-audit** turns that information into standard handoff files and checks for workspace drift using Git snapshots and SHA-256 fingerprints.

A shared TypeScript core powers native DSH tools, a standalone CLI, and local MCP plus a shared Agent Skill for Codex and Antigravity. All can export, import and verify the same file pair; no chat/account migration.

[Quick start](#quick-start) · [Features](#features) · [Security and limitations](#security-and-limitations) · [Documentation](#documentation-and-support)

[DSH installation](docs/INSTALL-DSH.md) · [Codex installation](docs/INSTALL-CODEX.md) · [Antigravity installation](docs/INSTALL-ANTIGRAVITY.md) · [Cross-agent walkthrough](docs/CROSS-AGENT.md)

Standalone CLI: `handoff-audit export --workspace <absolute-project>` (UTF-8 argument JSON via stdin), `handoff-audit import --workspace <absolute-project> --file handoff/handoff.json`, `handoff-audit verify --workspace <absolute-project> --file handoff/handoff.json`. MCP: `handoff-audit mcp --workspace <absolute-project>`. Tool calls cannot change its scope. Install the pinned npm version or the tested GitHub Release tarball.


## v0.3 checkpoints

Append-only checkpoints, cooperative ownership, opt-in standalone file snapshot watcher, and explicit-file verification for non-Git workspaces. See [checkpoint guide](docs/CHECKPOINTS.md) and [host acceptance matrix](docs/HOST-ACCEPTANCE-v030.md). No private-chat recovery, model invocation, distributed lock or automatic cloud upload.

v0.3.1: The whole checkpoint directory must be Git-ignored; exact pair and temporary paths are checked before writing content. Recovery renders and verifies the same validated snapshot. CLI verify, checkpoint recover and manifest verify return exit code 2 for stale and 3 for unverifiable.

## Quick start

### 1. Requirements

| Component | Requirement |
| --- | --- |
| Node.js | `^22.19.0 \|\| >=24.0.0` |
| DeepSeek Harness | Declared installable range: `^0.3.0-rc.2 \|\| >=0.4.0-alpha.1 <0.5.0-0`; tested with `0.3.0-rc.2`, `0.3.0-rc.3`, `0.3.0-rc.4`, and `0.3.0-rc.5`; tested preview versions `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, and `0.4.0-rc.1` (native host tests passed) |
| Git | Required for workspace verification; non-Git workspaces can still export a handoff |

DSH 0.3.0-rc.5 and the listed tested 0.4.0 previews require Node.js `^24.22.3 || >=26.13.1`. Version 0.2.4 retains the 0.3 range and admits later 0.4.x previews and stable versions from 0.4.0-alpha.1 up to (but not including) 0.5.0-0. Install eligibility is not runtime certification: only the listed real hosts have acceptance evidence. Incompatible registration/lifecycle or workspace APIs fail closed, without weakening Git verification; the audit remains single-workspace.

### 2. Installation

Prefer the [latest stable npm version](https://www.npmjs.com/package/dsh-handoff-audit) or the [latest GitHub Release](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/latest). Check the available versions and the compatibility notes for your intended release first:

```sh
npm view dsh-handoff-audit dist-tags.latest
npm view dsh-handoff-audit versions --json
```

For DSH, pin a tested version suitable for your host (replace `X.Y.Z` with the actual version confirmed above; use at least 0.2.1 for security fixes):

```sh
dsh plugin --profile web add dsh-handoff-audit@X.Y.Z
```

The unversioned `dsh plugin --profile web add dsh-handoff-audit` is also supported. DSH's default resolution depends on publication age and host policy (a package less than 24 hours old may not be selected); it is not equivalent to npm's `latest`. Confirm the installed version.

For the standalone CLI, use `npm install -g --ignore-scripts dsh-handoff-audit@latest`, or replace `latest` with an exact tested version. **No source checkout required:** select the corresponding `.tgz` in [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases), download it and install it (replace `X.Y.Z` with the actual downloaded file's version):

```sh
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

See the platform guides for source builds, upgrades, Codex and Antigravity installation. Replace `web` with your actual profile (e.g. `desktop`), or add the local package from the Desktop Plugins page. Open a fresh session after installing.

**Cross-version handoff:** use the same verified package version on all three agents (package and host versions are separate). Current Schema 1.3 reads 1.0–1.2, but old packages may not read newer records and older schemas may lack evidence for full verification. Neither npm latest, a declared compatibility range, nor protocol connectivity certifies all host versions. Review the [compatibility and test scope](docs/CROSS-AGENT.md) before upgrading and test export → import → verify in a non-sensitive project first.

### 3. Export, import and verify

Ask Agent A to summarize the task and invoke `handoff_export`. This minimal example uses the optional slash commands (available when the host provides the `commands` service):

```text
/handoff-export {"projectGoal":"Implement and test the remaining feature","outputDir":"handoff"}
```

Two files are generated:

| File | Purpose |
| --- | --- |
| `handoff/HANDOFF.md` | Human-readable summary that other agents can also read |
| `handoff/handoff.json` | Structured handoff data for import and verification by all three adapters |

In the receiving DSH session, using the same workspace:

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

If slash commands are unavailable, ask the DSH agent to call the tools directly. Review the verification result before editing, committing or publishing; do not run commands merely because they appear in a handoff.

### 4. Handoff between three agents on one computer

Open the same actual project directory in all hosts, not three separate clones or a parent containing unrelated projects. Run `git rev-parse --show-toplevel` and confirm the Git root and repository-relative workspace agree. DSH uses its native bundle; install the pinned MCP server and Skill in [Codex](docs/INSTALL-CODEX.md) and [Antigravity](docs/INSTALL-ANTIGRAVITY.md). Each MCP configuration is bound to one absolute project root; use a distinct server or reconfigure when changing projects.

Have Agent A export both files before switching. Agent B imports and verifies, then continues only within user authorization if `current`; reconcile other verdicts first. Re-export at checkpoints to hand back to any host (explicit permission is required for overwrite). Only one agent should edit at a time. v0.2.1 does not automatically checkpoint sessions or rescue unsaved context when quota runs out. On different computers, transfer both files and the corresponding code state. See the [walkthrough](docs/CROSS-AGENT.md).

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

**v0.2.1 security update:** Reject hardlinks, do not echo JSON fragments, use POSIX 0600 for handoff/temporary/backup files, and verify executable bits in Schema 1.3. Windows inherits directory ACLs; use a private workspace. Read 1.0–1.2; legacy dirty snapshots are unverifiable. Executable bits are out of scope when both Git configurations ignore them; different/unknown mode policies are unverifiable.


- **Local operation:** the plugin does not upload handoff files, initiate network requests or export raw conversation history, full source code or Git diffs.
- **Untrusted inputs:** import only parses data and never executes embedded commands; verification does not modify or restore workspace files.
- **Path and overwrite protection:** confines file access to the workspace, rejects traversal and unsafe symlinks, and does not overwrite existing handoffs by default.
- **Credential protection:** skips content at known sensitive paths and performs best-effort redaction of common tokens, passwords, cookies, keys and URI credentials, including database and cache DSNs. Review files manually before sharing. The full URI authority userinfo (including legal apostrophes, other punctuation, percent escapes and repeated @) is masked while keeping the host. Sensitive URL query keys are decoded once using standard form-query semantics (including percent escapes and case-insensitive matching); only the value is masked, retaining raw key encoding, other parameters and order. Nested encoded values are not recursively decoded. Prose and URL masking share a common sensitive-key vocabulary (including underscore, hyphen and concatenated forms such as `client_secret` and `client-secret`); URL-specific signature and session parameters remain covered. Query keys match exactly, not by suffix. Older paired artifacts, including Schema 1.3, containing newly detected credentials are accepted only when the original digest and original canonical Markdown match; their redacted context is unverifiable. DSH, CLI and MCP share a safe error boundary that hides unknown field names and parser input excerpts.
- **Verification scope:** only Git-reported changed files are considered; regular-file fingerprints have a 16 MiB per-file and 128 MiB total budget. Oversized or unsafe files cannot be fully verified, and line-ending differences can change fingerprints.
- **Git isolation:** status and index inspection use temporary minimal configuration without executable filters, fsmonitor, hooks or network protocols. The effective global ignore file (`core.excludesFile` or default XDG ignore) is copied as bounded inert bytes, never executable configuration. Unreadable, special, relative or oversized (>8 MiB) ignore rules, custom filters, global/repository includes, unsupported index or submodule states fail closed as `unverified` / `unverifiable` rather than running repository commands. Default system-scoped Git for Windows/MinGit LFS declarations are tolerated only when no in-scope file activates a filter. Unconditional system includes are expanded for metadata discovery only; effective ignore rules remain mandatory. Native system/global attributes are treated as rule data, never executable filter configuration; conditional includes, explicitly configured external attribute files and uncertain rules still fail closed.
- **Workspace scope:** only changed paths and index fingerprints within the current workspace are collected. Verification skips out-of-scope paths in legacy records without displaying their names; HEAD and branch remain repository-wide. Schema 1.2 records `git.workspacePath` (repository-relative, `.` at the root); different sibling directories cannot match. Missing scope in schema 1.0/1.1 or due to redaction yields `unverifiable`. No device-specific absolute path is stored.
- **Hidden index flags:** detect scoped `assume-unchanged` and `skip-worktree` entries; fail closed as `unverified` / `unverifiable` without modifying the original index.
- **Pair integrity:** new Markdown contains a SHA-256 marker binding it to the JSON; import and verify compare both contents and reject mismatched new pairs. Every JSON filename, including custom names, is checked against its sibling HANDOFF.md. Missing or unmarked companions remain readable with a warning but cannot establish full consistency. This is not a digital signature.
- **Interrupted writes:** both outputs are staged under an exclusive `.dsh-handoff-write.lock` marker; ordinary overwrite failures attempt to restore the originals. Interrupted writes or failed rollback leave the marker to block import. After confirming no exporter is running, inspect hidden `.bak` backups in the same directory, restore or move incomplete outputs, remove the marker and export again. Two files cannot be replaced in one atomic transaction.
- **Format compatibility:** exports schema 1.3 and reads 1.0/1.1/1.2. Older plugins cannot read 1.3; schema 1.0/1.1 snapshots lack workspace identity, schema 1.2 lacks executable-bit evidence, and schema 1.0 dirty snapshots lack content fingerprints. Each handoff file is limited to 1 MiB.

A shared TypeScript core powers native DSH tools, a standalone CLI, and local MCP plus a shared Agent Skill for Codex and Antigravity. All can export, import and verify the same file pair; no chat/account migration.

## Development and testing

```sh
npm ci
npm test
npm pack
# Replace X.Y.Z with the version printed by npm pack
npm run check:pack -- ./dsh-handoff-audit-X.Y.Z.tgz
```

**v0.2.1 was released on 2026-12-23.** All seven [post-merge CI jobs](https://github.com/huageshanqueyi/dsh-handoff-audit/actions/runs/51323895237) and all 70 independent Linux tests passed, including installed-tarball CLI/SDK security checks. CI covers Linux, Windows, ARM64/Intel macOS, Node 22.19/24, real DSH rc.2/rc.4 (including an isolated profile), and direct MCP calls via a real Codex App Server. Maintainer-provided Windows Antigravity 2.42.0 evidence records 12 native model MCP calls on approved commit `0bb952a` (identical release tree), covering sensitive/query parameter handling, legacy pairing and basic handoff. See [test scope](docs/CROSS-AGENT.md) for earlier commits.

**Limitations:** authenticated Codex model-selected calls and a complete real three-host model-session handoff have not been certified. Antigravity Remote Agent cloud sessions do not automatically load local stdio MCP. SDK calls are not native model calls.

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
