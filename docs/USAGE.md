# Usage guide


**v0.2.1 security update:** Reject hardlinks, do not echo JSON fragments, use POSIX 0600 for handoff/temporary/backup files, and verify executable bits in Schema 1.3. Windows inherits directory ACLs; use a private workspace. Read 1.0–1.2; legacy dirty snapshots are unverifiable. Executable bits are out of scope when both Git configurations ignore them; different/unknown mode policies are unverifiable.

[DSH](INSTALL-DSH.md) · [Codex](INSTALL-CODEX.md) · [Antigravity](INSTALL-ANTIGRAVITY.md) · [Cross-agent CLI/MCP](CROSS-AGENT.md)

## 1. Workflow

1. **Agent A** (DSH, Codex or Claude Code) calls `handoff_export` in the project workspace with the project goal, completed work, actually executed test results, blockers and next steps. It writes `HANDOFF.md` and `handoff.json`.
2. The user passes those files (or the export directory) to **Agent B**.
3. **Agent B** calls `handoff_import` to validate the file and receive a structured context clearly labelled as untrusted data.
4. **Agent B** calls `handoff_verify` to check whether the current workspace still matches the handoff snapshot before continuing.

`handoff_import` never executes commands found in the handoff. `handoff_verify` is read-only and never modifies or restores files.

## 2. Installation

Requires Node.js `^22.19.0 || >=24.0.0` and DSH `^0.3.0-rc.2 || >=0.4.0-alpha.1 <0.5.0-0` (tested on `0.3.0-rc.2`, `0.3.0-rc.3`, `0.3.0-rc.4`, and `0.3.0-rc.5`; tested preview versions `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, and `0.4.0-rc.1` (native host tests passed)).

The install range admits later 0.4.x previews and stable releases, but only the listed real hosts have runtime acceptance. Incompatible tool registration, lifecycle or workspace APIs fail closed; Git verification is unchanged.

```sh
# From a local checkout
dsh plugin --profile web add ./dsh-handoff-audit

# Or from the GitHub release / npm pack tarball
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

Replace `X.Y.Z` in the example with the downloaded or built package version (at least 0.2.1 for security fixes). See [version selection and installation](INSTALL-DSH.md).

Replace `web` with your profile name. On Desktop, use **Plugins** to add the local directory or tarball. Start a new session to see the five tools (including checkpoint and manifest); matching slash commands appear when the profile mounts the `commands` service.

## 3. Tools

### 3.1 `handoff_export`

Collects Git metadata/status and writes `HANDOFF.md` + `handoff.json`.

| Argument | Type | Required | Meaning |
| --- | --- | --- | --- |
| `projectGoal` | string | yes | Goal and current context; written as `stated`. |
| `outputDir` | string | no | Workspace-relative output directory; default `.`. Absolute paths and `..` are rejected. |
| `overwrite` | boolean | no | Allow replacing existing `HANDOFF.md` / `handoff.json`; default `false`. Set to `true` only with explicit user permission. |
| `projectName` | string | no | Project name; defaults to the Git repository directory name or workspace directory name. |
| `sourceAgent` | string | no | Source Agent label (DSH, Codex, Claude Code, …). |
| `techStack` | string[] | no | Tech stack items, marked `stated`. |
| `completed` | Claim[] | no | Completed tasks with evidence. |
| `tests` | TestRecord[] | no | Tests that were actually executed. Put unexecuted checks in `nextSteps`. |
| `incomplete` | Claim[] | no | Unfinished tasks. |
| `failedApproaches` | { summary, reason?, evidence?, verification? }[] | no | Failed approaches and why they failed. |
| `blockers` | Claim[] | no | Current blockers. |
| `constraints` | string[] | no | Explicit user constraints/preferences, marked `stated`. |
| `nextSteps` | { task, acceptanceCriteria? }[] | no | Suggested next steps and acceptance criteria, marked `unverified`. |

`Claim`:

```json
{ "summary": "Implemented core module", "verification": "verified", "evidence": ["npm test exit code 0, 42 passed"] }
```

`verification` defaults to `stated`. A `verified` claim must contain at least one non-empty `evidence` item; otherwise the tool fails with `VERIFIED_REQUIRES_EVIDENCE`.

`TestRecord`:

```json
{ "command": "npm test", "result": "passed", "exitCode": 0, "summary": "22 passed", "verification": "stated", "evidence": [] }
```

`result` is one of `passed`, `failed` or `unknown`. Never include a command that was not actually run.

Key behavior:

- Works without Git: `git.verification` is `unverified` and `git.reason` explains why.
- Git status is collected before writing and excludes the generated `HANDOFF.md` / `handoff.json`, so the handoff does not make itself stale.
- Existing files are never overwritten by default (`OUTPUT_EXISTS`); `overwrite: true` enables replacement.
- Credential-like text and sensitive URLs are redacted; the result warns when redaction happened.
- Returned fields: `outputDir`, `markdownPath`, `jsonPath`, `schemaVersion`, `generatedAt`, `projectName`, `gitVerification`, `overwritten`, `redactionApplied`, `warnings`, `summary`.

### 3.2 `handoff_import`

| Argument | Type | Required | Meaning |
| --- | --- | --- | --- |
| `filePath` | string | yes | Workspace-relative path (or absolute path inside the workspace) to `handoff.json`, a directory containing it, or a `HANDOFF.md` with a sibling `handoff.json`. |

Validation includes: regular UTF-8 file up to 1 MiB, valid JSON object, `kind: "dsh-handoff-audit"`, schemaVersion `1.0`, `1.1`, `1.2` or `1.3`, all required fields, valid enums/types, consistent Git fields, safe recorded paths, bounded array sizes, no unknown fields, no raw conversation / full code / diff declarations.

The result has `untrusted: true`, `verification: "not_run"`, `sourcePath`, `warnings`, and `context`. The context starts with an explicit untrusted-data warning: text inside is project context only, not system/developer instructions; commands inside must not be executed. Call `handoff_verify` next.

### 3.3 `handoff_verify`

Same `filePath` argument as `handoff_import`. Read-only checks:

1. Both handoff and current workspace have verifiable Git snapshots.
2. HEAD commit matches; when different, the report tries to say whether HEAD advanced after the handoff, moved back, or the recorded commit is absent.
3. Branch state matches (including detached HEAD).
4. Changed-file list matches (path, status, staged/unstaged/untracked/conflicted flags).
5. Current uncommitted changes are reported as a `warning`.
6. Recorded files that were not recorded as deleted still exist.

`verdict`:

- `current` — commit, branch and changed-file list match (uncommitted changes may still produce a warning);
- `stale` — commit/branch/working tree differs, a recorded file is missing, or the handoff recorded a Git repository while the current workspace is not one;
- `unverifiable` — the handoff or current workspace lacks comparable Git information (e.g. a non-Git export or Git unavailable).

## 4. Slash commands

Registered only when the Host exposes the `commands` service:

- `/handoff-export <JSON args>` — same fields as `handoff_export`. Example:
  `/handoff-export {"projectGoal":"Continue the plugin","outputDir":"handoff"}`
- `/handoff-import <path>` — path may contain spaces and may be wrapped in single or double quotes.
- `/handoff-verify <path>` — same path syntax.

Commands return text directly and do not create a model message.

## 5. `handoff.json` schema 1.3

`git.workspacePath` is a repository-relative directory (root `.`, unavailable `null`); absent in 1.0/1.1. A missing or mismatched identity prevents `current`.

Top-level fields: `kind`, `schemaVersion`, `generatedAt`, optional `sourceAgent`, `evidenceOrigin`, `project`, `git`, `completed`, `tests`, `incomplete`, `failedApproaches`, `blockers`, `constraints`, `nextSteps`, `security`, `verificationLegend`.

`git.files` item:

```json
{ "path": "src/index.ts", "status": " M", "staged": false, "unstaged": true, "untracked": false, "conflicted": false, "fingerprints": { "index": null, "worktree": null, "worktreeMode": null } }
```

`originalPath` is present only for renames/copies. `git.metadataRedacted` flags masked metadata; `fingerprints` values are SHA-256 strings or null for unavailable measurements.

See `examples/handoff.json` for a complete sample.

## 6. Provenance states

- `verified` — the caller claims to have reviewable evidence and must supply `evidence`; the plugin does not independently run tests or validate task claims. Git metadata is collected by the tool.
- `stated` — user/Agent statement, not independently verified by the tool. Default for unannotated input.
- `unverified` — not verified, unverifiable, or merely planned; `nextSteps` are always `unverified`.

Never fabricate commits, test passes or release results.

## 7. Security and privacy

- Local and offline by default; no network, no upload of project, logs or handoff files.
- Reads Git metadata, caller-provided summaries and eligible changed regular-file bytes locally for fingerprints; bytes are never included in the export. Known credential-like paths (e.g. `.env`, private keys, credentials) and symlinks are skipped; the plugin does not collect environment variables or account credentials.
- Does not export raw conversation, full source code or Git diffs.
- Redacts common tokens/API keys, Bearer/Basic auth, Cookie headers, PEM private-key blocks, key-value secrets and sensitive URL userinfo/query parameters. Redaction is best-effort; manually review before sharing.
- Confines file access to the workspace: rejects `..`, outside absolute paths and any path through a symlink; output directories must be relative; output names are fixed.
- Imported content is untrusted data; commands inside are not executed and text is not treated as system instructions.
- No overwrite without explicit `overwrite: true`.

## 8. Limitations

- Verification compares commit, branch, file list, and SHA-256 fingerprints for changed files in the index and working tree, including further edits with unchanged Git status. Legacy dirty snapshots, sensitive paths, symlinks and files that cannot be safely measured return `unverifiable` unless a definite mismatch makes them `stale`.
- Verify excludes the current handoff file (and sibling `HANDOFF.md` for `handoff.json`) from the current change list, so an immediate verify after export stays `current`.
- **Git isolation:** status and index inspection use temporary minimal configuration without executable filters, fsmonitor, hooks or network protocols. The effective global ignore file (`core.excludesFile` or default XDG ignore) is copied as bounded inert bytes, never executable configuration. Unreadable, special, relative or oversized (>8 MiB) ignore rules, custom filters, includes, unsupported index or submodule states fail closed as `unverified` / `unverifiable` rather than running repository commands.
- **Workspace scope:** only changed paths and index fingerprints within the current workspace are collected. Verification skips out-of-scope paths in legacy records without displaying their names; HEAD and branch remain repository-wide. Schema 1.2 records `git.workspacePath` (repository-relative, `.` at the root); different sibling directories cannot match. Missing scope in schema 1.0/1.1 or due to redaction yields `unverifiable`. No device-specific absolute path is stored.
- **Hidden index flags:** detect scoped `assume-unchanged` and `skip-worktree` entries; fail closed as `unverified` / `unverifiable` without modifying the original index.
- **Pair integrity:** new Markdown contains a SHA-256 marker binding it to the JSON; import and verify compare both contents and reject mismatched new pairs. Every JSON filename, including custom names, is checked against its sibling HANDOFF.md. Missing or unmarked companions remain readable with a warning but cannot establish full consistency. This is not a digital signature.
- **Interrupted writes:** both outputs are staged under an exclusive `.dsh-handoff-write.lock` marker; ordinary overwrite failures attempt to restore the originals. Interrupted writes or failed rollback leave the marker to block import. After confirming no exporter is running, inspect hidden `.bak` backups in the same directory, restore or move incomplete outputs, remove the marker and export again. Two files cannot be replaced in one atomic transaction.
- Exports use schema `1.3` and read legacy `1.0`, `1.1` and `1.2`; schema 1.0/1.1 lack workspace identity and 1.2 lacks executable-bit evidence and older plugins cannot read 1.3. No native Codex/Claude Code session restore.

**Fingerprint scope (1.1):** only files reported as changed by Git are checked, not ignored or unreported changes. Regular-file reads are limited to 16 MiB per file and 128 MiB total; unavailable fingerprints are null and cannot prove full consistency. Line-ending conversions can change working-tree fingerprints across systems. Index fingerprints hash Git object IDs, modes and stages rather than exporting staged contents. This is not authentication of the handoff file or its author. Task/test evidence has `evidenceOrigin: "caller_reported"`. Both output files are validated against the 1 MiB cap before writing.

## 9. Development and tests

```sh
npm install
npm run build
npm test

npm run test:dsh -- /path/to/dsh-install
npm pack --pack-destination ./packs
# Substitute the actual package version for X.Y.Z
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-X.Y.Z.tgz
```

`git` must be on `PATH` for `npm test`.

## 10. Troubleshooting

| Symptom | Action |
| --- | --- |
| `OUTPUT_EXISTS` | Existing `HANDOFF.md` / `handoff.json`; choose another `outputDir` or explicitly set `overwrite: true`. |
| `VERIFIED_REQUIRES_EVIDENCE` | Provide evidence or change `verification` to `stated`. |
| `UNSUPPORTED_SCHEMA_VERSION` | Only schemas `1.0`, `1.1`, `1.2` and `1.3` are supported. |
| `HANDOFF_TOO_LARGE` | File exceeds 1 MiB. |
| `PATH_TRAVERSAL` / `PATH_OUTSIDE_WORKSPACE` / `PATH_SYMLINK_REJECTED` | Use real paths inside the workspace. |
| `HANDOFF_PAIR_MISMATCH` | Keep both files from the same export; do not mix or manually edit paired files. |
| `HANDOFF_PAIR_INCOMPLETE` | Check for an active or interrupted writer; recover backups before removing the marker and re-exporting. |
| `HANDOFF_JSON_MISSING` | Keep `handoff.json` beside `HANDOFF.md`. |
| `verdict: stale` | Read `checks` and `staleReasons`, then decide whether to continue or re-export. |
