import type { ExportResult, HandoffDocument, ImportResult, VerifyResult } from './types.js';
/** Render the canonical HANDOFF.md artifact. */
export declare function renderHandoffMarkdown(document: HandoffDocument, legacyPresentation?: boolean): string;
/** Render the untrusted context returned by handoff_import. */
export declare function renderImportedContext(document: HandoffDocument, sourcePath: string, redactedDuringImport: boolean): string;
/** Render handoff_export's model-facing result. */
export declare function renderExportResult(result: ExportResult): string;
/** Render handoff_import's model-facing result. */
export declare function renderImportResult(result: ImportResult): string;
/** Render handoff_verify's read-only report. */
export declare function renderVerifyReport(result: VerifyResult): string;
