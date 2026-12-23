# Google Antigravity（反重力）安装指南 / Antigravity installation

使用 Antigravity 官方本地 stdio MCP 配置与同一份 Agent Skill，无需另一个 npm 包。此项目未在 Antigravity Marketplace 上架。Node.js 与 Git 要求同 Codex，适用于本地可访问目标项目的宿主。手机或 Web 的 Google Remote Agent 云端会话与连接本机的 Remote Control 不同：本地 stdio 插件不会自动带入云端会话。在 2026-12-23 的真实 Remote Agent Linux 环境中，容器内新写入的 MCP 配置未被当前会话动态发现；CLI fallback 和独立 SDK stdio 调用通过，但该云端会话的原生模型 MCP 调用未验证；Windows 本机原生 MCP 已通过用户提供的独立验收记录。不要为了云端调用而开放未经授权的网络服务或扩大工作区。

选择 [npm](https://www.npmjs.com/package/dsh-handoff-audit) 中已验证的版本或下载 [GitHub Release 安装包](https://github.com/huageshanqueyi/dsh-handoff-audit/releases)。推荐最新的已验证稳定版（至少 0.2.1），三个宿主使用同一插件版本。Schema 1.3 可以读取 1.0–1.2，但旧插件不一定支持新格式。不同版本的 Antigravity 配置和工具发现可能有差异，应查看对应宿主的官方说明与实际验收证据。

## 1. 安装本地包

按 [Codex 安装指南第 1 节](INSTALL-CODEX.md) 选择版本，安装到独立工具目录并设置 tool/workspace/entry/node（无需运行 Codex 命令）。其中 `latest` 可替换为准确的已验证版本号；检查脚本 `--version` 与其他 Agent 一致，更新相同版本的 Skill。

**历史验收证据（v0.2.1）：** 用户提供的 Windows Antigravity 2.42.0、Node 26.13.0、MinGit 2.56.1.windows.2 验收记录在最终获批提交 `0bb952a` 重新打包安装后完成 12 次模型原生 MCP 调用（export 3、import 4、verify 5）。覆盖敏感参数、正常参数、历史配对以及基本 current 核验。此前提交的 current → stale → current 与 LFS/金丝雀检查见 [跨平台测试范围](CROSS-AGENT.md)，不可将旧提交调用次数计入最终版本。

## 2. 注册 MCP

- IDE：Agent 面板菜单 → MCP Servers → Manage MCP Servers → View raw config。
- App：设置中的 MCP Servers，使用 Copy Config File Path 打开配置文件；如 Knowledge Work 布局隐藏 MCP Servers，切换 Software Engineering 布局。
- CLI：支持 `/mcp` 管理服务器及 `agy mcp` 命令。

Linux Antigravity CLI 1.6.3 已实际验证 `mcp add/list/remove` 与带空格、中文路径的参数保存。以下为 CLI 写法（用真实 Node、脚本及项目绝对路径替换示例；不支持 CLI 的旧宿主可使用下方 JSON）：

```sh
agy mcp add handoff_audit_project -- /absolute/node /absolute/installed/lib/cli.js mcp --workspace "/absolute/project"
agy mcp list
```

CLI 1.6.3 的注册检查不等同于模型原生调用。已登录宿主仍需完成 import → verify → export 验收。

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

Windows JSON 使用正斜杠或双反斜杠。请用实际 Node 路径（PowerShell：`(Get-Command node).Source`）和实际项目根路径替换示例；不要将整个盘符或混合工作区设为 MCP 根目录。Linux/macOS 用 `command -v node` 的绝对路径以及已安装脚本和项目路径。不用 npx（防止运行时下载）或 remote serverUrl。保存并重载/重启服务器；保持工具审批开启。CLI 可用 `agy mcp list` 检查。配置里没有 OAuth/密钥，也不存在 HTTP 端口。

## 3. 安装 Skill / 双向交接

复制已安装包的 `skills/handoff-audit` 目录至该项目的 `.agents/skills/handoff-audit/`，同 [Codex Skill 安装步骤](INSTALL-CODEX.md)。官方文档也支持全局 Skill 位置，但项目级最容易明确作用范围。重载 Skills 或新开会话，调用 `/handoff-audit`（宿主支持时）或明确要求使用 Skill。先 import → verify → 经用户授权继续 → export，再把两份文件交给 Codex/DSH。

If connection fails, check executable/script paths, workspace trust and permissions, rather than widening the root. Remove only the entry you created (CLI: `agy mcp remove handoff_audit_project`) and the copied skill to uninstall. This server has no telemetry or uploads; Antigravity itself may send tool results to its model according to host settings. Review the data before supplying a handoff.

Official references: [Antigravity MCP](https://antigravity.google/docs/mcp/), [Antigravity Skills](https://antigravity.google/docs/skills/), [Remote Agents](https://antigravity.google/docs/remote-agents/), [Plugins](https://antigravity.google/docs/plugins/). The independent Remote Agent test of v0.2.0 validated the CLI fallback and standalone SDK protocol, not native tool selection by the model. For authenticated local host calls, use the IDE, App or local CLI and verify the actual tool call; see [test scope](CROSS-AGENT.md).

## Windows MinGit / Git for Windows 核验注意事项

Windows 2.42.0 真实宿主验收（Node 26.13.0、MinGit 2.56.1.windows.2）的用户提供日志显示，系统配置默认的四项 LFS 声明及两个 include.path 被旧修复提交 76dbdae 拒绝。普通仓库不使用 LFS 时，本版本无需关闭系统配置；仅以只读配置发现解析系统无条件 include，在隔离配置中检查当前范围的索引与工作树属性（以及原生系统/全局属性数据），不加载 LFS 命令。有效忽略规则仍被保留。实际启用过滤器、无法确认属性或不支持的配置仍返回 unverifiable。

不要把 GIT_CONFIG_NOSYSTEM=1 加入常规 MCP 配置来绕过检查，也不要删除系统 Git/LFS 配置。复验应使用所选版本的实际打包产物、原有 MinGit 配置和已登录的 Antigravity 原生工具，验证 current → 修改普通源文件 → stale → overwrite 导出 → current；重复配对、路径、脱敏和过滤器防护测试；加入含单引号、百分号编码等 userinfo 的虚构 HTTPS/DSN，以及未知字段名和损坏 JSON 的安全错误测试。模型真实调用与 SDK 测试必须分开记录。
