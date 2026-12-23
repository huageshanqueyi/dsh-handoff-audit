# OpenAI Codex 安装指南 / Codex installation

本项目使用 Codex 官方支持的本地 stdio MCP 与 Agent Skill；不是已上架的 Codex 插件。Codex CLI、桌面客户端或扩展的本地配置依宿主版本而异。要求本机 Node.js 22.19+ (22.x) 或 24+、Git、可访问项目的 Codex；不需要在本服务中配置 API Key。

从 [npm](https://www.npmjs.com/package/dsh-handoff-audit) 选择经验证的版本，或下载 [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases) 中对应的 tgz 离线使用（安装依赖时可能仍需要 registry / 已有缓存）。至少使用 0.2.1，三个宿主推荐安装同一版本。Schema 1.3 兼容读取 1.0–1.2，旧版不一定能读取新格式；兼容范围和验收证据见 [跨平台测试范围](CROSS-AGENT.md)。

## 1. 选择版本并安装到独立工具目录（Windows 优先）

运行 `npm view dsh-handoff-audit dist-tags.latest` 或 `npm view dsh-handoff-audit versions --json` 查看版本。下方默认安装 npm 的 `latest`；先核对该版兼容性与安全说明，如需可复现的安装或匹配其他 Agent，请把 `latest` 改成已确认的准确版本号。也可将安装命令中的整个 package spec 替换为对应 Release tgz 路径（或从该版本发布标签构建）。PowerShell 7（将 $workspace 替换为实际项目路径）：

```powershell
$tool = Join-Path $HOME "Tools/handoff-audit"
$workspace = "C:\Projects\my project"
npm install --prefix $tool --ignore-scripts dsh-handoff-audit@latest
$entry = Join-Path $tool "node_modules/dsh-handoff-audit/lib/cli.js"
$node = (Get-Command node).Source
& $node $entry --version
codex mcp add handoff_audit_project -- $node $entry mcp --workspace $workspace
codex mcp list
```

安装后核对 `--version` 的结果，确保与其他 Agent 一致。如果已有同名 MCP 配置，检查并保留原绑定范围，不要重复注册；升级包后更新同版 Skill 并重载宿主。安装依赖时 npm 可能访问 registry；启动后服务不访问网络。直接启动 node（不使用 npx/.cmd 或 shell 包装器），避免每次启动下载或 Windows 命令行转义问题。

Linux/macOS：

```sh
tool="$HOME/.local/share/handoff-audit"
workspace="/absolute/path/to/project"
npm install --prefix "$tool" --ignore-scripts dsh-handoff-audit@latest
entry="$tool/node_modules/dsh-handoff-audit/lib/cli.js"
node "$entry" --version
codex mcp add handoff_audit_project -- "$(command -v node)" "$entry" mcp --workspace "$workspace"
codex mcp list
```

如需在普通终端直接运行 `handoff-audit`，可由用户主动执行 `npm install -g --ignore-scripts <本地 tgz 路径>`；否则使用上面的 `node` 与 `$entry`。

如果 `codex` CLI 不在 PATH（例如只安装了桌面应用），可以直接使用下面的 TOML 配置。若 Windows 的 `git` 不在 PATH，请先确认 Git for Windows 或已有 MinGit 可运行，并让 MCP 进程能找到 Git。先在实际项目目录执行 `git rev-parse --show-toplevel`；非 Git 目录仍可导出，但不能获得完整核验结果，不要盲目初始化整个磁盘或综合目录。

## 2. 手工配置（可选）

在 `~/.codex/config.toml`（Windows: `%USERPROFILE%/.codex/config.toml`）或宿主支持的受信任项目配置中合并 [TOML 示例](../examples/codex-mcp.toml)。替换 node、已安装脚本与项目的绝对路径。每个项目独立 server 名称；不要将根目录或整个用户目录设置为 workspace。重启/重新加载 Codex，确认三项工具。若当前工作区切换，先确保 MCP 固定根目录与当前项目完全对应。全局注册不会自动切换工作区；切换项目需要显式重新配置或使用不同名称。勿把含个人绝对路径的配置提交到共享仓库。

## 3. 安装共享 Skill

在已安装包的 `skills/handoff-audit/SKILL.md` 中检查内容，再将整个目录复制到目标项目的 `.agents/skills/handoff-audit/`。例如 PowerShell（已有目录时先核对，避免覆盖自定义 Skill）：

```powershell
New-Item -ItemType Directory -Force "$workspace/.agents/skills" | Out-Null
Copy-Item -Recurse "$tool/node_modules/dsh-handoff-audit/skills/handoff-audit" "$workspace/.agents/skills/"
```

Linux/macOS: `mkdir -p "$workspace/.agents/skills"; cp -R "$tool/node_modules/dsh-handoff-audit/skills/handoff-audit" "$workspace/.agents/skills/"`。新开会话，要求使用 handoff-audit Skill。先 import，再 verify；只在人工确认后进行 overwrite。配置和 Skill 安装会影响 Git 状态，安装后再生成快照，或使用事先约定的忽略规则。

## 4. 核验与排错

查看工具列表有 `handoff_export`、`handoff_import`、`handoff_verify`（宿主可能加 server 前缀）。向 Agent 明确指定项目及相对文件路径。若没有工具，检查 node/脚本绝对路径、当前项目、宿主信任及 MCP 配置；不要通过扩大权限解决。CLI fallback (from the installed local prefix, no global PATH modification): `node "$entry" verify --workspace "$workspace" --file handoff/handoff.json`。

Remove a global registration with `codex mcp remove handoff_audit_project`; remove only the copied Skill when no longer needed. No account login is required by the MCP server itself. A Codex model-backed session is subject to its own network, policies and data handling; MCP results are returned to the host.

Official references: [Codex MCP](https://developers.openai.com/codex/mcp), [Codex skills](https://developers.openai.com/codex/skills), [Plugin architecture](https://developers.openai.com/plugins/concepts/plugins). See [cross-agent walkthrough](CROSS-AGENT.md). Host-specific validation is documented there; SDK tests alone do not certify Codex UI behavior.
