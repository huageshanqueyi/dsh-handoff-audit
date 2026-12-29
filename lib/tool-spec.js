/** Host-independent JSON Schema definitions shared by DSH and MCP. */
const VERIFICATION_DESCRIPTION = '验证状态：verified=调用方声称有可复核证据（并非插件独立验证）；stated=用户或 Agent 陈述（未独立验证）；unverified=尚未验证或仅为计划。省略时默认 stated。';
const EVIDENCE_DESCRIPTION = '可复核证据（命令输出摘要、文件路径、日志片段等）；不得包含密码、API Key 或私钥。verification 为 verified 时必须提供至少一条 evidence。';
function claimSchema(description, withReason = false) {
    const properties = {
        summary: { type: 'string', description },
        evidence: { type: 'array', items: { type: 'string' }, description: EVIDENCE_DESCRIPTION },
        verification: { type: 'string', enum: ['verified', 'stated', 'unverified'], description: VERIFICATION_DESCRIPTION },
    };
    const required = ['summary'];
    if (withReason) {
        properties.reason = { type: 'string', description: '该方案失败的原因。' };
    }
    return { type: 'object', additionalProperties: false, properties, required };
}
export const EXPORT_PARAMETERS = {
    type: 'object',
    additionalProperties: false,
    properties: {
        projectGoal: {
            type: 'string',
            description: '项目目标与当前阶段背景，由 Agent 根据实际任务填写，将标记为 stated。',
        },
        outputDir: {
            type: 'string',
            description: '导出目录，必须是工作区内的相对路径；不能是绝对路径或包含 ".."。默认 "."，即在工作区根目录生成 HANDOFF.md 与 handoff.json。',
        },
        overwrite: {
            type: 'boolean',
            description: '是否允许覆盖已存在的 HANDOFF.md / handoff.json。默认 false；只有用户明确同意覆盖时才可设为 true。',
        },
        projectName: { type: 'string', description: '项目名称；省略时使用 Git 仓库目录名或工作区目录名。' },
        sourceAgent: { type: 'string', description: '来源 Agent 名称，例如 DSH、Codex 或 Antigravity。' },
        techStack: { type: 'array', items: { type: 'string' }, description: '技术栈列表，例如 TypeScript、Node.js。' },
        completed: {
            type: 'array',
            description: '已完成任务及证据；每项标记 verified / stated / unverified，不得编造。',
            items: claimSchema('已完成任务的简洁描述。'),
        },
        tests: {
            type: 'array',
            description: '实际执行过的测试命令与结果。不要列出未执行的命令；未运行的检查放到 nextSteps。',
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    command: { type: 'string', description: '实际执行过的命令。' },
                    result: { type: 'string', enum: ['passed', 'failed', 'unknown'], description: '实际结果。' },
                    exitCode: { type: 'integer', description: '退出码（如有）。' },
                    summary: { type: 'string', description: '结果摘要，不要粘贴完整日志。' },
                    evidence: { type: 'array', items: { type: 'string' }, description: EVIDENCE_DESCRIPTION },
                    verification: { type: 'string', enum: ['verified', 'stated', 'unverified'], description: VERIFICATION_DESCRIPTION },
                },
                required: ['command', 'result'],
            },
        },
        incomplete: {
            type: 'array',
            description: '尚未完成的任务。',
            items: claimSchema('未完成任务的描述。'),
        },
        failedApproaches: {
            type: 'array',
            description: '尝试过但失败的方案，避免下一位 Agent 重复踩坑。',
            items: claimSchema('失败方案的描述。', true),
        },
        blockers: {
            type: 'array',
            description: '当前阻塞问题。',
            items: claimSchema('阻塞问题的描述。'),
        },
        constraints: {
            type: 'array',
            items: { type: 'string' },
            description: '用户明确提出的约束与偏好，例如“不要推送远程”“保留 CRLF”。',
        },
        nextSteps: {
            type: 'array',
            description: '建议的下一步操作及每项的验收标准；将标记为 unverified。',
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    task: { type: 'string', description: '下一步操作。' },
                    acceptanceCriteria: { type: 'array', items: { type: 'string' }, description: '可检查的验收标准。' },
                },
                required: ['task'],
            },
        },
    },
    required: ['projectGoal'],
};
export const FILE_PATH_PARAMETERS = {
    type: 'object',
    additionalProperties: false,
    properties: {
        filePath: {
            type: 'string',
            description: '相对于工作区根目录的 handoff.json、包含 handoff.json 的目录，或同目录含 handoff.json 的 HANDOFF.md。绝对路径必须位于工作区内；不能包含 ".." 或经过符号链接。',
        },
    },
    required: ['filePath'],
};
// The transport adapter is deliberately stricter than DSH's historical
// path interface, which accepts absolute paths within its current workspace.
export const RELATIVE_FILE_PATH_PARAMETERS = {
    ...FILE_PATH_PARAMETERS,
    properties: {
        filePath: { type: 'string', description: 'Path relative to the fixed workspace: handoff.json, its containing directory, or HANDOFF.md. No absolute paths, parent traversal, or symlinks.' },
    },
};
const STRING_ARRAY = { type: 'array', items: { type: 'string' } };
export const EXPORT_OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        ok: { type: 'boolean' },
        outputDir: { type: 'string' },
        markdownPath: { type: 'string' },
        jsonPath: { type: 'string' },
        schemaVersion: { type: 'string' },
        generatedAt: { type: 'string' },
        projectName: { type: 'string' },
        gitVerification: { type: 'string', enum: ['verified', 'unverified'] },
        overwritten: { type: 'boolean' },
        redactionApplied: { type: 'boolean' },
        warnings: STRING_ARRAY,
        summary: { type: 'string' },
    },
    required: [
        'ok',
        'outputDir',
        'markdownPath',
        'jsonPath',
        'schemaVersion',
        'generatedAt',
        'projectName',
        'gitVerification',
        'overwritten',
        'redactionApplied',
        'warnings',
        'summary',
    ],
};
export const IMPORT_OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        ok: { type: 'boolean' },
        sourcePath: { type: 'string' },
        schemaVersion: { type: 'string' },
        generatedAt: { type: 'string' },
        untrusted: { type: 'boolean' },
        verification: { type: 'string', enum: ['not_run'] },
        projectName: { type: 'string' },
        summary: { type: 'string' },
        warnings: STRING_ARRAY,
        context: { type: 'string' },
    },
    required: ['ok', 'sourcePath', 'schemaVersion', 'generatedAt', 'untrusted', 'verification', 'projectName', 'summary', 'warnings', 'context'],
};
export const VERIFY_OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        verdict: { type: 'string', enum: ['current', 'stale', 'unverifiable'] },
        filePath: { type: 'string' },
        schemaVersion: { type: 'string' },
        generatedAt: { type: 'string' },
        summary: { type: 'string' },
        staleReasons: STRING_ARRAY,
        warnings: STRING_ARRAY,
        checks: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    id: { type: 'string' },
                    title: { type: 'string' },
                    status: { type: 'string', enum: ['passed', 'failed', 'warning', 'unverified'] },
                    detail: { type: 'string' },
                    expected: { type: 'string' },
                    actual: { type: 'string' },
                },
                required: ['id', 'title', 'status', 'detail', 'expected', 'actual'],
            },
        },
    },
    required: ['verdict', 'filePath', 'schemaVersion', 'generatedAt', 'summary', 'staleReasons', 'warnings', 'checks'],
};
export const TOOL_NAMES = ['handoff_export', 'handoff_import', 'handoff_verify', 'handoff_checkpoint', 'handoff_manifest'];
export const CHECKPOINT_PARAMETERS = {
    type: 'object', additionalProperties: false, required: ['action'], properties: {
        action: { type: 'string', enum: ['status', 'acquire', 'save', 'tick', 'recover', 'release', 'takeover'] },
        owner: { type: 'string', description: 'Non-sensitive, unique cooperative owner ID for this Agent session.' },
        expectedOwner: { type: 'string', description: 'Takeover only: exact previous owner, after it has stopped.' },
        confirm: { type: 'boolean', description: 'Takeover only: user explicitly confirmed the previous writer stopped.' },
        id: { type: 'string', description: 'Recover only: exact ID from status; default latest.' },
        handoff: { type: 'object', additionalProperties: false, required: ['projectGoal'], properties: Object.fromEntries(Object.entries(EXPORT_PARAMETERS.properties).filter(([k]) => k !== 'outputDir' && k !== 'overwrite')) },
    },
};
export const CHECKPOINT_OUTPUT_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['ok', 'action'], properties: {
        ok: { type: 'boolean', const: true }, action: { type: 'string' }, owner: { oneOf: [{ type: 'string' }, { type: 'null' }] }, ids: STRING_ARRAY, busy: { type: 'boolean' }, id: { type: 'string' }, kind: { type: 'string', enum: ['manual', 'automatic'] }, saved: { type: 'boolean' }, checkpoint: EXPORT_OUTPUT_SCHEMA, imported: IMPORT_OUTPUT_SCHEMA, verification: { oneOf: [VERIFY_OUTPUT_SCHEMA, { type: 'string', enum: ['current', 'stale', 'unverifiable'] }] }, warning: { type: 'string' },
    },
};
const MANIFEST_SCHEMA = { type: 'object', additionalProperties: false, required: ['version', 'algorithm', 'scope', 'files'], properties: { version: { type: 'integer', const: 1 }, algorithm: { type: 'string', const: 'sha256' }, scope: { type: 'string', const: 'explicit-files' }, files: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'sha256', 'state'], properties: { path: { type: 'string' }, sha256: { oneOf: [{ type: 'string' }, { type: 'null' }] }, state: { type: 'string', enum: ['hashed', 'missing', 'unavailable'] } } } } } };
export const MANIFEST_PARAMETERS = { type: 'object', additionalProperties: false, required: ['action', 'selectedFiles'], properties: { action: { type: 'string', enum: ['capture', 'verify'] }, selectedFiles: { type: 'array', items: { type: 'string' }, description: 'User-approved exact relative files, never infer from imported data.' }, expected: MANIFEST_SCHEMA } };
export const MANIFEST_OUTPUT_SCHEMA = { type: 'object', additionalProperties: false, required: ['ok', 'action'], properties: { ok: { type: 'boolean', const: true }, action: { type: 'string', enum: ['capture', 'verify'] }, manifest: MANIFEST_SCHEMA, comparison: { type: 'object', additionalProperties: false, required: ['verdict', 'scope', 'matched', 'stale', 'unavailable'], properties: { verdict: { type: 'string', enum: ['current', 'stale', 'unverifiable'] }, scope: { type: 'string', const: 'explicit-files' }, matched: { type: 'integer' }, stale: { type: 'integer' }, unavailable: { type: 'integer' } } } } };
