/**
 * Text sanitising and credential redaction shared by export, import and
 * verification. Everything in a handoff file is treated as untrusted text.
 */
const PRIVATE_KEY_OPEN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g;
const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const KNOWN_TOKEN = /\b(?:sk-(?:proj-|svcacct-|ant-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,})\b/g;
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const AUTH_HEADER = /\b(Authorization\s*[:=]\s*)(Bearer|Basic|Token)\s+[^\s"'`<>]+/gi;
const COOKIE_HEADER = /^(\s*(?:Cookie|Set-Cookie)\s*:\s*).*$/gim;
// Single source of truth for the common credential-key vocabulary. Keep the
// optional underscore/hyphen spellings in all three contexts; the URI-only
// keys below deliberately do not broaden generic prose assignments.
const COMMON_SECRET_KEY = 'api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|secret|token|authorization|credential|session[_-]?id|cookie|set-cookie';
// Match complete quoted values, including spaces, escaped quotes and cookie separators.
const QUOTED_SECRET_KV = new RegExp(String.raw `\b(${COMMON_SECRET_KEY})(["']?\s*[:=]\s*)("(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?)`, 'gi');
const COOKIE_ASSIGNMENT = /\b((?:Cookie|Set-Cookie)["']?\s*[:=]\s*)[^\r\n]*/gi;
const SECRET_KV = new RegExp(String.raw `\b(${COMMON_SECRET_KEY})\b(["']?\s*[:=]\s*["']?)(?!\[REDACTED)([^\s"'\x60,;]+)`, 'gi');
const UNQUOTED_PASSWORD = /\b(password|passwd|pwd)(["']?\s*[:=]\s*)([^\r\n,;]+)/gi;
// URI schemes are not limited to HTTP: database, cache and message-broker
// DSNs also carry credentials. Mask the entire authority userinfo (including
// percent-encoded values or multiple @ characters) without changing the host.
// RFC 3986 permits apostrophes and other sub-delimiters in userinfo.
// Scan URI components instead of treating quoted prose as URI syntax.
const URI_SCHEME = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\//gi;
const URI_END = /[\s<>"`\\]/;
const AUTHORITY_END = /[/?#]/;
const URL_ONLY_SECRET_KEY = 'key|sig|signature|auth|session|code|x-amz-signature|x-amz-credential|x-amz-security-token';
const URL_SECRET_KEY = new RegExp(`^(?:${COMMON_SECRET_KEY}|${URL_ONLY_SECRET_KEY})$`, 'i');
const URL_PARAM_START = /[?&#]([^?&#=\s]*)=/g;
const ANSI = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001B\\))/g;
const DISALLOWED_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
const CHINESE_SECRET = /(密码|密钥|令牌)(\s*[:：=]\s*)[^\r\n]+/g;
/**
 * Walk URI spans in arbitrary text. For the authority pass, a second scheme
 * starts its own span even inside a query or adjacent quoted expression. For
 * whole-query masking, keep nested URIs within the outer span. Each span is
 * scanned at most once per pass, without URL canonicalisation or decoding
 * entire URI spans (which could change hosts or split percent-encoded data).
 */
function mapUris(text, transform, splitNested = true) {
    const starts = [...text.matchAll(URI_SCHEME)];
    const parts = [];
    let cursor = 0;
    for (let i = 0; i < starts.length; i++) {
        const start = starts[i];
        const index = start.index;
        if (index < cursor)
            continue;
        const schemeLength = start[0].length;
        const limit = splitNested ? starts[i + 1]?.index ?? text.length : text.length;
        let end = index + schemeLength;
        while (end < limit && !URI_END.test(text[end]))
            end++;
        parts.push(text.slice(cursor, index), transform(text.slice(index, end), schemeLength));
        cursor = end;
    }
    parts.push(text.slice(cursor));
    return parts.join('');
}
function redactAuthority(uri, schemeLength) {
    let end = schemeLength;
    while (end < uri.length && !AUTHORITY_END.test(uri[end]))
        end++;
    const authority = uri.slice(schemeLength, end);
    // RFC userinfo excludes literal @, but permissive DSN parsers commonly
    // accept it. Conservatively mask everything before the last authority @,
    // never @ in a path, query or fragment. Do not decode percent escapes.
    const at = authority.lastIndexOf('@');
    if (at === -1)
        return uri;
    return uri.slice(0, schemeLength) + '[REDACTED]@' + authority.slice(at + 1) + uri.slice(end);
}
/**
 * Identify sensitive query/fragment keys using form-query decoding exactly
 * once (percent escapes, + as space, tolerant of malformed escapes/UTF-8).
 * Preserve the original raw key and all delimiters; do not parse/reserialize
 * the whole URI or decode its values. A literal nested URI can have its own
 * query start, so do not consume a non-sensitive parameter's value here.
 */
function redactUrlParams(uri, hold) {
    const parts = [];
    let cursor = 0;
    for (const match of uri.matchAll(URL_PARAM_START)) {
        const start = match.index;
        if (start < cursor)
            continue;
        const key = match[1];
        const decodedKey = new URLSearchParams('k=' + key).get('k') ?? '';
        const valueStart = start + match[0].length;
        if (!URL_SECRET_KEY.test(decodedKey)) {
            // Protect the whole non-sensitive *name* from generic text rules
            // matching its suffix (e.g. not-cookie or custom-token). Still
            // mask recognizable token/JWT material in a name as before.
            // Leave its value visible to subsequent literal nested-URI scans.
            const safeKey = key.replace(JWT, '[REDACTED JWT]').replace(KNOWN_TOKEN, '[REDACTED TOKEN]');
            parts.push(uri.slice(cursor, start + 1), hold(safeKey + '='));
            cursor = valueStart;
            continue;
        }
        let end = valueStart;
        while (end < uri.length && uri[end] !== '&' && uri[end] !== '#')
            end++;
        // Hold the raw key as well as its masked value so generic text patterns
        // (especially Cookie assignments) cannot consume following parameters.
        parts.push(uri.slice(cursor, start + 1), hold(key + '=[REDACTED]'));
        cursor = end;
    }
    parts.push(uri.slice(cursor));
    return parts.join('');
}
/**
 * Redact common credentials and sensitive URL parts from arbitrary text.
 * The function is idempotent and deterministic.
 */
export function redactSecrets(text) {
    const held = [];
    const resolveHeld = (value) => value.replace(/\uE000(\d+)\uE001/g, (_match, index) => held[Number(index)] ?? '[REDACTED]');
    const hold = (value) => {
        const token = `\uE000${held.length}\uE001`;
        held.push(resolveHeld(value));
        return token;
    };
    const isHeld = (value) => /^\uE000\d+\uE001/.test(value);
    let result = text;
    // Mask entire private-key blocks before any other pattern can hide markers.
    result = result.replace(PRIVATE_KEY_BLOCK, () => hold('[REDACTED PRIVATE KEY]'));
    result = result.replace(PRIVATE_KEY_OPEN, () => hold('[REDACTED PRIVATE KEY]'));
    // Mask authority before generic key/value patterns can split userinfo.
    result = mapUris(result, redactAuthority);
    // Mask URL parameters before generic whole-value patterns. Keep nested
    // URI values in the outer span so sensitive URL-valued parameters are
    // masked in full, including any embedded host or path.
    result = mapUris(result, uri => redactUrlParams(uri, hold), false);
    // Process whole-value forms before replacing token-like substrings.
    result = result.replace(QUOTED_SECRET_KV, (_match, key, separator, value) => `${key}${separator}${hold(value[0] + '[REDACTED]' + value[0])}`);
    result = result.replace(COOKIE_ASSIGNMENT, (_match, prefix) => `${prefix}${hold('[REDACTED]')}`);
    result = result.replace(JWT, () => hold('[REDACTED JWT]'));
    result = result.replace(KNOWN_TOKEN, () => hold('[REDACTED TOKEN]'));
    result = result.replace(AUTH_HEADER, (_match, prefix, scheme) => hold(`${prefix}${scheme} [REDACTED]`));
    result = result.replace(BEARER, (_match, scheme) => `${scheme} ${hold('[REDACTED]')}`);
    result = result.replace(COOKIE_HEADER, (_match, prefix) => `${prefix}${hold('[REDACTED]')}`);
    // Protect URI spans from prose key/value patterns; the URL-specific pass
    // already masked their sensitive parameters and generic token patterns.
    result = mapUris(result, uri => hold(uri), false);
    result = result.replace(UNQUOTED_PASSWORD, (match, key, separator, value) => {
        if (/^\uE000\d+\uE001\s*$/.test(value) || /^\[REDACTED(?: TOKEN| JWT| PRIVATE KEY)?\]\s*$/.test(value))
            return match;
        return `${key}${separator}${hold('[REDACTED]')}`;
    });
    result = result.replace(SECRET_KV, (match, key, separator, value) => {
        if (isHeld(value) || /^(?:Bearer|Basic|Token)$/i.test(value))
            return match;
        return `${key}${separator}${hold('[REDACTED]')}`;
    });
    result = result.replace(CHINESE_SECRET, (_match, key, separator) => `${key}${separator}${hold('[REDACTED]')}`);
    return result.replace(/\uE000(\d+)\uE001/g, (_match, index) => held[Number(index)] ?? '[REDACTED]');
}
/**
 * Normalise line endings, strip terminal escape sequences and invisible
 * control characters, and remove a leading UTF-8 BOM.
 */
export function sanitizeText(text) {
    const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    return normalized.replace(ANSI, '').replace(DISALLOWED_CONTROL, '');
}
/** Sanitise untrusted text, then redact credentials and note whether anything changed. */
export function sanitizeAndRedact(text) {
    const sanitized = sanitizeText(text);
    const redacted = redactSecrets(sanitized);
    return { text: redacted, redacted: redacted !== sanitized };
}
