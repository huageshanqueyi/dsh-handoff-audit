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
export function checkPair(markdown, parsed, document) {
    const text = normalize(markdown);
    const body = renderHandoffMarkdown(document);
    if (!text.includes(MARKER))
        return text.trimEnd() === body.trimEnd() ? 'legacy' : 'legacy_mismatch';
    const match = text.match(/\n<!-- dsh-handoff-pair-v1: ([a-f0-9]{64}) -->\n?$/);
    if (!match || match[1] !== digest(parsed) || text.slice(0, match.index).trimEnd() !== body.trimEnd())
        return 'mismatch';
    return 'matched';
}
