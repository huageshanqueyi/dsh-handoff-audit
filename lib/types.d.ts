/** Public data shapes for handoff schema versions 1.0 through 1.3. */
export declare const SCHEMA_VERSION: "1.3";
export type SchemaVersion = '1.0' | '1.1' | '1.2' | typeof SCHEMA_VERSION;
export declare const HANDOFF_KIND: "dsh-handoff-audit";
export declare const MAX_HANDOFF_BYTES: number;
export type Verification = 'verified' | 'stated' | 'unverified';
export type TestResult = 'passed' | 'failed' | 'unknown';
export type CheckStatus = 'passed' | 'failed' | 'warning' | 'unverified';
export type VerifyVerdict = 'current' | 'stale' | 'unverifiable';
export interface EvidenceClaim {
    summary: string;
    verification: Verification;
    evidence: string[];
}
export interface FailedApproach {
    summary: string;
    reason: string | null;
    verification: Verification;
    evidence: string[];
}
export interface TestRecord {
    command: string;
    result: TestResult;
    exitCode: number | null;
    summary: string | null;
    verification: Verification;
    evidence: string[];
}
export type WorktreeMode = 'executable' | 'non-executable' | 'not-tracked' | 'absent' | null;
export interface GitFileChange {
    path: string;
    status: string;
    staged: boolean;
    unstaged: boolean;
    untracked: boolean;
    conflicted: boolean;
    originalPath?: string;
    /** SHA-256 fingerprints, null when not safely measurable; absent in legacy 1.0. */
    fingerprints?: {
        index: string | null;
        worktree: string | null;
        worktreeMode?: WorktreeMode;
    };
}
export interface GitSnapshot {
    verification: 'verified' | 'unverified';
    isRepository: boolean;
    branch: string | null;
    commit: string | null;
    shortCommit: string | null;
    detached: boolean;
    dirty: boolean | null;
    files: GitFileChange[];
    reason: string | null;
    /** Branch/path names were masked and cannot be fully compared. */
    metadataRedacted?: boolean;
    /** Repository-relative workspace directory ('.' at root); null if unavailable.
     * Absent in legacy schemas 1.0/1.1. Never an absolute path. */
    workspacePath?: string | null;
}
export interface HandoffDocument {
    kind: typeof HANDOFF_KIND;
    schemaVersion: SchemaVersion;
    generatedAt: string;
    sourceAgent?: string;
    /** Claims and test evidence are supplied by the caller, not independently verified. */
    evidenceOrigin?: 'caller_reported';
    project: {
        name: string;
        isGitRepository: boolean;
        goal: {
            text: string;
            verification: 'stated';
        };
        techStack: Array<{
            name: string;
            verification: 'stated';
        }>;
    };
    git: GitSnapshot;
    completed: EvidenceClaim[];
    tests: TestRecord[];
    incomplete: EvidenceClaim[];
    failedApproaches: FailedApproach[];
    blockers: EvidenceClaim[];
    constraints: Array<{
        text: string;
        verification: 'stated';
    }>;
    nextSteps: Array<{
        task: string;
        acceptanceCriteria: string[];
        verification: 'unverified';
    }>;
    security: {
        redactionApplied: boolean;
        rawConversationIncluded: false;
        fullCodeOrDiffIncluded: false;
        localOnly: true;
    };
    verificationLegend?: Record<Verification, string>;
}
export declare const VERIFICATION_LEGEND: Record<Verification, string>;
export interface ExportResult {
    ok: true;
    outputDir: string;
    markdownPath: string;
    jsonPath: string;
    schemaVersion: SchemaVersion;
    generatedAt: string;
    projectName: string;
    gitVerification: 'verified' | 'unverified';
    overwritten: boolean;
    redactionApplied: boolean;
    warnings: string[];
    summary: string;
}
export interface ImportResult {
    ok: true;
    sourcePath: string;
    schemaVersion: SchemaVersion;
    generatedAt: string;
    untrusted: true;
    verification: 'not_run';
    projectName: string;
    summary: string;
    warnings: string[];
    context: string;
}
export interface VerifyCheck {
    id: string;
    title: string;
    status: CheckStatus;
    detail: string;
    expected: string;
    actual: string;
}
export interface VerifyResult {
    verdict: VerifyVerdict;
    filePath: string;
    schemaVersion: SchemaVersion;
    generatedAt: string;
    summary: string;
    staleReasons: string[];
    warnings: string[];
    checks: VerifyCheck[];
}
