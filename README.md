<p align="center">
  <img src="icon.svg" width="80" alt="dsh-handoff-audit">
</p>

<h1 align="center">dsh-handoff-audit</h1>

<p align="center">适用于 DSH、Codex 与 Antigravity 的本地双向交接与工作区核验工具</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml"><img alt="Plugin CI" src="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CHANGELOG.md"><img alt="Version 0.2.1 (unreleased)" src="https://img.shields.io/badge/version-0.2.1--unreleased-blue"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

当你在多个 AI Agent 之间切换开发任务时，往往需要重新解释项目进度、测试结果、失败尝试及用户约束。**dsh-handoff-audit** 将这些信息保存为标准交接文件，并通过 Git 快照与 SHA-256 指纹检查当前工作区是否发生变化。

一套 TypeScript 核心，三个平台：DSH 原生插件、Codex 与 Antigravity 的本地 MCP 和共享 Agent Skill，并提供独立 CLI。三者均可导出、导入和核验同一交接文件对；不迁移聊天记录或账号。

[快速开始](#快速开始) · [功能](#功能) · [安全与限制](#安全与限制) · [完整文档](#文档与支持)

[DSH 安装](docs/INSTALL-DSH.md) · [Codex 安装](docs/INSTALL-CODEX.md) · [Antigravity 安装](docs/INSTALL-ANTIGRAVITY.md) · [双向交接实例](docs/CROSS-AGENT.md)

CLI 独立使用（无需 DSH）：先将本地 tgz 安装到独立工具目录（用 node 调用脚本），或经用户主动全局安装该 tgz 后执行 `handoff-audit export --workspace <绝对路径>`（从 stdin 读取 JSON）、`handoff-audit import --workspace <绝对路径> --file handoff/handoff.json` 和 `handoff-audit verify --workspace <绝对路径> --file handoff/handoff.json`。MCP 使用 `handoff-audit mcp --workspace <绝对路径>`；工具无法修改根目录。详见安装指南。

## 快速开始

### 1. 环境要求

| 项目 | 要求 |
| --- | --- |
| Node.js | `^22.19.0 \|\| >=24.0.0` |
| DeepSeek Harness | 仅使用 DSH 适配器时需要；声明兼容 `^0.3.0-rc.2`；已实际测试 `0.3.0-rc.2`、`0.3.0-rc.4` |
| Git | 用于工作区核验；非 Git 工作区仍可导出，但无法完整核验 |

### 2. 安装

v0.2.0 已发布至 [npm](https://www.npmjs.com/package/dsh-handoff-audit/v/0.2.0) 与 [GitHub Release](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/tag/v0.2.0)。DSH 用户可明确指定版本安装（新版本刚发布时，DSH 的无版本号安装可能仍选择旧版本）：

```sh
dsh plugin --profile web add dsh-handoff-audit@0.2.0
```

独立 CLI 可使用 `npm install -g dsh-handoff-audit@0.2.0`。也可下载 Release 中的 `.tgz`，或从当前安全更新分支构建本地包：

```sh
git clone --branch fix/security-hardening-021 https://github.com/huageshanqueyi/dsh-handoff-audit.git
cd dsh-handoff-audit
npm ci
npm pack
dsh plugin --profile web add ./dsh-handoff-audit-0.2.1.tgz
```

将 `web` 替换为你正在使用的 DSH profile。桌面版也可从「插件」页添加生成的本地安装包。安装后新开 DSH 会话即可使用三个工具。

### 3. 导出、导入与核验

在需要交接时，让 Agent A 总结任务并调用 `handoff_export`。以下是最小用法示例（宿主提供 `commands` 服务时可直接使用斜杠指令）：

```text
/handoff-export {"projectGoal":"完成剩余功能并通过测试","outputDir":"handoff"}
```

生成两个文件：

| 文件 | 用途 |
| --- | --- |
| `handoff/HANDOFF.md` | 人类与其他 Agent 可直接阅读的交接摘要 |
| `handoff/handoff.json` | 供所有适配器导入和核验的结构化数据 |

在接手同一工作区的 DSH 会话中：

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

未启用斜杠指令时，可直接让 DSH Agent 调用对应工具。核验后再决定是否继续修改、提交或发布；不要直接执行交接文件中出现的命令。

## 功能

| 工具 | 斜杠指令 | 作用 |
| --- | --- | --- |
| `handoff_export` | `/handoff-export` | 生成交接文件，记录 Git 状态与内容指纹，以及调用方提供的任务、测试、约束与计划 |
| `handoff_import` | `/handoff-import` | 校验格式、版本和大小，将文件转换为明确标注为不可信的上下文 |
| `handoff_verify` | `/handoff-verify` | 只读比较 Commit、分支、改动文件及指纹，检测交接快照是否过期 |

交接数据涵盖项目目标、已完成工作与证据、实际执行的测试、未完成任务、失败方案、阻塞、用户约束和下一步验收标准。完整参数见[使用文档](docs/USAGE.zh.md)。

### 核验结果

| 结果 | 含义 |
| --- | --- |
| `current` | 在核验范围内，Commit、分支、改动清单和可比指纹均一致；仍可能存在未提交改动警告 |
| `stale` | 发现确定的不一致或文件缺失 |
| `unverifiable` | 缺少可比较的 Git 信息或安全指纹，无法完整核验 |

任务与测试信息另有三种证据状态：`verified`（调用方附有证据）、`stated`（调用方陈述）、`unverified`（未核实）。插件不会独立执行测试或验证任务声明；Schema 1.1–1.3 通过 `evidenceOrigin: "caller_reported"` 区分证据来源。

## 安全与限制

**v0.2.1 安全更新（尚未发布）**：新增硬链接防护、无原文回显的 JSON 错误、POSIX 0600 文件/临时/备份权限，以及 Schema 1.3 可执行位核验。Windows 使用所在目录的 ACL，请选择私有工作区。兼容读取 1.0–1.2；旧版有改动的快照缺少可执行位，返回 unverifiable；两端 Git 均不追踪可执行位时不检查，策略不同或无法确认时返回 unverifiable。


- **本地运行**：插件不上传交接文档、不主动发起网络请求，不导出原始会话、完整代码或 Git Diff。
- **不可信输入**：导入仅解析数据，不执行文件内命令；核验不会修改或还原工作区文件。
- **路径和覆盖保护**：限制在工作区内读写、拒绝路径穿越及不安全的符号链接；默认不覆盖已有交接文件。
- **凭据保护**：跳过已知敏感路径的文件内容，并对常见 Token、密码、Cookie、密钥及多种 URI（含数据库、缓存连接串 DSN）的凭据尽力脱敏。分享前仍须人工检查。 完整 URI authority 认证段（包括合法单引号、其他标点、百分号编码及多个 @）均被遮盖，保留主机；URL 敏感查询参数名按标准查询语义解码一次（含百分号编码、大小写），只遮盖值，保留原始键编码、其他参数与顺序，不递归解码嵌套值。普通文本与 URL 共用敏感键规则（含 `client_secret`、`client-secret` 等下划线、连字符和无分隔符变体）；URL 额外保留签名、会话等专用敏感键，精确匹配名称而非后缀。含新增识别凭据的旧配对（包括 Schema 1.3）仅在原始哈希及原始 Markdown 严格匹配时作为脱敏、不可完整核验的上下文读取。DSH、CLI 和 MCP 共用安全错误边界，隐藏未知字段名与 JSON 解析输入片段。
- **核验范围**：仅针对 Git 报告的改动文件；普通文件指纹每个最多 16 MiB，总计最多 128 MiB。超限或不安全文件无法完整核验；不同系统的换行符也可能导致指纹不同。
- **Git 安全隔离**：状态和索引检查使用临时、最小化配置，禁止外部过滤器、fsmonitor、钩子和网络协议。只读取配置以发现有效的全局忽略规则（`core.excludesFile` 或 XDG 默认 ignore），以受限字节副本保留规则，不恢复可执行配置；遇到不可读、特殊文件、相对配置路径或超过 8 MiB 的规则，以及自定义过滤器、全局/仓库 include、无法复现的索引或子模块状态时返回 `unverified` / `unverifiable`，不会执行仓库命令。Windows Git/MinGit 自带的系统级 LFS 声明仅在当前范围没有启用过滤器时允许通过；系统无条件 include 仅用于只读配置发现，有效忽略规则仍须保留。原生系统/全局属性规则作为数据解析，任何过滤器命令均不加载；条件 include、显式外部属性文件或无法确认规则时仍拒绝核验。
- **子目录边界**：仅采集当前工作区内的改动和暂存区指纹，核验忽略旧记录中的越界路径且不展示其名称；Commit 与分支仍属于整个仓库。Schema 1.2 新增 `git.workspacePath`（仓库相对工作区，根目录为 `.`），不同子目录不得判为一致；旧 Schema 或脱敏导致范围缺失时返回 `unverifiable`。不会记录设备绝对路径。
- **隐藏索引标记**：在当前工作区检测 `assume-unchanged` 与 `skip-worktree`；发现标记即返回 `unverified` / `unverifiable`，不修改原索引。
- **交接文件配对**：新导出的 Markdown 含 JSON 的 SHA-256 配对标记，导入和核验同时校验内容；不一致的新文件对会被拒绝。所有 JSON 文件名（包括自定义名称）都核验同目录 HANDOFF.md。缺失或无标记的文件仍可读取，但明确提示并不得判为完全一致。该标记不是数字签名。
- **中断恢复**：写入前暂存两个文件并创建 `.dsh-handoff-write.lock`；普通覆盖失败会尝试恢复旧文件。若写入中断或恢复失败，保留标记阻止导入。确认没有导出进程后，检查同目录隐藏的 `.bak` 备份，恢复或移走不完整文件，移除标记并重新导出；两文件并非原子事务。
- **格式兼容**：新导出 Schema 1.3，兼容读取 1.0/1.1/1.2；旧插件无法读取新版格式，旧 Schema 缺少工作区身份，1.0 改动文件还缺少内容指纹。两个交接文件各限 1 MiB。

`current` 不代表项目无缺陷、测试通过或交接来源经过身份验证。本插件不支持云同步、自动恢复其他 Agent 原生会话或自动后台导出。

## 开发与测试

```sh
npm ci
npm test
npm pack
npm run check:pack -- ./dsh-handoff-audit-0.2.1.tgz
```

自动化 CI 覆盖 Linux / Windows / macOS（ARM64、Intel），Node.js 22.19 / 24，以及 DSH rc.2 / rc.4 真实宿主测试；rc.4 还验证隔离 profile 的安装、交接流程及卸载。真实 Codex CLI 0.180.0 已在 Linux 与两种 macOS 架构通过 App Server 会话内的直接 MCP 调用。Antigravity 1.6.2 已验证安装及 MCP 配置注册；随后 Windows Antigravity 2.42.0 的已登录模型会话（用户提供的验收日志，v0.2.1 提交 76dbdae）发现三个原生工具并调用 21 次：导出、导入、篡改拒绝、路径保护及脱敏通过，但 Git 核验因 MinGit 系统级 LFS 配置拦截未通过；随后修复提交 `386da3c5dfebad611210a9f8b61bbf37b03a980b` 在用户提供的 Windows Antigravity 2.42.0 已登录验收日志中完成 23 次原生 MCP 调用，验证 current → stale → current、篡改拒绝、路径保护及七组虚构 DSN 脱敏，保留 MinGit 系统配置；实际启用 LFS 与金丝雀防执行为独立 CLI/SDK 测试。用户提供的提交 `b9d49e63832ddcea96829cdb8ff523e38cf14e6a` 验收日志另记录 43 次原生 MCP 调用，基础闭环、URI 认证段脱敏、错误边界及旧配对检查通过；用户提供的 `6fdd8ddb23a021e074be4c8c27e0382e9c4ac877` 验收日志记录 17 次原生 MCP 调用，编码查询参数、旧配对与基础闭环通过，同时发现敏感键规则未统一；现已统一规则，仍需新提交的重点原生宿主验收。Codex 模型自主调用和三个平台真实模型会话的完整双向交接同样待验证，SDK 协议测试不能替代它们。详见[双向交接测试范围](docs/CROSS-AGENT.md)与[详细使用文档](docs/USAGE.zh.md)。

独立 Antigravity Remote Agent 云端 Linux 环境已验证 npm v0.2.0 的 CLI、stdio MCP 协议与跨适配器交接（37 项标准检查通过）。该会话无法动态加载容器内的本地 stdio MCP，11 项真实宿主步骤受限未执行；不能据此宣称模型自主 MCP 调用已通过。相关缺陷已纳入尚未发布的 v0.2.1 修复与回归测试。

## 文档与支持

| 文档 | 内容 |
| --- | --- |
| [完整使用文档](docs/USAGE.zh.md) | 安装、工具参数、Schema 与错误处理 |
| [插件详情](docs/DETAIL.zh.md) | 设计目标、功能与限制 |
| [Markdown 示例](examples/HANDOFF.md) · [JSON 示例](examples/handoff.json) | 交接文件示例 |
| [变更日志](CHANGELOG.md) | 版本变更记录 |
| [Issues](https://github.com/huageshanqueyi/dsh-handoff-audit/issues) | 问题反馈与功能建议 |

## 许可证

本项目采用 [MIT License](LICENSE)，由 [huageshanqueyi](https://github.com/huageshanqueyi) 维护。
