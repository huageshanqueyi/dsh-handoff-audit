# Handoff audit (dsh-handoff-audit)


**v0.2.1 security update:** Reject hardlinks, do not echo JSON fragments, use POSIX 0600 for handoff/temporary/backup files, and verify executable bits in Schema 1.3. Windows inherits directory ACLs; use a private workspace. Read 1.0–1.2; legacy dirty snapshots are unverifiable. Executable bits are out of scope when both Git configurations ignore them; different/unknown mode policies are unverifiable.

DSH / Codex / Antigravity: [platform installation & cross-agent workflow](CROSS-AGENT.md). Shared core, native DSH tools, CLI and local stdio MCP. Schema 1.3 adds worktree mode validation; reads 1.0–1.2.

`dsh-handoff-audit` lets DSH hand a development task to another AI Agent — or pick one up from Codex / Claude Code — through a standard local handoff file. The next Agent can understand progress, constraints, failed approaches and next steps without access to the original conversation.

It is not a chat export tool and does not migrate accounts, cookies or secrets.

## Capabilities

- `handoff_export` — collects repository name, branch, HEAD commit, Git status and changed files; accepts the project goal, completed work with evidence, actually executed test commands/results, incomplete tasks, failed approaches, blockers, user constraints and next steps; writes `HANDOFF.md` and schema-versioned `handoff.json`.
- `handoff_import` — validates a user-selected `handoff.json` (or a directory containing it, or a `HANDOFF.md` with a sibling `handoff.json`) for format, version, size and required fields; renders a structured context clearly marked as untrusted data.
- `handoff_verify` — read-only comparison of recorded commit, branch, changed files and current Git state; reports staleness, missing recorded files and uncommitted changes without modifying or restoring anything.
- Optional slash commands `/handoff-export`, `/handoff-import` and `/handoff-verify`, registered only when the Host exposes the `commands` service.

## Provenance states

Every content item distinguishes:

- `verified` — the caller claims to have reviewable evidence and must supply `evidence`; the plugin does not independently run tests or validate task claims. Git metadata is collected by the tool.
- `stated` — stated by the user or Agent, not independently verified by the tool. Unannotated Agent input defaults to `stated`.
- `unverified` — not yet verified, unverifiable, or merely planned. `nextSteps` are always `unverified`.

Non-Git workspaces still export a basic handoff, with Git information marked `unverified` and a reason. Commit hashes, test passes and release results are never fabricated.

## Security model

- Local and offline by default: no upload, no network access, no project/log upload.
- Reads Git metadata, caller-provided summaries and eligible changed regular-file bytes locally for fingerprints; bytes are never included in the export. Known credential-like paths (e.g. `.env`, private keys, credentials) and symlinks are skipped; the plugin does not collect environment variables or account credentials.
- Never exports raw conversation, full source code or Git diffs.
- Redacts common credentials, private-key blocks, tokens and sensitive URLs from text fields; escapes untrusted content in Markdown. Redaction is best-effort; manually review before sharing.
- Confines all file access to the workspace, rejecting `..` traversal, outside absolute paths and symlink escapes; enforces fixed filenames, a 1 MiB handoff file cap and bounded array sizes.
- Imported content is untrusted data: commands inside it are never executed, its text is never treated as system instructions, and native sessions from other platforms are not restored.
- Existing `HANDOFF.md` / `handoff.json` are never overwritten unless the caller explicitly passes `overwrite: true`.

## Known limitations

- Verification compares commit, branch, file list, and SHA-256 fingerprints for changed files in the index and working tree, including further edits with unchanged Git status. Legacy dirty snapshots, sensitive paths, symlinks and files that cannot be safely measured return `unverifiable` unless a definite mismatch makes them `stale`.
- **Git isolation:** status and index inspection use temporary minimal configuration without executable filters, fsmonitor, hooks or network protocols. The effective global ignore file (`core.excludesFile` or default XDG ignore) is copied as bounded inert bytes, never executable configuration. Unreadable, special, relative or oversized (>8 MiB) ignore rules, custom filters, includes, unsupported index or submodule states fail closed as `unverified` / `unverifiable` rather than running repository commands.
- **Workspace scope:** only changed paths and index fingerprints within the current workspace are collected. Verification skips out-of-scope paths in legacy records without displaying their names; HEAD and branch remain repository-wide. Schema 1.2 records `git.workspacePath` (repository-relative, `.` at the root); different sibling directories cannot match. Missing scope in schema 1.0/1.1 or due to redaction yields `unverifiable`. No device-specific absolute path is stored.
- **Hidden index flags:** detect scoped `assume-unchanged` and `skip-worktree` entries; fail closed as `unverified` / `unverifiable` without modifying the original index.
- **Pair integrity:** new Markdown contains a SHA-256 marker binding it to the JSON; import and verify compare both contents and reject mismatched new pairs. Every JSON filename, including custom names, is checked against its sibling HANDOFF.md. Missing or unmarked companions remain readable with a warning but cannot establish full consistency. This is not a digital signature.
- **Interrupted writes:** both outputs are staged under an exclusive `.dsh-handoff-write.lock` marker; ordinary overwrite failures attempt to restore the originals. Interrupted writes or failed rollback leave the marker to block import. After confirming no exporter is running, inspect hidden `.bak` backups in the same directory, restore or move incomplete outputs, remove the marker and export again. Two files cannot be replaced in one atomic transaction.
- Exports use schema `1.3` and read legacy `1.0`, `1.1` and `1.2`; schema 1.0/1.1 lack workspace identity and 1.2 lacks executable-bit evidence and older plugins cannot read 1.3. No native Codex/Claude Code session restore.
- No cloud sync, UI panel, account/secret migration, or Codex/Claude Code native session import.
- Runs only when a model calls a tool or a user invokes a slash command; nothing is exported in the background.

## Installation and usage

Install the directory or tarball into a DSH profile, for example:

```sh
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

Replace `X.Y.Z` in the example with the downloaded or built package version (at least 0.2.1 for security fixes). See [version selection and installation](INSTALL-DSH.md).

On Desktop, use **Plugins** and add the local directory or package. Start a new session to use the tools. Slash commands require a profile that mounts the `commands` service.

See `docs/USAGE.md` for parameter tables, command syntax, JSON structure and workflows, and `examples/handoff.json` / `examples/HANDOFF.md` for sample artifacts.

## Compatibility and testing

- Real native host tests passed on `0.3.0-rc.2`, `0.3.0-rc.3`, `0.3.0-rc.4`, `0.3.0-rc.5`, and the exact previews `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1`; isolated profile packaging was verified on rc.4, rc.5, and those four exact 0.4.0 previews. See [test scope](CROSS-AGENT.md).
- `npm test` covers unit, temporary Git repository, round-trip, malicious handoff, symlink/traversal and credential-redaction cases.
- Requires Node.js `^22.19.0 || >=24.0.0`; `engines.dsh` is `^0.3.0-rc.2 || >=0.4.0-alpha.1 <0.5.0-0`.

Install eligibility extends to later 0.4.x previews/stable releases within the bounded range; this is not runtime certification. Required host capability failures stop registration or workspace operations; Git verification is unchanged.
