# Changelog

All notable changes to `dsh-handoff-audit` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
this project uses [Semantic Versioning](https://semver.org/).


## 0.3.1 (candidate)

- Fail closed when the entire checkpoint directory or exact planned pair, temporary file and marker paths are not ignored by Git; use the existing isolated Git configuration, and recheck after writing.
- Render and verify the same validated checkpoint snapshot on recovery; reuse the validated prior snapshot on watcher ticks.
- Correct CLI verification exit codes: checkpoint recover and manifest verify now return 0/2/3 for current/stale/unverifiable (formerly their structured verdicts were nested while the process returned 0). JSON output is unchanged; migrate scripts that depended on the old exit status.
- Include DSH 0.4.0-rc.2 and 0.4.1-alpha.1 in the fixed native and isolated-profile test matrix; retain the declared install range.
- Add focused regression coverage for partial ignores, snapshot replacement and nested CLI results.

## [0.3.0] - 2026-12-30

- Add append-only local checkpoints, cooperative per-session ownership, explicit takeover and historical context recovery.
- Add opt-in standalone watcher for changed verified Git state; never reads private chat, invokes models, or generates new progress claims.
- Add explicit-file SHA-256 manifests for non-Git byte comparison without weakening Git or pair integrity.
- Preserve legacy schema 1.0–1.3 compatibility and original three operations; new DSH/MCP/CLI operation schemas and regression coverage.
- Cross-device transfer remains user-controlled; no distributed locking or cloud upload. See `docs/CHECKPOINTS.md`.

## [0.2.4] - 2026-12-27

### Compatibility
- Retain the prior 0.3 series and permit bounded forward installation from 0.4.0-alpha.1 through the 0.4.x series, excluding 0.5.0-0 and later; keep the actual eight-host CI matrix and distinguish admitted versions from verified runtimes. Use the real DSH compatibility evaluator for projected RC/stable range checks.
- DSH-only registration/lifecycle checks fail closed, including partial registration and retained callbacks after unload. Missing Agent workspace resolution remains an error; keep core, Git safety, CLI/MCP, Schema 1.3 and dependency versions unchanged.
- Update Chinese, English and Japanese installation and compatibility guidance.

## [0.2.3] - 2026-12-27

### Compatibility
- Add exact experimental support for DSH 0.4.0-alpha.2, 0.4.0-alpha.3 and 0.4.0-rc.1, retaining prior declared compatibility. Verify all three native tool and slash-command paths, safe errors, CLI/SDK MCP roundtrips and unload/reload; recheck 0.3.0-rc.5.
- Verify the installable package in isolated DSH profiles with CLI install, independent export and continuation boots, current and stale states, uninstall, and absence checks; expand CI with the three actual host versions. No future preview compatibility implied.
- Preserve the shared audit runtime, existing safety checks, Schema 1.3, CLI and Codex/Antigravity MCP adapters. Update Chinese, English and Japanese compatibility guidance.

## [0.2.2] - 2026-12-24

### Compatibility
- Publish the multi-version host compatibility work from PR #6. Keep the approved v0.2.1 audit runtime, dependency versions, workspace boundaries and Schema 1.3 unchanged.
- Test real DeepSeek Harness 0.3.0-rc.2, rc.3, rc.4 and rc.5, with isolated profile installation and handoff checks on rc.4/rc.5. At release preparation, npm `latest` is rc.4 and `next` is rc.5; do not infer compatibility for untested prereleases.
- Add experimental support for exactly DSH `0.4.0-alpha.1` after real native host, cross-adapter, and isolated profile install/handoff/uninstall tests; preserve single-workspace isolation. The alpha host requires Node `^24.22.3 || >=26.13.1`.
- Exercise MCP protocol negotiation across four supported protocol revisions; verify installed tarballs, stale detection, redaction and path rejection.
- Test real Codex CLI 0.150.0, 0.165.0 and 0.176.1 MCP discovery and 0.180.0 direct App Server calls. Verify Antigravity CLI 1.6.3 local registration, not authenticated model-selected calls. Historical Windows native Antigravity acceptance applies to the reviewed v0.2.1 runtime, not a fresh host test of this tarball.
- Version-neutral Chinese, English and Japanese documentation and installation instructions; explicitly select a verified package release and retain the DSH release-age caveat.

## [0.2.1] - 2026-12-23

### Security
- Reject hardlinked JSON and Markdown and existing linked export targets; check file identity and modification state before/after bounded reads. Never echo JSON syntax-error snippets.
- Create handoff files, temporary files, writer markers and rollback backups with POSIX mode 0600. Windows uses the directory's inherited ACL; choose a private workspace.
- Schema 1.3 records `fingerprints.worktreeMode` alongside existing SHA-256 values. Mode-only changes are stale when Git tracks the executable bit; different tracking policies or unknown modes are unverifiable. Read 1.0–1.2; legacy dirty snapshots are unverifiable until re-exported.
- Regression tests cover published CLI/MCP paths, hardlinks, malformed input, executable-bit changes, old schemas and backup permissions. Automated tests are not real Antigravity model sign-in validation.
- Parse URI authority boundaries across schemes (including database/cache/broker DSNs); mask whole userinfo with legal apostrophes, other sub-delimiters, percent escapes or repeated @ while preserving hosts. Accept previously exported pairs, including Schema 1.3, with newly detected credentials only after matching original canonical Markdown and raw JSON digest, never merely the redacted rendering; return redacted, unverifiable context and require re-export. Redaction remains best effort; review before sharing.
- Redact sensitive URL query and fragment values even when the key is partially or fully percent-encoded. Decode keys once using tolerant form-query semantics and case-insensitive matching without rewriting raw keys, unrelated parameters or order; never recursively decode URL values. Keep original-pair validation and unverifiable legacy import behavior. Cover shared core, CLI, real SDK MCP and installed tarballs.
- Unify the common sensitive-key pattern for quoted/unquoted text and URL query/fragment parameters; cover the established underscore, hyphen and concatenated aliases (including OAuth client secrets), retain URL-only keys, cover AWS temporary security-token queries, and preserve unrelated near-match parameter names. Independently generate alias/case/encoding regression cases, including actual installed CLI/SDK tests.
- Unify DSH native tool, slash command, CLI and MCP public errors; suppress untrusted unknown field names, raw JSON syntax fragments and unexpected exception text, while preserving stable codes and existing error protocols.

### Fixed
- Report the actual missing sibling `handoff.json` when loading Markdown without its JSON pair.
- Allow inactive default system-scope Git LFS declarations (Git for Windows/MinGit), expand unconditional system includes only for metadata discovery and preserve effective ignore rules. Inspect index and worktree filter attributes, with all executable Git configuration still isolated; active filters, unsupported config or uncertain attributes fail closed.
- Display unverified Git repository identity as unknown in Markdown while retaining the strict Schema 1.3 boolean and accepting only exact canonical legacy pair renderings. Normalize the static project-goal status label.
- Ignore blank stdio lines; terminate on malformed, unsafe or oversized wire input even if the client keeps stdin open. Close the transport and allow in-progress writes/rollback to settle; diagnostic output stays on stderr.
- Declare MCP output schemas for the three tools, including their structured error results, without changing the existing response contract.

### Documentation
- Record the user-supplied Windows Antigravity 2.42.0 native MCP acceptance and MinGit root-cause diagnosis for commit 76dbdae (21 real calls; Git current/stale/current blocked). The user-supplied retest of commit 386da3c5dfebad611210a9f8b61bbf37b03a980b subsequently passed 23 native MCP calls (current → stale → current, security boundaries and seven synthetic DSNs), with system config retained. Independent CLI/SDK filter checks were not native host calls. The user-supplied acceptance of commit b9d49e63832ddcea96829cdb8ff523e38cf14e6a recorded 43 native MCP calls passing the URI userinfo, safe errors, legacy pair and basic round-trip checks. The user-supplied acceptance of commit 6fdd8ddb23a021e074be4c8c27e0382e9c4ac877 recorded 17 native MCP calls passing encoded-query redaction, historical pairs and current/stale/current; it also identified a missing client-secret alias. The final approved commit `0bb952a` subsequently passed the maintainer-provided 12-call Windows Antigravity native MCP retest (sensitive aliases, normal parameters, historical pairing and basic round trip).
- Record the independent Antigravity Remote Agent Linux verification of v0.2.0 (37 standard checks passed, 11 native-host steps blocked, three code issues reproduced and a schema improvement suggested). Distinguish CLI/SDK tests from model-selected MCP calls; remote-only stdio loading is not assumed. v0.2.1 independently passed 70/70 Linux tests, the installed tarball and 7/7 post-merge CI jobs. Authenticated Codex model-selected calls and full three-host native-model interoperability remain unverified.

## [0.2.0] - 2026-12-23

### Added
- Host-independent core entrypoint and shared DSH/MCP tool schema; retain DSH native tools and slash commands.
- Standalone handoff-audit CLI for export (UTF-8 JSON stdin), import and verify; JSON results and separate error exit codes.
- Official MCP TypeScript SDK 1.32.3 local stdio server, exposing the same three tools without HTTP, sampling or remote services.
- Shared Agent Skill and per-platform installation/configuration examples for Codex and Google Antigravity, with Windows-first instructions and a bidirectional workflow.
- CLI, SDK wire-protocol, cross-adapter, malicious input and installed-tarball regressions; real DSH rc.2/rc.4 host tests retained and extended.
- Native macOS ARM64 and Intel CI, with real Codex App Server direct MCP calls on Linux and both Mac architectures. Antigravity CLI registration verified; authenticated model-selected calls and live three-platform model handoff remain pending.

### Security
- Explicit fixed local workspace, rechecked root identity, portable non-sensitive relative paths, bounded input, poison-key rejection, no concurrent MCP audit, and stdout reserved for protocol messages. No action commands from handoffs are executed.
- Preserve Schema 1.2 and legacy 1.0/1.1 reads; all existing Git isolation, redaction, pair, scope, hidden-index and recovery checks are retained.
- Host model and UI integration is not inferred from SDK clients; data returned to a host follows that host's own handling policies.

## [0.1.3] - 2026-12-22

### Security
- Preserve effective `core.excludesFile` and the default XDG global ignore file as bounded, inert rule data in the isolated Git environment. Fail closed on unsupported configuration, unreadable or unsafe rules; never restore executable configuration.
- Record and compare the repository-relative workspace identity (`git.workspacePath`, `.` at repository root), so a clean sibling directory cannot falsely match. No absolute device-specific path is used.
- Detect scoped assume-unchanged and skip-worktree index flags before status inspection; report unverified without modifying the user's index.
- Verify the canonical sibling Markdown for every explicitly selected JSON filename, including renamed files. Missing/unmarked pairs remain readable with an uncertainty warning; marked mismatches are rejected.

### Changed
- Export Schema 1.2; strictly read Schema 1.0/1.1, but missing workspace identity prevents a complete current verdict.
- Add independent regression coverage for all four audit findings and preserve the v0.1.2 security tests, three-language documentation and real DSH integration.

## [0.1.2] - 2026-12-22

### Security
- Isolate Git status/index inspection from repository, global and system executable configuration; disable external fsmonitor, hooks, lazy fetch and protocols. Unsupported filter/configuration or submodule states fail closed as unverified.
- Restrict changed-file paths, index fingerprints, file existence checks and verification details to the canonical current workspace, including when sibling directories share a repository.

### Fixed
- Bind newly exported Markdown to its JSON with a SHA-256 pair marker and verify the rendered Markdown; refuse mismatched new pairs and warn about legacy or incomplete pairs.
- Stage both files before publishing; coordinate readers/writers with an exclusive persistent marker and restore original files on ordinary publication failure. Interrupted or unsuccessful rollback requires manual recovery rather than silent import.
- Preserve Schema 1.1 and legacy 1.0 compatibility, all existing tools, and Chinese, English and Japanese documentation.
- Add regression tests for executable Git configuration, sibling-directory privacy, mixed or interrupted handoff pairs and failure recovery.

## [0.1.1] - 2026-12-22

### Fixed
- Isolate test fixtures outside the checkout so non-Git cases behave correctly in CI.
- Detect same-status dirty-file drift using bounded SHA-256 working-tree and index fingerprints.
- Return `unverifiable` for masked metadata, unavailable fingerprints, or unsafe paths instead of falsely returning `current`.
- Mask complete quoted passwords, cookie values and sensitive Git path/branch metadata before export.
- Validate the final document and both 1 MiB size limits before any output is written.
- Use bounded reads for selected JSON handoffs and refuse known credential-like paths.

### Changed
- Export schema 1.1; continue to import schema 1.0. Legacy dirty snapshots cannot establish content consistency.
- Clarify that caller-reported task and test evidence is not independently verified by the plugin (`evidenceOrigin`).
- Keep DSH 0.3.0-rc.2 / rc.4 compatibility and no runtime dependencies. Refresh Chinese, English and Japanese documentation.

## [0.1.0] - 2026-12-22

### Added

- Named `dsh-handoff-audit` (renamed from the working title `dsh-agent-handoff`)
  to avoid colliding with the already-published npm package
  `dsh-agent-handoff`.
- DSH Host plugin exposing three model-facing tools:
  - `handoff_export` — collects project, Git and workspace state and writes
    `HANDOFF.md` + `handoff.json` (schema `1.0`).
  - `handoff_import` — validates a user-selected handoff file and renders a
    clearly labelled untrusted context for the next Agent.
  - `handoff_verify` — read-only comparison of recorded Commit, branch, changed
    files and current working tree.
- Optional human slash commands `/handoff-export`, `/handoff-import` and
  `/handoff-verify`, registered only when the Host provides the `commands`
  service.
- Three-state provenance for every piece of information: `verified`, `stated`
  and `unverified`, with export-time enforcement that `verified` claims carry
  evidence.
- Local-only operation; no network access, no upload, no full environment or
  credential-file reading.
- Credential and sensitive-URL redaction for text fields; Markdown escaping for
  untrusted content; path confinement with directory-traversal and symlink
  rejection; bounded file sizes and array counts.
- Default no-overwrite behavior with explicit `overwrite: true` opt-in.
- TypeScript build, `node:test` unit/integration suite, real DSH host smoke
  test, real isolated-profile install/call/uninstall test, example handoff
  artifacts, localized README and detail/usage docs, GitHub Actions CI and
  release packaging workflow.
- Isolated-profile test boots two independent DSH processes: Agent A exports,
  Agent B imports, verifies, completes the next step from the imported context
  and verifies that the workspace is now stale.

### Compatibility

- Tested against DeepSeek Harness `0.3.0-rc.2` (local current) and
  `0.3.0-rc.4`.
- `engines.dsh`: `^0.3.0-rc.2`.
