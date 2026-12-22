import { type EvidenceClaim, type FailedApproach, type GitSnapshot, type HandoffDocument, type TestRecord } from './types.js';
export interface NormalizedExportArgs {
    outputDir: string;
    overwrite: boolean;
    projectName?: string;
    projectGoal: string;
    techStack: string[];
    sourceAgent?: string;
    completed: EvidenceClaim[];
    tests: TestRecord[];
    incomplete: EvidenceClaim[];
    failedApproaches: FailedApproach[];
    blockers: EvidenceClaim[];
    constraints: string[];
    nextSteps: Array<{
        task: string;
        acceptanceCriteria: string[];
    }>;
    redactionApplied: boolean;
}
/** Validate and sanitise the model-facing handoff_export arguments. */
export declare function normalizeExportArgs(raw: unknown): NormalizedExportArgs;
export interface HandoffMeta {
    generatedAt: string;
    git: GitSnapshot;
    projectName: string;
}
/** Construct the canonical current-schema document written to handoff.json. */
export declare function buildHandoffDocument(args: NormalizedExportArgs, meta: HandoffMeta): HandoffDocument;
export interface ValidatedHandoff {
    document: HandoffDocument;
    redactedDuringImport: boolean;
}
/** Strictly validate a parsed handoff.json as untrusted input. */
export declare function validateHandoffDocument(raw: unknown): ValidatedHandoff;
