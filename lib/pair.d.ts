import type { HandoffDocument } from './types.js';
export declare const PAIR_LOCK = ".dsh-handoff-write.lock";
export declare function renderPairedMarkdown(document: HandoffDocument): string;
export declare function checkPair(markdown: string, parsed: unknown, document: HandoffDocument): 'matched' | 'legacy' | 'legacy_mismatch' | 'mismatch';
