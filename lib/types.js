/** Public data shapes for handoff schema versions 1.0, 1.1 and 1.2. */
export const SCHEMA_VERSION = '1.2';
export const HANDOFF_KIND = 'dsh-handoff-audit';
export const MAX_HANDOFF_BYTES = 1024 * 1024;
export const VERIFICATION_LEGEND = {
    verified: '调用方声明有可复核证据（未独立验证）；Git 元数据由导出工具实际采集。',
    stated: '用户或 Agent 的陈述，导出工具未独立验证。',
    unverified: '尚未验证、无法核实，或仅为后续计划。',
};
