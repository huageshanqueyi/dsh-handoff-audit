# 交接审计（dsh-handoff-audit）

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
- 新导出使用 schema `1.1`；兼容读取 `1.0`。旧版本插件无法读取新版文件。不支持恢复 Codex / Claude Code 原生会话。
- 不负责云同步、UI 面板、账号/密钥迁移，也不导入 Codex/Claude Code 的原生会话记录。
- 仅支持模型通过工具或用户通过斜杠指令主动触发；不会自动后台导出。

## 安装与使用

在 DSH 中把插件目录或 `.tgz` 安装到目标 profile，例如：

```sh
dsh plugin --profile web add ./dsh-handoff-audit-0.1.1.tgz
```

桌面版可在「插件」页选择本地目录或安装包。安装后开新会话即可使用三个工具；斜杠指令取决于当前 profile 是否挂载 `commands` 服务。

完整参数表、斜杠指令格式、JSON 结构和工作流示例见随包 `docs/USAGE.zh.md`，示例文件见 `examples/handoff.json` 与 `examples/HANDOFF.md`。

## 兼容性与测试

- 已在隔离 profile 中用真实 DSH `0.3.0-rc.2`（本机当前版本）与 `0.3.0-rc.4` 加载并调用三个工具、验证卸载。
- `npm test` 覆盖单元、Git 临时仓库、导入导出往返、恶意交接文件、符号链接/目录穿越与凭据脱敏。
- 要求 Node.js `^22.19.0 || >=24.0.0`；`engines.dsh` 为 `^0.3.0-rc.2`。
