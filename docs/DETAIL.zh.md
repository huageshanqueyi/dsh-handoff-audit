# 交接审计（dsh-handoff-audit）


**v0.2.1 安全更新**：新增硬链接防护、无原文回显的 JSON 错误、POSIX 0600 文件/临时/备份权限，以及 Schema 1.3 可执行位核验。Windows 使用所在目录的 ACL，请选择私有工作区。兼容读取 1.0–1.2；旧版有改动的快照缺少可执行位，返回 unverifiable；两端 Git 均不追踪可执行位时不检查，策略不同或无法确认时返回 unverifiable。

DSH / Codex / Antigravity: [platform installation & cross-agent workflow](CROSS-AGENT.md). Shared core, native DSH tools, CLI and local stdio MCP. Schema 1.3 adds worktree mode validation; reads 1.0–1.2.

`dsh-handoff-audit` 为 DeepSeek Harness（DSH）提供跨 AI Agent 的开发任务交接能力：在使用 DSH、Codex 或 Claude Code 开发同一项目时，导出一份标准交接文件，让另一个 Agent 在不依赖原始会话的情况下理解项目进度、约束、失败尝试和下一步任务。

它不是聊天记录导出器，也不迁移账号、Cookie 或密钥。

## 提供的能力

- `handoff_export`：采集当前仓库名称、分支、HEAD Commit、Git 状态与改动文件清单；接收项目目标、已完成工作及证据、实际执行过的测试、未完成任务、失败方案、阻塞、用户约束和下一步计划；生成 `HANDOFF.md` 与带 `schemaVersion` 的 `handoff.json`。
- `handoff_import`：读取用户选定的 `handoff.json`（也可选择包含它的目录，或同目录带 `handoff.json` 的 `HANDOFF.md`），校验格式、版本、大小和必要字段，并生成带“不可信数据”声明的结构化上下文。
- `handoff_verify`：只读对比交接时记录的 Commit、分支、改动文件与当前 Git 状态，报告是否过期、记录中的文件是否缺失，以及是否存在未提交改动；不修改或还原任何文件。
- 可选斜杠指令：当宿主提供 `commands` 服务时注册 `/handoff-export`、`/handoff-import` 和 `/handoff-verify`。

## 三种信息状态

所有交接内容都区分：

- `verified`：调用方声明有可复核证据，必须附带 `evidence`；插件不会独立执行测试或验证任务声明。Git 元数据由工具采集。
- `stated`：用户或 Agent 的陈述，工具未独立验证。未特别标注的 Agent 输入默认归为 `stated`。
- `unverified`：尚未验证、无法核实，或仅为后续计划。`nextSteps` 始终标记为 `unverified`。

非 Git 工作区仍可导出基础交接，但 Git 信息会标为 `unverified` 并说明原因；不得编造 Commit、测试通过记录或发布结果。

## 安全模型

- 默认本地离线运行，不上传项目、日志或交接文档，也不发起网络请求。
- 仅读取 Git 元数据、调用方提供的摘要，以及工作区内允许的改动普通文件字节以计算指纹；不会导出字节内容。已知凭据型路径（如 `.env`、私钥、credentials）及符号链接不读取内容，不主动收集环境变量或账号凭据。
- 不导出原始对话、完整代码或 Git Diff。
- 对输入文本应用常见凭据、私钥块、Token 与敏感 URL 的脱敏；对 Markdown 中的用户内容做实体转义。 脱敏是尽力识别而非完整保证；分享交接文件前务必人工检查。
- 文件访问限制在工作区内：拒绝目录穿越、绝对路径越界、符号链接逃逸，固定文件名并限制 1 MiB 交接文件大小与数组条目数量。
- 导入内容仅作为不可信数据处理，不执行其中的命令，不把其中的文字当作系统指令，不自动恢复其他平台的原生历史会话。
- 默认不覆盖已有 `HANDOFF.md` / `handoff.json`；只有显式传入 `overwrite: true`（或斜杠指令 JSON 中的 `"overwrite": true`）才替换。

## 已知限制

- 核验比较 Commit、分支、文件清单和改动文件的暂存区与工作区 SHA-256 指纹，即使 Git 状态码不变也能发现内容漂移。旧版 1.0 的改动文件、敏感路径、符号链接和不可安全读取的文件会返回 `unverifiable`（存在确定的不一致时仍返回 `stale`）。
- **Git 安全隔离**：状态和索引检查使用临时、最小化配置，禁止外部过滤器、fsmonitor、钩子和网络协议。只读取配置以发现有效的全局忽略规则（`core.excludesFile` 或 XDG 默认 ignore），以受限字节副本保留规则，不恢复可执行配置；遇到不可读、特殊文件、相对配置路径或超过 8 MiB 的规则，以及自定义过滤器、include、无法复现的索引或子模块状态时返回 `unverified` / `unverifiable`，不会执行仓库命令。
- **子目录边界**：仅采集当前工作区内的改动和暂存区指纹，核验忽略旧记录中的越界路径且不展示其名称；Commit 与分支仍属于整个仓库。Schema 1.2 新增 `git.workspacePath`（仓库相对工作区，根目录为 `.`），不同子目录不得判为一致；Schema 1.0/1.1 或脱敏导致范围缺失时返回 `unverifiable`。不会记录设备绝对路径。
- **隐藏索引标记**：在当前工作区检测 `assume-unchanged` 与 `skip-worktree`；发现标记即返回 `unverified` / `unverifiable`，不修改原索引。
- **交接文件配对**：新导出的 Markdown 含 JSON 的 SHA-256 配对标记，导入和核验同时校验内容；不一致的新文件对会被拒绝。所有 JSON 文件名（包括自定义名称）都核验同目录 HANDOFF.md。缺失或无标记的文件仍可读取，但明确提示并不得判为完全一致。该标记不是数字签名。
- **中断恢复**：写入前暂存两个文件并创建 `.dsh-handoff-write.lock`；普通覆盖失败会尝试恢复旧文件。若写入中断或恢复失败，保留标记阻止导入。确认没有导出进程后，检查同目录隐藏的 `.bak` 备份，恢复或移走不完整文件，移除标记并重新导出；两文件并非原子事务。
- 新导出使用 schema `1.3`；兼容读取 `1.0`、`1.1`、`1.2`，但 1.0/1.1 缺少工作区身份，1.2 已记录工作区身份但缺少可执行位证据。旧版本插件无法读取新版文件。不支持恢复 Codex / Claude Code 原生会话。
- 不负责云同步、UI 面板、账号/密钥迁移，也不导入 Codex/Claude Code 的原生会话记录。
- 仅支持模型通过工具或用户通过斜杠指令主动触发；不会自动后台导出。

## 安装与使用

在 DSH 中把插件目录或 `.tgz` 安装到目标 profile，例如：

```sh
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

请将示例中的 `X.Y.Z` 替换为下载或构建的实际包版本（为获得安全修复，至少使用 0.2.1）。参见[版本选择与安装指南](INSTALL-DSH.md)。

桌面版可在「插件」页选择本地目录或安装包。安装后开新会话即可使用五个工具（原三项加 checkpoint、manifest）；斜杠指令取决于当前 profile 是否挂载 `commands` 服务。

完整参数表、斜杠指令格式、JSON 结构和工作流示例见随包 `docs/USAGE.zh.md`，示例文件见 `examples/handoff.json` 与 `examples/HANDOFF.md`。

## 兼容性与测试

- 真实 DSH `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`，已实测预览版 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`（真实宿主测试通过） 原生宿主测试通过；rc.4、rc.5 及上述精确 0.4.0 预览版已验证隔离 profile 安装与卸载。详见[验收范围](CROSS-AGENT.md)。
- `npm test` 覆盖单元、Git 临时仓库、导入导出往返、恶意交接文件、符号链接/目录穿越与凭据脱敏。
- 要求 Node.js `^22.19.0 || >=24.0.0`；`engines.dsh` 为 `^0.3.0-rc.2 || >=0.4.0-alpha.1 <0.5.0-0`。

声明安装范围允许后续 0.4.x 预览版及正式版；上述已实测版本以外不承诺运行，宿主能力不足时拒绝激活或工作区操作，不降低 Git 核验要求。
