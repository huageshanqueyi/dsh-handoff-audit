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
// Match complete quoted values, including spaces, escaped quotes and cookie separators.
const QUOTED_SECRET_KV = /\b(api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|secret|token|authorization|credential|session[_-]?id|cookie)(["']?\s*[:=]\s*)("(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?)/gi;
const COOKIE_ASSIGNMENT = /\b((?:Cookie|Set-Cookie)["']?\s*[:=]\s*)[^\r\n]*/gi;
const SECRET_KV = /\b(api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|secret|token|authorization|credential|session[_-]?id|cookie)\b(["']?\s*[:=]\s*["']?)(?!\[REDACTED)([^\s"'`,;]+)/gi;
const UNQUOTED_PASSWORD = /\b(password|passwd|pwd)(["']?\s*[:=]\s*)([^\r\n,;]+)/gi;
// URI schemes are not limited to HTTP: database, cache and message-broker
// DSNs also carry credentials. Mask the entire authority userinfo (including
// percent-encoded values or multiple @ characters) without changing the host.
const URL_PATTERN = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s<>"'`]+/gi;
const URL_USERINFO = /^([a-z][a-z0-9+.-]*:\/\/)[^/?#\s]+@/i;
const URL_SECRET_PARAM = /([?&#](?:access_token|refresh_token|id_token|token|api_key|apikey|key|secret|password|passwd|pwd|sig|signature|auth|session|cookie|code|x-amz-signature|x-amz-credential)=)[^&#\s]*/gi;
const ANSI = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001B\\))/g;
const DISALLOWED_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
const CHINESE_SECRET = /(密码|密钥|令牌)(\s*[:：=]\s*)[^\r\n]+/g;

function redactUrl(match: string): string {
	let result = match.replace(URL_USERINFO, '$1[REDACTED]@');
	result = result.replace(URL_SECRET_PARAM, '$1[REDACTED]');
	return result;
}

/**
 * Redact common credentials and sensitive URL parts from arbitrary text.
 * The function is idempotent and deterministic.
 */
export function redactSecrets(text: string): string {
	const held: string[] = [];
	const resolveHeld = (value: string): string => value.replace(/\uE000(\d+)\uE001/g, (_match, index: string) => held[Number(index)] ?? '[REDACTED]');
	const hold = (value: string): string => {
		const token = `\uE000${held.length}\uE001`;
		held.push(resolveHeld(value));
		return token;
	};
	const isHeld = (value: string): boolean => /^\uE000\d+\uE001/.test(value);
	let result = text;
	// Mask entire private-key blocks before any other pattern can hide markers.
	result = result.replace(PRIVATE_KEY_BLOCK, () => hold('[REDACTED PRIVATE KEY]'));
	result = result.replace(PRIVATE_KEY_OPEN, () => hold('[REDACTED PRIVATE KEY]'));
	// Process whole-value forms before replacing token-like substrings.
	result = result.replace(QUOTED_SECRET_KV, (_match, key: string, separator: string, value: string) =>
		`${key}${separator}${hold(value[0] + '[REDACTED]' + value[0])}`);
	result = result.replace(COOKIE_ASSIGNMENT, (_match, prefix: string) => `${prefix}${hold('[REDACTED]')}`);
	result = result.replace(JWT, () => hold('[REDACTED JWT]'));
	result = result.replace(KNOWN_TOKEN, () => hold('[REDACTED TOKEN]'));
	result = result.replace(AUTH_HEADER, (_match, prefix: string, scheme: string) => hold(`${prefix}${scheme} [REDACTED]`));
	result = result.replace(BEARER, (_match, scheme: string) => `${scheme} ${hold('[REDACTED]')}`);
	result = result.replace(COOKIE_HEADER, (_match, prefix: string) => `${prefix}${hold('[REDACTED]')}`);
	result = result.replace(URL_PATTERN, (match) => hold(redactUrl(match)));
	result = result.replace(UNQUOTED_PASSWORD, (match, key: string, separator: string, value: string) => {
		if (/^\uE000\d+\uE001\s*$/.test(value) || /^\[REDACTED(?: TOKEN| JWT| PRIVATE KEY)?\]\s*$/.test(value)) return match;
		return `${key}${separator}${hold('[REDACTED]')}`;
	});
	result = result.replace(SECRET_KV, (match, key: string, separator: string, value: string) => {
		if (isHeld(value) || /^(?:Bearer|Basic|Token)$/i.test(value)) return match;
		return `${key}${separator}${hold('[REDACTED]')}`;
	});
	result = result.replace(CHINESE_SECRET, (_match, key: string, separator: string) => `${key}${separator}${hold('[REDACTED]')}`);
	return result.replace(/\uE000(\d+)\uE001/g, (_match, index: string) => held[Number(index)] ?? '[REDACTED]');
}

/**
 * Normalise line endings, strip terminal escape sequences and invisible
 * control characters, and remove a leading UTF-8 BOM.
 */
export function sanitizeText(text: string): string {
	const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
	return normalized.replace(ANSI, '').replace(DISALLOWED_CONTROL, '');
}

export interface SanitizedText {
	text: string;
	redacted: boolean;
}

/** Sanitise untrusted text, then redact credentials and note whether anything changed. */
export function sanitizeAndRedact(text: string): SanitizedText {
	const sanitized = sanitizeText(text);
	const redacted = redactSecrets(sanitized);
	return { text: redacted, redacted: redacted !== sanitized };
}
