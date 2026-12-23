/** Pair integrity without changing the strict JSON schema. Not an authenticity signature. */
import { createHash } from 'node:crypto';
import { renderHandoffMarkdown } from './markdown.js';
export const PAIR_LOCK = '.dsh-handoff-write.lock';
const MARKER = 'dsh-handoff-pair-v1';
function normalize(value) { return value.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); }
// Sort object keys recursively so whitespace, BOM, property ordering and CRLF in
// the serialized JSON do not invalidate an otherwise identical document.
function canonical(value) {
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value);
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    const record = value;
    return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}
function digest(value) {
    return createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}
export function renderPairedMarkdown(document) {
    const body = renderHandoffMarkdown(document);
    return body + '\n<!-- ' + MARKER + ': ' + digest(document) + ' -->\n';
}
export function checkPair(markdown, parsed, document, redactedDuringImport = false) {
    const text = normalize(markdown);
    const matchesBody = (body, candidate) => body === renderHandoffMarkdown(candidate).trimEnd() ||
        body === renderHandoffMarkdown(candidate, true).trimEnd();
    if (!text.includes(MARKER))
        return matchesBody(text.trimEnd(), document) ? 'legacy' : 'legacy_mismatch';
    const match = text.match(/\n<!-- dsh-handoff-pair-v1: ([a-f0-9]{64}) -->\n?$/);
    if (!match || match[1] !== digest(parsed))
        return 'mismatch';
    const markdownBody = text.slice(0, match.index).trimEnd();
    if (!redactedDuringImport)
        return matchesBody(markdownBody, document) ? 'matched' : 'mismatch';
    // A valid older exporter could have included URI credentials that are now
    // redacted on import. The raw parsed value has already passed strict schema
    // validation in loadHandoff. Only compare its original rendering in memory,
    // never return it. Require the exact raw digest AND canonical body; even a
    // matching old pair (including earlier Schema 1.3 exporters) is uncertain.
    // Never accept a body matched only after redaction; it would hide tampering.
    if (redactedDuringImport) {
        try {
            if (matchesBody(markdownBody, parsed))
                return 'legacy_redacted';
        }
        catch { /* Raw legacy shape could not be rendered; fail closed. */ }
    }
    return 'mismatch';
}
