/** Public data shapes for handoff schema version 1.0. */
export const SCHEMA_VERSION = '1.0';
export const HANDOFF_KIND = 'dsh-handoff-audit';
export const MAX_HANDOFF_BYTES = 1024 * 1024;
export const VERIFICATION_LEGEND = {
    verified: '有可复核证据，或由导出工具实际采集（如 Git 状态）。',
    stated: '用户或 Agent 的陈述，导出工具未独立验证。',
    unverified: '尚未验证、无法核实，或仅为后续计划。',
};
