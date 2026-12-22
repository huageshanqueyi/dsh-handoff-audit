/** Public data shapes for handoff schema version 1.0. */
export declare const SCHEMA_VERSION: "1.0";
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
export interface GitFileChange {
    path: string;
    status: string;
    staged: boolean;
    unstaged: boolean;
    untracked: boolean;
    conflicted: boolean;
    originalPath?: string;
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
}
export interface HandoffDocument {
    kind: typeof HANDOFF_KIND;
    schemaVersion: typeof SCHEMA_VERSION;
    generatedAt: string;
    sourceAgent?: string;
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
    schemaVersion: typeof SCHEMA_VERSION;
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
    schemaVersion: typeof SCHEMA_VERSION;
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
    schemaVersion: typeof SCHEMA_VERSION;
    generatedAt: string;
    summary: string;
    staleReasons: string[];
    warnings: string[];
    checks: VerifyCheck[];
}
