# Google Antigravity（反重力）安装指南 / Antigravity installation

使用 Antigravity 官方本地 stdio MCP 配置与同一份 Agent Skill，无需另一个 npm 包。此项目未在 Antigravity Marketplace 上架。Node.js 与 Git 要求同 Codex，适用于本地可访问目标项目的宿主。手机或 Web 的 Google Remote Agent 云端会话与连接本机的 Remote Control 不同：本地 stdio 插件不会自动带入云端会话。在 2026-12-23 的真实 Remote Agent Linux 环境中，容器内新写入的 MCP 配置未被当前会话动态发现；CLI fallback 和独立 SDK stdio 调用通过，但原生模型 MCP 调用仍待本机验证。不要为了云端调用而开放未经授权的网络服务或扩大工作区。

v0.2.1 尚未发布；如测试该修复分支，请先在仓库执行 npm ci、npm pack，再将安装命令中的 npm 包名替换为生成的 v0.2.1 本地 tgz。三个宿主均需升级后才能读取 Schema 1.3。

## 1. 安装本地包

按 [Codex 安装指南第 1 节](INSTALL-CODEX.md) 使用 PowerShell 7 或 POSIX shell 执行 npm install、设置 tool/workspace/entry/node、验证版本的步骤即可（无需运行 Codex 命令）。v0.2.0 已发布至 npm 与 GitHub Release；请使用固定版本 `dsh-handoff-audit@0.2.0` 或下载对应 Release tgz。真实 CLI 已验证安装和 MCP 配置注册。用户提供的 Windows 2.42.0 已登录模型验收日志（修复前 76dbdae）确认三个原生工具和 21 次调用；Git 核验未通过，在固定提交 386da3c5dfebad611210a9f8b61bbf37b03a980b 的用户提供复验日志中，已登录模型完成 23 次原生 MCP 调用及 current → stale → current，MinGit 系统配置保持不变。此次后续 URI/错误边界修复仍须以新提交和实际打包产物重新验收。

## 2. 注册 MCP

- IDE：Agent 面板菜单 → MCP Servers → Manage MCP Servers → View raw config。
- App：设置中的 MCP Servers，使用 Copy Config File Path 打开配置文件；如 Knowledge Work 布局隐藏 MCP Servers，切换 Software Engineering 布局。
- CLI：支持 `/mcp` 管理服务器及 `agy mcp` 命令。

官方文档列出用户级 `~/.gemini/config/mcp_config.json`，项目级 `<workspace>/.agents/mcp_config.json`；Windows 以实际用户目录为准。优先使用受信任的项目配置，或为每个项目命名独立服务器。将 [JSON 示例](../examples/antigravity-mcp.json) 合并到现有 `mcpServers`（不要覆盖其他条目），替换三处真实绝对路径，例如：

```json
{
  "mcpServers": {
    "handoff_audit_project": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/Tools/handoff-audit/node_modules/dsh-handoff-audit/lib/cli.js", "mcp", "--workspace", "C:/Projects/my project"],
      "timeoutSeconds": 120
    }
  }
}
```

Windows JSON 使用正斜杠或双反斜杠。Linux/macOS 用 `command -v node` 的绝对路径以及已安装脚本和项目路径。不用 npx（防止运行时下载）或 remote serverUrl。保存并重载/重启服务器；保持工具审批开启。CLI 可用 `agy mcp list` 检查。配置里没有 OAuth/密钥，也不存在 HTTP 端口。

## 3. 安装 Skill / 双向交接

复制已安装包的 `skills/handoff-audit` 目录至该项目的 `.agents/skills/handoff-audit/`，同 [Codex Skill 安装步骤](INSTALL-CODEX.md)。官方文档也支持全局 Skill 位置，但项目级最容易明确作用范围。重载 Skills 或新开会话，调用 `/handoff-audit`（宿主支持时）或明确要求使用 Skill。先 import → verify → 经用户授权继续 → export，再把两份文件交给 Codex/DSH。

If connection fails, check executable/script paths, workspace trust and permissions, rather than widening the root. Remove only the entry you created (CLI: `agy mcp remove handoff_audit_project`) and the copied skill to uninstall. This server has no telemetry or uploads; Antigravity itself may send tool results to its model according to host settings. Review the data before supplying a handoff.

Official references: [Antigravity MCP](https://antigravity.google/docs/mcp/), [Antigravity Skills](https://antigravity.google/docs/skills/), [Remote Agents](https://antigravity.google/docs/remote-agents/), [Plugins](https://antigravity.google/docs/plugins/). The independent Remote Agent test of v0.2.0 validated the CLI fallback and standalone SDK protocol, not native tool selection by the model. For authenticated local host calls, use the IDE, App or local CLI and verify the actual tool call; see [test scope](CROSS-AGENT.md).

## Windows MinGit / Git for Windows 核验注意事项

Windows 2.42.0 真实宿主验收（Node 26.13.0、MinGit 2.56.1.windows.2）的用户提供日志显示，系统配置默认的四项 LFS 声明及两个 include.path 被旧修复提交 76dbdae 拒绝。普通仓库不使用 LFS 时，本分支无需关闭系统配置；仅以只读配置发现解析系统无条件 include，在隔离配置中检查当前范围的索引与工作树属性（以及原生系统/全局属性数据），不加载 LFS 命令。有效忽略规则仍被保留。实际启用过滤器、无法确认属性或不支持的配置仍返回 unverifiable。

不要把 GIT_CONFIG_NOSYSTEM=1 加入常规 MCP 配置来绕过检查，也不要删除系统 Git/LFS 配置。复验应使用本分支的实际打包产物、原有 MinGit 配置和已登录的 Antigravity 原生工具，验证 current → 修改普通源文件 → stale → overwrite 导出 → current；重复配对、路径、脱敏和过滤器防护测试；加入含单引号、百分号编码等 userinfo 的虚构 HTTPS/DSN，以及未知字段名和损坏 JSON 的安全错误测试。模型真实调用与 SDK 测试必须分开记录。
