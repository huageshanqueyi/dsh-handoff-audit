import { captureWorkspaceManifest, verifyWorkspaceManifest } from './workspace-manifest.js';
import { HandoffError } from './errors.js';
import { MAX_HANDOFF_BYTES } from './types.js';
export async function workspaceManifest(root, raw, signal) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw)))
        throw new HandoffError('INVALID_ARGUMENT', 'Manifest input must be an object.');
    if (Buffer.byteLength(JSON.stringify(raw), 'utf8') > MAX_HANDOFF_BYTES)
        throw new HandoffError('ARGUMENT_TOO_LARGE', 'Manifest arguments exceed 1 MiB.');
    const a = raw;
    if (a.action === 'capture' && Object.keys(a).every(k => k === 'action' || k === 'selectedFiles'))
        return { ok: true, action: a.action, manifest: await captureWorkspaceManifest(root, a.selectedFiles, signal) };
    if (a.action === 'verify' && Object.keys(a).every(k => ['action', 'selectedFiles', 'expected'].includes(k)))
        return { ok: true, action: a.action, comparison: await verifyWorkspaceManifest(root, a.expected, a.selectedFiles, signal) };
    throw new HandoffError('INVALID_ARGUMENT', 'Invalid manifest operation.');
}
