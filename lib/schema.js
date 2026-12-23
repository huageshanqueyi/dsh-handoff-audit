/** Argument normalisation, handoff document construction and strict validation. */
import { HandoffError } from './errors.js';
import { sanitizeAndRedact, sanitizeText } from './redact.js';
import { ABSENT_WORKTREE, sensitiveMetadata } from './fingerprint.js';
import { HANDOFF_KIND, SCHEMA_VERSION, VERIFICATION_LEGEND, } from './types.js';
const VERIFICATION_VALUES = ['verified', 'stated', 'unverified'];
const TEST_RESULT_VALUES = ['passed', 'failed', 'unknown'];
const MAX_TEXT = 8_000;
const MAX_SHORT_TEXT = 500;
const MAX_EVIDENCE_ITEMS = 20;
const MAX_EVIDENCE_LENGTH = 2_000;
const MAX_LIST_ITEMS = 200;
const MAX_FILES = 5_000;
const MAX_ACCEPTANCE_ITEMS = 50;
const MAX_PATH_LENGTH = 4_096;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const COMMIT_PATTERN = /^[0-9a-f]{7,64}$/i;
const GIT_STATUS_PATTERN = /^[ MATDRCU?!]{2}$/;
function isRecord(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
function invalid(message, code = 'INVALID_ARGUMENT') {
    throw new HandoffError(code, message);
}
function requireRecord(value, field, code = 'INVALID_ARGUMENT') {
    if (!isRecord(value))
        invalid(`${field} 必须是对象。`, code);
    return value;
}
function assertKeys(value, field, allowed, required, code = 'INVALID_ARGUMENT') {
    const allowedSet = new Set(allowed);
    for (const key of Object.keys(value)) {
        if (!allowedSet.has(key))
            invalid(`${field} 包含未知字段（字段名已隐藏）。`, code);
    }
    for (const key of required) {
        if (!Object.hasOwn(value, key))
            invalid(`${field} 缺少必要字段 "${key}"。`, code);
    }
}
function cleanText(value, field, options) {
    if (typeof value !== 'string')
        invalid(`${field} 必须是字符串。`, options.code);
    const cleaned = sanitizeAndRedact(value);
    if (cleaned.redacted)
        options.track.redacted = true;
    const text = cleaned.text.trim();
    if (options.required && text.length === 0)
        invalid(`${field} 不能为空。`, options.code);
    if (text.length > options.max)
        invalid(`${field} 过长（最多 ${options.max} 字符）。`, options.code);
    return text;
}
function cleanOptionalText(value, field, options) {
    if (value === undefined || value === null)
        return null;
    const text = cleanText(value, field, { max: options.max, required: false, track: options.track, ...(options.code === undefined ? {} : { code: options.code }) });
    return text.length === 0 ? null : text;
}
function readVerification(value, field, defaultValue, code = 'INVALID_ARGUMENT') {
    if (value === undefined)
        return defaultValue;
    if (typeof value !== 'string' || !VERIFICATION_VALUES.includes(value)) {
        invalid(`${field} 必须是 verified、stated 或 unverified。`, code);
    }
    return value;
}
function readStringArray(value, field, options) {
    if (value === undefined || value === null)
        return [];
    const rawItems = typeof value === 'string' && options.allowString === true ? [value] : value;
    if (!Array.isArray(rawItems))
        invalid(`${field} 必须是字符串数组。`, options.code);
    if (rawItems.length > options.maxItems)
        invalid(`${field} 条目过多（最多 ${options.maxItems} 项）。`, options.code);
    const result = [];
    for (let index = 0; index < rawItems.length; index++) {
        const item = rawItems[index];
        if (typeof item !== 'string')
            invalid(`${field}[${index}] 必须是字符串。`, options.code);
        const cleaned = sanitizeAndRedact(item);
        if (cleaned.redacted)
            options.track.redacted = true;
        const text = cleaned.text.trim();
        if (text.length === 0)
            invalid(`${field}[${index}] 不能为空。`, options.code);
        if (text.length > options.maxLength)
            invalid(`${field}[${index}] 过长（最多 ${options.maxLength} 字符）。`, options.code);
        result.push(text);
    }
    return result;
}
function readEvidence(value, field, track, code = 'INVALID_ARGUMENT') {
    return readStringArray(value, field, {
        maxItems: MAX_EVIDENCE_ITEMS,
        maxLength: MAX_EVIDENCE_LENGTH,
        track,
        allowString: true,
        ...(code === 'INVALID_ARGUMENT' ? {} : { code }),
    });
}
function readClaim(value, field, options) {
    const record = requireRecord(value, field, options.code);
    const allowed = options.allowReason === true ? ['summary', 'reason', 'evidence', 'verification'] : ['summary', 'evidence', 'verification'];
    assertKeys(record, field, allowed, ['summary'], options.code);
    const summary = cleanText(record.summary, `${field}.summary`, { max: MAX_TEXT, required: true, track: options.track, ...(options.code === undefined ? {} : { code: options.code }) });
    const evidence = readEvidence(record.evidence, `${field}.evidence`, options.track, options.code);
    const verification = readVerification(record.verification, `${field}.verification`, 'stated', options.code);
    if (verification === 'verified' && evidence.length === 0) {
        throw new HandoffError('VERIFIED_REQUIRES_EVIDENCE', `${field} 标记为 verified，但未提供 evidence。请提供可复核证据，或将 verification 改为 stated。`);
    }
    return { summary, verification, evidence };
}
function readFailedApproach(value, field, track, code = 'INVALID_ARGUMENT') {
    const record = requireRecord(value, field, code);
    assertKeys(record, field, ['summary', 'reason', 'evidence', 'verification'], ['summary'], code);
    const summary = cleanText(record.summary, `${field}.summary`, { max: MAX_TEXT, required: true, track, ...(code === 'INVALID_ARGUMENT' ? {} : { code }) });
    const reason = cleanOptionalText(record.reason, `${field}.reason`, { max: MAX_TEXT, track, ...(code === 'INVALID_ARGUMENT' ? {} : { code }) });
    const evidence = readEvidence(record.evidence, `${field}.evidence`, track, code);
    const verification = readVerification(record.verification, `${field}.verification`, 'stated', code);
    if (verification === 'verified' && evidence.length === 0) {
        throw new HandoffError('VERIFIED_REQUIRES_EVIDENCE', `${field} 标记为 verified，但未提供 evidence。`);
    }
    return { summary, reason, verification, evidence };
}
function readTestRecord(value, field, track, code = 'INVALID_ARGUMENT') {
    const record = requireRecord(value, field, code);
    assertKeys(record, field, ['command', 'result', 'exitCode', 'summary', 'evidence', 'verification'], ['command', 'result'], code);
    const command = cleanText(record.command, `${field}.command`, { max: 2_000, required: true, track, ...(code === 'INVALID_ARGUMENT' ? {} : { code }) });
    if (typeof record.result !== 'string' || !TEST_RESULT_VALUES.includes(record.result)) {
        invalid(`${field}.result 必须是 passed、failed 或 unknown。`, code);
    }
    const result = record.result;
    let exitCode = null;
    if (record.exitCode !== undefined && record.exitCode !== null) {
        if (typeof record.exitCode !== 'number' || !Number.isInteger(record.exitCode)) {
            invalid(`${field}.exitCode 必须是整数或 null。`, code);
        }
        exitCode = record.exitCode;
    }
    const summary = cleanOptionalText(record.summary, `${field}.summary`, { max: MAX_TEXT, track, ...(code === 'INVALID_ARGUMENT' ? {} : { code }) });
    const evidence = readEvidence(record.evidence, `${field}.evidence`, track, code);
    const verification = readVerification(record.verification, `${field}.verification`, 'stated', code);
    if (verification === 'verified' && evidence.length === 0) {
        throw new HandoffError('VERIFIED_REQUIRES_EVIDENCE', `${field} 标记为 verified，但未提供 evidence。请附上测试输出摘要或其他可复核证据，或将 verification 改为 stated。`);
    }
    return { command, result, exitCode, summary, verification, evidence };
}
function readNextSteps(value, field, track, code = 'INVALID_ARGUMENT') {
    if (value === undefined || value === null)
        return [];
    if (!Array.isArray(value))
        invalid(`${field} 必须是数组。`, code);
    if (value.length > MAX_LIST_ITEMS)
        invalid(`${field} 条目过多（最多 ${MAX_LIST_ITEMS} 项）。`, code);
    return value.map((item, index) => {
        const itemField = `${field}[${index}]`;
        const record = requireRecord(item, itemField, code);
        assertKeys(record, itemField, ['task', 'acceptanceCriteria'], ['task'], code);
        const task = cleanText(record.task, `${itemField}.task`, { max: MAX_TEXT, required: true, track, ...(code === 'INVALID_ARGUMENT' ? {} : { code }) });
        const acceptanceCriteria = readStringArray(record.acceptanceCriteria, `${itemField}.acceptanceCriteria`, {
            maxItems: MAX_ACCEPTANCE_ITEMS,
            maxLength: MAX_TEXT,
            track,
            ...(code === 'INVALID_ARGUMENT' ? {} : { code }),
        });
        return { task, acceptanceCriteria };
    });
}
/** Validate and sanitise the model-facing handoff_export arguments. */
export function normalizeExportArgs(raw) {
    const input = requireRecord(raw, '参数');
    assertKeys(input, '参数', [
        'outputDir',
        'overwrite',
        'projectName',
        'projectGoal',
        'techStack',
        'sourceAgent',
        'completed',
        'tests',
        'incomplete',
        'failedApproaches',
        'blockers',
        'constraints',
        'nextSteps',
    ], ['projectGoal']);
    const track = { redacted: false };
    let outputDir = '.';
    if (input.outputDir !== undefined) {
        if (typeof input.outputDir !== 'string')
            invalid('outputDir 必须是字符串。');
        outputDir = input.outputDir.trim();
        if (outputDir.length === 0)
            invalid('outputDir 不能为空。');
        if (outputDir.length > 512)
            invalid('outputDir 过长（最多 512 字符）。');
    }
    let overwrite = false;
    if (input.overwrite !== undefined) {
        if (typeof input.overwrite !== 'boolean')
            invalid('overwrite 必须是布尔值。');
        overwrite = input.overwrite;
    }
    const projectGoal = cleanText(input.projectGoal, 'projectGoal', { max: MAX_TEXT, required: true, track });
    const projectName = cleanOptionalText(input.projectName, 'projectName', { max: 200, track });
    const sourceAgent = cleanOptionalText(input.sourceAgent, 'sourceAgent', { max: 100, track });
    const techStack = readStringArray(input.techStack, 'techStack', { maxItems: 50, maxLength: 200, track });
    const claims = (field) => {
        const rawList = input[field];
        if (rawList === undefined || rawList === null)
            return [];
        if (!Array.isArray(rawList))
            invalid(`${field} 必须是数组。`);
        if (rawList.length > MAX_LIST_ITEMS)
            invalid(`${field} 条目过多（最多 ${MAX_LIST_ITEMS} 项）。`);
        return rawList.map((item, index) => readClaim(item, `${field}[${index}]`, { track }));
    };
    const tests = [];
    if (input.tests !== undefined && input.tests !== null) {
        if (!Array.isArray(input.tests))
            invalid('tests 必须是数组。');
        if (input.tests.length > MAX_LIST_ITEMS)
            invalid(`tests 条目过多（最多 ${MAX_LIST_ITEMS} 项）。`);
        for (let index = 0; index < input.tests.length; index++) {
            tests.push(readTestRecord(input.tests[index], `tests[${index}]`, track));
        }
    }
    const failedApproaches = [];
    if (input.failedApproaches !== undefined && input.failedApproaches !== null) {
        if (!Array.isArray(input.failedApproaches))
            invalid('failedApproaches 必须是数组。');
        if (input.failedApproaches.length > MAX_LIST_ITEMS)
            invalid(`failedApproaches 条目过多（最多 ${MAX_LIST_ITEMS} 项）。`);
        for (let index = 0; index < input.failedApproaches.length; index++) {
            failedApproaches.push(readFailedApproach(input.failedApproaches[index], `failedApproaches[${index}]`, track));
        }
    }
    const constraints = readStringArray(input.constraints, 'constraints', { maxItems: MAX_LIST_ITEMS, maxLength: MAX_TEXT, track });
    const nextSteps = readNextSteps(input.nextSteps, 'nextSteps', track);
    return {
        outputDir,
        overwrite,
        ...(projectName === null ? {} : { projectName }),
        projectGoal,
        techStack,
        ...(sourceAgent === null ? {} : { sourceAgent }),
        completed: claims('completed'),
        tests,
        incomplete: claims('incomplete'),
        failedApproaches,
        blockers: claims('blockers'),
        constraints,
        nextSteps,
        redactionApplied: track.redacted,
    };
}
/** Construct the canonical current-schema document written to handoff.json. */
export function buildHandoffDocument(args, meta) {
    const document = {
        kind: HANDOFF_KIND,
        schemaVersion: SCHEMA_VERSION,
        evidenceOrigin: 'caller_reported',
        generatedAt: meta.generatedAt,
        ...(args.sourceAgent === undefined ? {} : { sourceAgent: args.sourceAgent }),
        project: {
            name: args.projectName ?? meta.projectName,
            isGitRepository: meta.git.isRepository,
            goal: { text: args.projectGoal, verification: 'stated' },
            techStack: args.techStack.map((name) => ({ name, verification: 'stated' })),
        },
        git: meta.git,
        completed: args.completed,
        tests: args.tests,
        incomplete: args.incomplete,
        failedApproaches: args.failedApproaches,
        blockers: args.blockers,
        constraints: args.constraints.map((text) => ({ text, verification: 'stated' })),
        nextSteps: args.nextSteps.map((step) => ({ ...step, verification: 'unverified' })),
        security: {
            redactionApplied: args.redactionApplied,
            rawConversationIncluded: false,
            fullCodeOrDiffIncluded: false,
            localOnly: true,
        },
        verificationLegend: { ...VERIFICATION_LEGEND },
    };
    return document;
}
function assertSafeRecordedPath(path, field, code) {
    if (path.length === 0 || path.length > MAX_PATH_LENGTH)
        invalid(`${field} 长度非法。`, code);
    if (path.includes('\0'))
        invalid(`${field} 包含非法 NUL 字符。`, code);
    if (/^(?:[A-Za-z]:|[\\/])/.test(path))
        invalid(`${field} 不能是绝对路径。`, code);
    if (path.split(/[\\/]+/).some((segment) => segment === '..'))
        invalid(`${field} 不允许包含 ".." 路径段。`, code);
}
function cleanRecordedText(value, field, track, max, code) {
    if (typeof value !== 'string')
        invalid(`${field} 必须是字符串。`, code);
    const cleaned = sanitizeAndRedact(value);
    if (cleaned.redacted)
        track.redacted = true;
    const text = cleaned.text.trim();
    if (text.length === 0 || text.length > max)
        invalid(`${field} 不能为空且长度不能超过 ${max}。`, code);
    return text;
}
function validateGitFiles(value, field, track, code, version) {
    if (!Array.isArray(value))
        invalid(`${field} 必须是数组。`, code);
    if (value.length > MAX_FILES)
        invalid(`${field} 条目过多（最多 ${MAX_FILES} 项）。`, code);
    return value.map((item, index) => {
        const itemField = `${field}[${index}]`;
        const record = requireRecord(item, itemField, code);
        assertKeys(record, itemField, ['path', 'status', 'staged', 'unstaged', 'untracked', 'conflicted', 'originalPath', ...(version !== '1.0' ? ['fingerprints'] : [])], ['path', 'status', 'staged', 'unstaged', 'untracked', 'conflicted', ...(version !== '1.0' ? ['fingerprints'] : [])], code);
        if (typeof record.path !== 'string')
            invalid(`${itemField}.path 必须是字符串。`, code);
        assertSafeRecordedPath(record.path, `${itemField}.path`, code);
        const rawPathSanitized = sanitizeText(record.path);
        assertSafeRecordedPath(rawPathSanitized, `${itemField}.path`, code);
        const pathMasked = sensitiveMetadata(record.path);
        const pathSanitized = pathMasked ? `[REDACTED PATH ${index + 1}]` : rawPathSanitized;
        if (pathMasked)
            track.redacted = true;
        if (typeof record.status !== 'string' || !GIT_STATUS_PATTERN.test(record.status)) {
            invalid(`${itemField}.status 必须是 Git 两字符状态码。`, code);
        }
        for (const boolField of ['staged', 'unstaged', 'untracked', 'conflicted']) {
            if (typeof record[boolField] !== 'boolean')
                invalid(`${itemField}.${boolField} 必须是布尔值。`, code);
        }
        const change = {
            path: pathSanitized,
            status: record.status,
            staged: record.staged,
            unstaged: record.unstaged,
            untracked: record.untracked,
            conflicted: record.conflicted,
        };
        if (record.originalPath !== undefined) {
            if (typeof record.originalPath !== 'string')
                invalid(`${itemField}.originalPath 必须是字符串。`, code);
            assertSafeRecordedPath(record.originalPath, `${itemField}.originalPath`, code);
            const original = sanitizeText(record.originalPath);
            assertSafeRecordedPath(original, `${itemField}.originalPath`, code);
            if (sensitiveMetadata(record.originalPath)) {
                track.redacted = true;
                change.originalPath = `[REDACTED ORIGINAL PATH ${index + 1}]`;
            }
            else
                change.originalPath = original;
        }
        if (version !== '1.0') {
            const fingerprints = requireRecord(record.fingerprints, `${itemField}.fingerprints`, code);
            assertKeys(fingerprints, `${itemField}.fingerprints`, ['index', 'worktree', ...(version === '1.3' ? ['worktreeMode'] : [])], ['index', 'worktree', ...(version === '1.3' ? ['worktreeMode'] : [])], code);
            const validHash = (value) => value === null || (typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
            if (!validHash(fingerprints.index) || !validHash(fingerprints.worktree))
                invalid('文件指纹必须是 SHA-256 十六进制字符串或 null。', code);
            const masked = pathMasked || (typeof record.originalPath === 'string' && sensitiveMetadata(record.originalPath));
            change.fingerprints = masked ? { index: null, worktree: null } : { index: fingerprints.index, worktree: fingerprints.worktree };
            if (version === '1.3') {
                const mode = fingerprints.worktreeMode;
                if (mode !== null && mode !== 'executable' && mode !== 'non-executable' && mode !== 'not-tracked' && mode !== 'absent')
                    invalid('无效的工作区可执行位。', code);
                if ((fingerprints.worktree === null && mode !== null) || (mode === 'absent') !== (fingerprints.worktree === ABSENT_WORKTREE))
                    invalid('工作区可执行位与内容指纹不一致。', code);
                change.fingerprints.worktreeMode = masked ? null : mode;
            }
        }
        return change;
    });
}
function validateGitSnapshot(value, track, code, version) {
    const git = requireRecord(value, 'git', code);
    assertKeys(git, 'git', ['verification', 'isRepository', 'branch', 'commit', 'shortCommit', 'detached', 'dirty', 'files', 'reason', ...(version !== '1.0' ? ['metadataRedacted'] : []), ...((version === '1.2' || version === '1.3') ? ['workspacePath'] : [])], ['verification', 'isRepository', 'branch', 'commit', 'shortCommit', 'detached', 'dirty', 'files', 'reason', ...(version !== '1.0' ? ['metadataRedacted'] : []), ...((version === '1.2' || version === '1.3') ? ['workspacePath'] : [])], code);
    if (git.verification !== 'verified' && git.verification !== 'unverified') {
        invalid('git.verification 必须是 verified 或 unverified。', code);
    }
    if (typeof git.isRepository !== 'boolean')
        invalid('git.isRepository 必须是布尔值。', code);
    if (version !== '1.0' && typeof git.metadataRedacted !== 'boolean')
        invalid('git.metadataRedacted 必须是布尔值。', code);
    const rawMetadataRedacted = git.metadataRedacted === true;
    const metadataTrack = { redacted: false };
    let workspacePath = null;
    if ((version === '1.2' || version === '1.3') && git.workspacePath !== null) {
        if (typeof git.workspacePath !== 'string' || git.workspacePath.length > 2048 ||
            (git.workspacePath !== '.' && (!git.workspacePath || /^(?:[A-Za-z]:|[\\/])/.test(git.workspacePath) ||
                git.workspacePath.includes('\\') || git.workspacePath.split('/').some(part => !part || part === '.' || part === '..')))) {
            invalid('git.workspacePath 必须是规范的仓库相对目录或 null。', code);
        }
        if (git.workspacePath.includes('\0'))
            invalid('git.workspacePath 含非法字符。', code);
        if (sensitiveMetadata(git.workspacePath)) {
            metadataTrack.redacted = true;
            track.redacted = true;
        }
        else
            workspacePath = git.workspacePath;
    }
    const verification = git.verification;
    if (verification === 'unverified') {
        if ((version === '1.2' || version === '1.3') && git.workspacePath !== null)
            invalid('无法核实 Git 时工作区范围必须为 null。', code);
        if (git.isRepository !== false)
            invalid('git.verification 为 unverified 时，git.isRepository 应为 false。', code);
        if (git.branch !== null || git.commit !== null || git.shortCommit !== null) {
            invalid('git.verification 为 unverified 时，分支与 Commit 必须为 null。', code);
        }
        if (typeof git.detached !== 'boolean')
            invalid('git.detached 必须是布尔值。', code);
        if (git.detached !== false)
            invalid('git.verification 为 unverified 时，git.detached 必须为 false。', code);
        if (git.dirty !== null)
            invalid('git.verification 为 unverified 时，git.dirty 必须为 null。', code);
        const files = validateGitFiles(git.files, 'git.files', metadataTrack, code, version);
        if (files.length !== 0)
            invalid('git.verification 为 unverified 时，git.files 必须为空数组。', code);
        if (typeof git.reason !== 'string' || git.reason.trim().length === 0) {
            invalid('git.verification 为 unverified 时必须说明原因 git.reason。', code);
        }
        const reason = sanitizeAndRedact(git.reason);
        if (reason.redacted)
            track.redacted = true;
        return {
            verification: 'unverified',
            isRepository: false,
            branch: null,
            commit: null,
            shortCommit: null,
            detached: git.detached,
            dirty: null,
            files: [],
            reason: reason.text.trim(),
            ...(version !== '1.0' ? { metadataRedacted: rawMetadataRedacted } : {}),
            ...((version === '1.2' || version === '1.3') ? { workspacePath: null } : {}),
        };
    }
    if (git.isRepository !== true)
        invalid('git.verification 为 verified 时，git.isRepository 必须为 true。', code);
    let branch = null;
    if (git.branch !== null) {
        if (typeof git.branch !== 'string' || git.branch.trim().length === 0 || git.branch.length > 255) {
            invalid('git.branch 必须是字符串或 null。', code);
        }
        if (sensitiveMetadata(git.branch)) {
            metadataTrack.redacted = true;
            branch = '[REDACTED BRANCH]';
        }
        else
            branch = git.branch;
    }
    let commit = null;
    let shortCommit = null;
    if (git.commit !== null) {
        if (typeof git.commit !== 'string' || !COMMIT_PATTERN.test(git.commit)) {
            invalid('git.commit 必须是 7-64 位十六进制 Commit。', code);
        }
        commit = git.commit.toLowerCase();
        if (git.shortCommit !== null) {
            if (typeof git.shortCommit !== 'string' || git.shortCommit.toLowerCase() !== commit.slice(0, 7)) {
                invalid('git.shortCommit 必须是 git.commit 的前 7 位。', code);
            }
            shortCommit = commit.slice(0, 7);
        }
        else {
            shortCommit = commit.slice(0, 7);
        }
    }
    else if (git.shortCommit !== null) {
        invalid('git.commit 为 null 时，git.shortCommit 也必须为 null。', code);
    }
    if (typeof git.detached !== 'boolean')
        invalid('git.detached 必须是布尔值。', code);
    if (git.detached === true && branch !== null)
        invalid('git.detached 为 true 时，git.branch 必须为 null。', code);
    if (git.detached === false && branch === null && commit !== null) {
        invalid('非 detached 且存在 Commit 时，git.branch 不能为 null。', code);
    }
    if (typeof git.dirty !== 'boolean')
        invalid('git.verification 为 verified 时，git.dirty 必须是布尔值。', code);
    const files = validateGitFiles(git.files, 'git.files', metadataTrack, code, version);
    if (git.dirty !== (files.length > 0))
        invalid('git.dirty 与 git.files 不一致。', code);
    if (git.reason !== null) {
        if (typeof git.reason !== 'string')
            invalid('git.reason 必须是字符串或 null。', code);
        const cleaned = sanitizeAndRedact(git.reason);
        if (cleaned.redacted)
            track.redacted = true;
    }
    if (metadataTrack.redacted)
        track.redacted = true;
    return { verification: 'verified', isRepository: true, branch, commit, shortCommit, detached: git.detached, dirty: git.dirty, files, reason: null, ...(version !== '1.0' || metadataTrack.redacted ? { metadataRedacted: rawMetadataRedacted || metadataTrack.redacted } : {}), ...((version === '1.2' || version === '1.3') ? { workspacePath } : {}) };
}
/** Strictly validate a parsed handoff.json as untrusted input. */
export function validateHandoffDocument(raw) {
    const code = 'INVALID_HANDOFF';
    const track = { redacted: false };
    const root = requireRecord(raw, '交接文件', code);
    if (root.kind !== HANDOFF_KIND)
        invalid('交接文件的 kind 必须是 "dsh-handoff-audit"。', 'INVALID_HANDOFF_KIND');
    if (root.schemaVersion !== SCHEMA_VERSION && root.schemaVersion !== '1.2' && root.schemaVersion !== '1.1' && root.schemaVersion !== '1.0') {
        throw new HandoffError('UNSUPPORTED_SCHEMA_VERSION', `不支持的交接文件 schemaVersion；当前支持 "1.0"、"1.1"、"1.2" 与 "${SCHEMA_VERSION}"。`);
    }
    const version = root.schemaVersion;
    assertKeys(root, '交接文件', ['kind', 'schemaVersion', 'generatedAt', 'sourceAgent', 'project', 'git', 'completed', 'tests', 'incomplete', 'failedApproaches', 'blockers', 'constraints', 'nextSteps', 'security', 'verificationLegend', ...(version !== '1.0' ? ['evidenceOrigin'] : [])], ['kind', 'schemaVersion', 'generatedAt', 'project', 'git', 'completed', 'tests', 'incomplete', 'failedApproaches', 'blockers', 'constraints', 'nextSteps', 'security', ...(version !== '1.0' ? ['evidenceOrigin'] : [])], code);
    if (version !== '1.0' && root.evidenceOrigin !== 'caller_reported')
        invalid('evidenceOrigin 必须是 caller_reported。', code);
    if (typeof root.generatedAt !== 'string' || root.generatedAt.length > 64 || !ISO_DATE.test(root.generatedAt) || !Number.isFinite(Date.parse(root.generatedAt))) {
        invalid('generatedAt 必须是有效的 ISO 8601 时间字符串。', code);
    }
    const generatedAt = root.generatedAt;
    let sourceAgent;
    if (root.sourceAgent !== undefined && root.sourceAgent !== null) {
        const value = cleanText(root.sourceAgent, 'sourceAgent', { max: 100, required: false, track, code });
        if (value.length > 0)
            sourceAgent = value;
    }
    const project = requireRecord(root.project, 'project', code);
    assertKeys(project, 'project', ['name', 'isGitRepository', 'goal', 'techStack'], ['name', 'isGitRepository', 'goal', 'techStack'], code);
    const projectName = cleanText(project.name, 'project.name', { max: 200, required: true, track, code });
    if (typeof project.isGitRepository !== 'boolean')
        invalid('project.isGitRepository 必须是布尔值。', code);
    const goal = requireRecord(project.goal, 'project.goal', code);
    assertKeys(goal, 'project.goal', ['text', 'verification'], ['text', 'verification'], code);
    const goalText = cleanText(goal.text, 'project.goal.text', { max: MAX_TEXT, required: true, track, code });
    if (goal.verification !== 'stated')
        invalid('project.goal.verification 必须为 stated。', code);
    if (!Array.isArray(project.techStack) || project.techStack.length > 50)
        invalid('project.techStack 必须是最多 50 项的数组。', code);
    const techStack = project.techStack.map((item, index) => {
        const field = `project.techStack[${index}]`;
        const record = requireRecord(item, field, code);
        assertKeys(record, field, ['name', 'verification'], ['name', 'verification'], code);
        const name = cleanText(record.name, `${field}.name`, { max: 200, required: true, track, code });
        if (record.verification !== 'stated')
            invalid(`${field}.verification 必须为 stated。`, code);
        return { name, verification: 'stated' };
    });
    const git = validateGitSnapshot(root.git, track, code, version);
    if (project.isGitRepository !== (git.verification === 'verified')) {
        invalid('project.isGitRepository 与 git.verification 不一致。', code);
    }
    const readClaimList = (field, mapper) => {
        const value = root[field];
        if (!Array.isArray(value))
            invalid(`${field} 必须是数组。`, code);
        if (value.length > MAX_LIST_ITEMS)
            invalid(`${field} 条目过多（最多 ${MAX_LIST_ITEMS} 项）。`, code);
        return value.map((item, index) => mapper(item, `${field}[${index}]`));
    };
    const completed = readClaimList('completed', (item, field) => readClaim(item, field, { track, code }));
    const incomplete = readClaimList('incomplete', (item, field) => readClaim(item, field, { track, code }));
    const blockers = readClaimList('blockers', (item, field) => readClaim(item, field, { track, code }));
    const failedApproaches = readClaimList('failedApproaches', (item, field) => readFailedApproach(item, field, track, code));
    const tests = readClaimList('tests', (item, field) => readTestRecord(item, field, track, code));
    if (!Array.isArray(root.constraints) || root.constraints.length > MAX_LIST_ITEMS)
        invalid('constraints 必须是最多 200 项的数组。', code);
    const constraints = root.constraints.map((item, index) => {
        const field = `constraints[${index}]`;
        const record = requireRecord(item, field, code);
        assertKeys(record, field, ['text', 'verification'], ['text', 'verification'], code);
        const text = cleanText(record.text, `${field}.text`, { max: MAX_TEXT, required: true, track, code });
        if (record.verification !== 'stated')
            invalid(`${field}.verification 必须为 stated。`, code);
        return { text, verification: 'stated' };
    });
    if (!Array.isArray(root.nextSteps) || root.nextSteps.length > MAX_LIST_ITEMS)
        invalid('nextSteps 必须是最多 200 项的数组。', code);
    const nextSteps = root.nextSteps.map((item, index) => {
        const field = `nextSteps[${index}]`;
        const record = requireRecord(item, field, code);
        assertKeys(record, field, ['task', 'acceptanceCriteria', 'verification'], ['task', 'acceptanceCriteria', 'verification'], code);
        const task = cleanText(record.task, `${field}.task`, { max: MAX_TEXT, required: true, track, code });
        const acceptanceCriteria = readStringArray(record.acceptanceCriteria, `${field}.acceptanceCriteria`, { maxItems: MAX_ACCEPTANCE_ITEMS, maxLength: MAX_TEXT, track, code });
        if (record.verification !== 'unverified')
            invalid(`${field}.verification 必须为 unverified。`, code);
        return { task, acceptanceCriteria, verification: 'unverified' };
    });
    const security = requireRecord(root.security, 'security', code);
    assertKeys(security, 'security', ['redactionApplied', 'rawConversationIncluded', 'fullCodeOrDiffIncluded', 'localOnly'], ['redactionApplied', 'rawConversationIncluded', 'fullCodeOrDiffIncluded', 'localOnly'], code);
    if (typeof security.redactionApplied !== 'boolean')
        invalid('security.redactionApplied 必须是布尔值。', code);
    if (security.rawConversationIncluded !== false)
        invalid('交接文件不得包含原始对话。', code);
    if (security.fullCodeOrDiffIncluded !== false)
        invalid('交接文件不得包含完整代码或 Git Diff。', code);
    if (security.localOnly !== true)
        invalid('交接文件必须声明 localOnly 为 true。', code);
    if (root.verificationLegend !== undefined) {
        const legend = requireRecord(root.verificationLegend, 'verificationLegend', code);
        assertKeys(legend, 'verificationLegend', ['verified', 'stated', 'unverified'], ['verified', 'stated', 'unverified'], code);
        for (const key of ['verified', 'stated', 'unverified']) {
            if (typeof legend[key] !== 'string')
                invalid(`verificationLegend.${key} 必须是字符串。`, code);
            // The imported legend is replaced by a fixed trusted dictionary, but
            // credentials in the original artifact still make it unsafe to share
            // or claim complete verification.
            if (sanitizeAndRedact(legend[key]).redacted)
                track.redacted = true;
        }
    }
    const document = {
        kind: HANDOFF_KIND,
        schemaVersion: version,
        ...(version !== '1.0' ? { evidenceOrigin: 'caller_reported' } : {}),
        generatedAt,
        ...(sourceAgent === undefined ? {} : { sourceAgent }),
        project: {
            name: projectName,
            isGitRepository: project.isGitRepository,
            goal: { text: goalText, verification: 'stated' },
            techStack,
        },
        git,
        completed,
        tests,
        incomplete,
        failedApproaches,
        blockers,
        constraints,
        nextSteps,
        security: {
            redactionApplied: security.redactionApplied,
            rawConversationIncluded: false,
            fullCodeOrDiffIncluded: false,
            localOnly: true,
        },
        verificationLegend: { ...VERIFICATION_LEGEND },
    };
    return { document, redactedDuringImport: track.redacted };
}
