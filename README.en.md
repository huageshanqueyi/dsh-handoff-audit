# dsh-handoff-audit

[简体中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

Author: huageshanqueyi · Version: 0.1.1 · License: MIT

`dsh-handoff-audit` (Agent Handoff Audit) is a DeepSeek Harness (DSH) plugin for handing off and auditing development tasks between AI Agents. When you develop the same project with DSH, Codex or Claude Code, it exports progress, constraints, failed attempts and next steps into a standard local handoff and verifies whether the workspace still matches that snapshot, so the next Agent can continue safely without access to the original conversation.

It is not a chat-history exporter and does not migrate accounts, cookies or keys.

## Features

| Tool | Purpose |
| --- | --- |
| `handoff_export` | Collects repository name, branch, HEAD commit, Git status and changed files; accepts the project goal, completed tasks with evidence, actually executed test results, incomplete tasks, failed approaches, blockers, user constraints and next steps; writes `HANDOFF.md` and schema-versioned `handoff.json`. |
| `handoff_import` | Validates a user-selected handoff file for format, version, size and required fields and renders a structured context labelled as untrusted data. Never executes commands from the file. |
| `handoff_verify` | Read-only comparison of recorded commit, branch, changed files and current workspace; detects staleness, missing files and uncommitted changes. Never modifies or restores files. |

When the Host provides the `commands` service, the plugin also registers `/handoff-export`, `/handoff-import` and `/handoff-verify`.

## Requirements and compatibility

- Node.js: `^22.19.0 || >=24.0.0`
- DSH: `engines.dsh` is `^0.3.0-rc.2`
- Actually verified on:
  - the locally installed DSH `0.3.0-rc.2` and baseline `0.3.0-rc.4` (real Host tools, slash commands, unload/reload);
  - an isolated real DSH profile: CLI install from tarball, call all three tools, CLI uninstall and confirm the tools are gone; plus two independent DSH boots where Agent A exports and Agent B imports, verifies and continues the task.

## Installation

The plugin is not published to npm; use the local directory or the tarball produced by `npm pack` / GitHub Release:

```sh
dsh plugin --profile web add ./dsh-handoff-audit
# or
dsh plugin --profile web add ./dsh-handoff-audit-0.1.1.tgz
```

On Desktop use **Plugins** to add the local directory or package. Start a new session to see the tools. Profiles are independent; set `DSH_HOME` for an isolated test profile.

## Quick start

### Agent A: export

```json
{
  "projectGoal": "Finish the cross-agent handoff plugin and pass all tests",
  "outputDir": "handoff",
  "sourceAgent": "DSH",
  "techStack": ["TypeScript", "Node.js"],
  "completed": [
    {
      "summary": "Implemented export, import and verify modules",
      "verification": "verified",
      "evidence": ["npm test passed"]
    }
  ],
  "tests": [
    {
      "command": "npm test",
      "result": "passed",
      "exitCode": 0,
      "summary": "22 passed",
      "verification": "stated"
    }
  ],
  "constraints": ["Do not push to a remote", "Do not modify real articles"],
  "nextSteps": [
    {
      "task": "Update docs and rerun tests",
      "acceptanceCriteria": ["npm test passes", "npm pack contents are correct"]
    }
  ]
}
```

This writes `handoff/HANDOFF.md` and `handoff/handoff.json`. Existing files are never overwritten unless the caller explicitly passes `"overwrite": true` with user approval.

### Agent B: import and verify

```text
handoff_import { "filePath": "handoff/handoff.json" }
handoff_verify { "filePath": "handoff/handoff.json" }
```

`handoff_import` also accepts a directory containing `handoff.json` and a `HANDOFF.md` with a sibling `handoff.json`. Its result is clearly marked untrusted; read the `handoff_verify` report before writing, committing or publishing.

### Slash commands

```text
/handoff-export {"projectGoal":"Continue the handoff plugin","outputDir":"handoff"}
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

## Format and provenance states

`handoff.json` uses `schemaVersion: "1.1"` and contains project info/goal/tech stack, generation time/source Agent/schema version, Git branch/commit/changed files, completed tasks with evidence, actually executed tests, incomplete tasks/failed approaches/blockers, user constraints, and next steps with acceptance criteria.

Every item distinguishes:

- `verified` — the caller claims to have reviewable evidence and must supply `evidence`; the plugin does not independently run tests or validate task claims. Git metadata is collected by the tool.
- `stated` — user or Agent statement, not independently verified; default for unannotated input.
- `unverified` — not verified, unverifiable, or planned; `nextSteps` are always `unverified`.

Non-Git workspaces still export a basic handoff with Git info marked `unverified` and a reason. Commits, test passes and release results are never fabricated.

See [docs/USAGE.md](docs/USAGE.md) and the samples [examples/handoff.json](examples/handoff.json) / [examples/HANDOFF.md](examples/HANDOFF.md).

## Security and privacy

- Local and offline by default; no network, no upload of project, logs or handoff files.
- Reads Git metadata, caller-provided summaries and eligible changed regular-file bytes locally for fingerprints; bytes are never included in the export. Known credential-like paths (e.g. `.env`, private keys, credentials) and symlinks are skipped; the plugin does not collect environment variables or account credentials.
- Does not export raw conversation, full source code or Git diffs.
- Redacts common tokens/API keys, Bearer/Basic auth, Cookie headers, PEM private keys, key-value secrets and sensitive URL userinfo/query parameters. Redaction is best-effort; manually review before sharing.
- Imported content is untrusted data: commands inside are never executed and text is never treated as system instructions; Markdown escapes user content.
- Workspace-confined paths: rejects `..`, outside absolute paths and symlink-mediated access; output filenames are fixed to `HANDOFF.md` and `handoff.json`.
- Handoff file cap 1 MiB, bounded array sizes and string lengths.
- No overwrite unless explicitly requested with `overwrite: true`.

## Known limitations

- Verification compares commit, branch, file list, and SHA-256 fingerprints for changed files in the index and working tree, including further edits with unchanged Git status. Legacy dirty snapshots, sensitive paths, symlinks and files that cannot be safely measured return `unverifiable` unless a definite mismatch makes them `stale`.
- Exports use schema `1.1` and can read legacy `1.0`; older plugins cannot read 1.1. No native Codex/Claude Code session restore.
- No cloud sync, complex UI or automatic background export.
- Non-Git handoffs can only be verified at the "unverifiable" level.

**Fingerprint scope (1.1):** only files reported as changed by Git are checked, not ignored or unreported changes. Regular-file reads are limited to 16 MiB per file and 128 MiB total; unavailable fingerprints are null and cannot prove full consistency. Line-ending conversions can change working-tree fingerprints across systems. Task/test evidence has `evidenceOrigin: "caller_reported"`. Both output files are validated against the 1 MiB cap before writing.

## Development and tests

```sh
npm install
npm run build
npm test

npm run test:dsh -- /path/to/dsh-install
npm pack --pack-destination ./packs
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-0.1.1.tgz
```

`git` must be on `PATH` for `npm test`. The suite covers redaction, path traversal/symlink escape, malicious handoff files, temporary Git repositories, round-trip import/export, staleness/missing-file/uncommitted-change detection, real DSH tools and slash commands, and isolated profile install/uninstall.

## Documentation

- [Detailed usage (English)](docs/USAGE.md)
- [Plugin detail page text](docs/DETAIL.md)
- [Changelog](CHANGELOG.md)
- [简体中文 README](README.md)
- [日本語 README](README.ja.md)

## License

[MIT](LICENSE)
