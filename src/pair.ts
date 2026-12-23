/** Pair integrity without changing the strict JSON schema. Not an authenticity signature. */
import { createHash } from 'node:crypto';
import { renderHandoffMarkdown } from './markdown.js';
import type { HandoffDocument } from './types.js';

export const PAIR_LOCK = '.dsh-handoff-write.lock';
const MARKER = 'dsh-handoff-pair-v1';
function normalize(value: string): string { return value.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); }
// Sort object keys recursively so whitespace, BOM, property ordering and CRLF in
// the serialized JSON do not invalidate an otherwise identical document.
function canonical(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
	const record = value as Record<string, unknown>;
	return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}
function digest(value: unknown): string {
	return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
export function renderPairedMarkdown(document: HandoffDocument): string {
	const body = renderHandoffMarkdown(document);
	return body + '\n<!-- ' + MARKER + ': ' + digest(document) + ' -->\n';
}
export function checkPair(markdown: string, parsed: unknown, document: HandoffDocument, redactedDuringImport = false): 'matched' | 'legacy' | 'legacy_mismatch' | 'legacy_redacted' | 'mismatch' {
	const text = normalize(markdown);
	const matchesBody = (body: string, candidate: HandoffDocument) =>
		body === renderHandoffMarkdown(candidate).trimEnd() ||
		body === renderHandoffMarkdown(candidate, true).trimEnd();
	if (!text.includes(MARKER)) return matchesBody(text.trimEnd(), document) ? 'legacy' : 'legacy_mismatch';
	const match = text.match(/\n<!-- dsh-handoff-pair-v1: ([a-f0-9]{64}) -->\n?$/);
	if (!match || match[1] !== digest(parsed)) return 'mismatch';
	const markdownBody = text.slice(0, match.index).trimEnd();
	if (!redactedDuringImport) return matchesBody(markdownBody, document) ? 'matched' : 'mismatch';
	// A valid older exporter could have included URI credentials that are now
	// redacted on import. The raw parsed value has already passed strict schema
	// validation in loadHandoff. Only compare its original rendering in memory,
	// never return it. Require the exact raw digest AND canonical body; even a
	// matching old pair (including earlier Schema 1.3 exporters) is uncertain.
	// Never accept a body matched only after redaction; it would hide tampering.
	if (redactedDuringImport) {
		try {
			if (matchesBody(markdownBody, parsed as HandoffDocument)) return 'legacy_redacted';
		} catch { /* Raw legacy shape could not be rendered; fail closed. */ }
	}
	return 'mismatch';
}
