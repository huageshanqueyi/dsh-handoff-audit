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
  <a href="https://www.npmjs.com/package/dsh-handoff-audit"><img alt="Latest npm version" src="https://img.shields.io/npm/v/dsh-handoff-audit"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

当你在多个 AI Agent 之间切换开发任务时，往往需要重新解释项目进度、测试结果、失败尝试及用户约束。**dsh-handoff-audit** 将这些信息保存为标准交接文件，并通过 Git 快照与 SHA-256 指纹检查当前工作区是否发生变化。

一套 TypeScript 核心，三个平台：DSH 原生插件、Codex 与 Antigravity 的本地 MCP 和共享 Agent Skill，并提供独立 CLI。三者均可导出、导入和核验同一交接文件对；不迁移聊天记录或账号。

[快速开始](#快速开始) · [功能](#功能) · [安全与限制](#安全与限制) · [完整文档](#文档与支持)

[DSH 安装](docs/INSTALL-DSH.md) · [Codex 安装](docs/INSTALL-CODEX.md) · [Antigravity 安装](docs/INSTALL-ANTIGRAVITY.md) · [双向交接实例](docs/CROSS-AGENT.md)

CLI 独立使用（无需 DSH）：先将本地 tgz 安装到独立工具目录（用 node 调用脚本），或经用户主动全局安装该 tgz 后执行 `handoff-audit export --workspace <绝对路径>`（从 stdin 读取 JSON）、`handoff-audit import --workspace <绝对路径> --file handoff/handoff.json` 和 `handoff-audit verify --workspace <绝对路径> --file handoff/handoff.json`。MCP 使用 `handoff-audit mcp --workspace <绝对路径>`；工具无法修改根目录。详见安装指南。


## v0.3 检查点与恢复

新增本地历史检查点、协作接管、独立定时文件快照，以及非 Git 项目的明确选定文件核验。详情见 [检查点操作指南](docs/CHECKPOINTS.md) 和 [真实宿主验收](docs/HOST-ACCEPTANCE-v030.md)。自动快照不读取聊天、不会重建未记录的任务进度；跨设备由用户手动授权同步。

v0.3.1：Git 检查点必须整目录忽略，并在内容写入前核验准确的交接文件及临时路径。恢复与核验使用同一份已校验快照。CLI 的 verify、checkpoint recover、manifest verify 对 stale / unverifiable 分别返回退出码 2 / 3。

## 快速开始

### 1. 环境要求

| 项目 | 要求 |
| --- | --- |
| Node.js | `^22.19.0 \|\| >=24.0.0` |
| DeepSeek Harness | 仅使用 DSH 适配器时需要；声明安装范围 `^0.3.0-rc.2 \|\| >=0.4.0-alpha.1 <0.5.0-0`；已实际测试 `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`，已实测预览版 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`（真实宿主测试通过） |
| Git | 用于工作区核验；非 Git 工作区仍可导出，但无法完整核验 |

DSH 0.3.0-rc.5 及上述已测试的 0.4.0 预览版本要求 Node.js `^24.22.3 || >=26.13.1`。v0.2.4 开放原有 0.3 范围和 0.4.0-alpha.1 起、0.5.0-0 之前的有界前向安装范围，后续 0.4.x 预览版/正式版不再仅因版本号被挡住；实际运行只对上表列出的宿主有验收证据。未知宿主必须仍提供工具注册、生命周期及安全工作区能力；不匹配时拒绝激活或执行，不放松 Git 核验，不支持多工作区聚合。

### 2. 安装

推荐使用 [npm 最新稳定版](https://www.npmjs.com/package/dsh-handoff-audit) 或 [GitHub 最新 Release](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/latest)。先检查可用版本及对应版本的兼容性说明：

```sh
npm view dsh-handoff-audit dist-tags.latest
npm view dsh-handoff-audit versions --json
```

使用 DSH 时，明确指定已验证且适合你宿主的版本（将 `X.Y.Z` 替换为上一步确认的实际版本，安全起见至少使用 0.2.1）：

```sh
dsh plugin --profile web add dsh-handoff-audit@X.Y.Z
```

也支持不指定版本的 `dsh plugin --profile web add dsh-handoff-audit`。DSH 的默认版本解析受发布时长与宿主策略影响（新版本发布不足 24 小时时可能仍选旧版），不等同于 npm 的 `latest`；安装后核对实际版本。

独立 CLI 可使用 `npm install -g --ignore-scripts dsh-handoff-audit@latest`，或将 `latest` 改为已验证的准确版本。**无需克隆源码：** 从 [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases) 选择版本，下载对应的 `.tgz` 并安装（文件名中的 `X.Y.Z` 用实际下载文件的版本替换）：

```sh
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

从源码构建、升级、Codex 和 Antigravity 安装等步骤见各平台指南。将 `web` 替换为实际 DSH profile（例如 `desktop`），或在桌面版「插件」页添加本地包，安装后新开会话。

**多版本交接：** 三个 Agent 推荐使用同一个经验证的插件版本（包版本与宿主版本是两个不同概念）。当前 Schema 1.3 可兼容读取 1.0–1.2，但旧插件不一定能读新版记录，旧格式也可能缺少完整核验信息。不要把 npm 最新版、声明安装范围范围或协议可连接误认为所有宿主版本均已实测；升级前查看 [兼容性与验收范围](docs/CROSS-AGENT.md)，并先用非敏感项目做一次导出→导入→核验。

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

### 4. 三个 Agent 如何互相接替（同一台电脑）

1. 三个 Agent 打开同一个实际项目文件夹，不要分别克隆三个副本，也不要把包含多个项目的上级目录作为 MCP 根目录。各会话执行 `git rev-parse --show-toplevel`，确认 Git 根和工作区相对路径一致。
2. 使用 DSH 原生插件，按[Codex](docs/INSTALL-CODEX.md)和[反重力](docs/INSTALL-ANTIGRAVITY.md)指南安装固定版本 MCP + Skill。每个 MCP 服务器绑定一个项目的绝对路径；换项目时重新配置或使用独立服务器名。
3. 交出任务前，Agent A 主动调用 `handoff_export`。Agent B 导入 JSON 并核验（两份配对文件必须同时存在）；`current` 后仅在用户已授权的范围内继续。其他结果先核查差异，不能盲目接替。
4. Agent B 完成一阶段后重新导出，交回任意平台。已有文件默认不覆盖，用户明确允许时才传入 `overwrite: true`。同一时刻只允许一个 Agent 修改项目。

**注意：** 不会自动保存聊天或在额度耗尽时自动接管；建议在阶段完成时主动导出。不同机器需自行同步代码和两份交接文件。详见[双向交接实例](docs/CROSS-AGENT.md)。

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

**v0.2.1 安全更新**：新增硬链接防护、无原文回显的 JSON 错误、POSIX 0600 文件/临时/备份权限，以及 Schema 1.3 可执行位核验。Windows 使用所在目录的 ACL，请选择私有工作区。兼容读取 1.0–1.2；旧版有改动的快照缺少可执行位，返回 unverifiable；两端 Git 均不追踪可执行位时不检查，策略不同或无法确认时返回 unverifiable。


- **本地运行**：插件不上传交接文档、不主动发起网络请求，不导出原始会话、完整代码或 Git Diff。
- **不可信输入**：导入仅解析数据，不执行文件内命令；核验不会修改或还原工作区文件。
- **路径和覆盖保护**：限制在工作区内读写、拒绝路径穿越及不安全的符号链接；默认不覆盖已有交接文件。
- **凭据保护**：跳过已知敏感路径的文件内容，并对常见 Token、密码、Cookie、密钥及多种 URI（含数据库、缓存连接串 DSN）的凭据尽力脱敏。分享前仍须人工检查。 完整 URI authority 认证段（包括合法单引号、其他标点、百分号编码及多个 @）均被遮盖，保留主机；URL 敏感查询参数名按标准查询语义解码一次（含百分号编码、大小写），只遮盖值，保留原始键编码、其他参数与顺序，不递归解码嵌套值。普通文本与 URL 共用敏感键规则（含 `client_secret`、`client-secret` 等下划线、连字符和无分隔符变体）；URL 额外保留签名、会话等专用敏感键，精确匹配名称而非后缀。含新增识别凭据的旧配对（包括 Schema 1.3）仅在原始哈希及原始 Markdown 严格匹配时作为脱敏、不可完整核验的上下文读取。DSH、CLI 和 MCP 共用安全错误边界，隐藏未知字段名与 JSON 解析输入片段。
- **核验范围**：仅针对 Git 报告的改动文件；普通文件指纹每个最多 16 MiB，总计最多 128 MiB。超限或不安全文件无法完整核验；不同系统的换行符也可能导致指纹不同。
- **Git 安全隔离**：状态和索引检查使用临时、最小化配置，禁止外部过滤器、fsmonitor、钩子和网络协议。只读取配置以发现有效的全局忽略规则（`core.excludesFile` 或 XDG 默认 ignore），以受限字节副本保留规则，不恢复可执行配置；遇到不可读、特殊文件、相对配置路径或超过 8 MiB 的规则，以及自定义过滤器、全局/仓库 include、无法复现的索引或子模块状态时返回 `unverified` / `unverifiable`，不会执行仓库命令。Windows Git/MinGit 自带的系统级 LFS 声明仅在当前范围没有启用过滤器时允许通过；系统无条件 include 仅用于只读配置发现，有效忽略规则仍须保留。原生系统/全局属性规则作为数据解析，任何过滤器命令均不加载；条件 include、显式外部属性文件或无法确认规则时仍拒绝核验。
- **子目录边界**：仅采集当前工作区内的改动和暂存区指纹，核验忽略旧记录中的越界路径且不展示其名称；Commit 与分支仍属于整个仓库。Schema 1.2 新增 `git.workspacePath`（仓库相对工作区，根目录为 `.`），不同子目录不得判为一致；Schema 1.0/1.1 或脱敏导致范围缺失时返回 `unverifiable`。不会记录设备绝对路径。
- **隐藏索引标记**：在当前工作区检测 `assume-unchanged` 与 `skip-worktree`；发现标记即返回 `unverified` / `unverifiable`，不修改原索引。
- **交接文件配对**：新导出的 Markdown 含 JSON 的 SHA-256 配对标记，导入和核验同时校验内容；不一致的新文件对会被拒绝。所有 JSON 文件名（包括自定义名称）都核验同目录 HANDOFF.md。缺失或无标记的文件仍可读取，但明确提示并不得判为完全一致。该标记不是数字签名。
- **中断恢复**：写入前暂存两个文件并创建 `.dsh-handoff-write.lock`；普通覆盖失败会尝试恢复旧文件。若写入中断或恢复失败，保留标记阻止导入。确认没有导出进程后，检查同目录隐藏的 `.bak` 备份，恢复或移走不完整文件，移除标记并重新导出；两文件并非原子事务。
- **格式兼容**：新导出 Schema 1.3，兼容读取 1.0/1.1/1.2；旧插件无法读取新版格式，Schema 1.0/1.1 缺少工作区身份，1.0 改动文件还缺少内容指纹。两个交接文件各限 1 MiB。

`current` 不代表项目无缺陷、测试通过或交接来源经过身份验证。本插件不支持自动云同步或恢复其他 Agent 原生会话；v0.3.0 的独立 watcher 只更新文件快照，不自动生成任务摘要。

## 开发与测试

```sh
npm ci
npm test
npm pack
# 将 X.Y.Z 替换为 npm pack 输出的实际版本
npm run check:pack -- ./dsh-handoff-audit-X.Y.Z.tgz
```

**v0.2.1 已于 2026-12-23 正式发布。** [合并后 CI](https://github.com/huageshanqueyi/dsh-handoff-audit/actions/runs/51323895237) 7/7 通过；独立 Linux 70/70 自动化测试、实际 tarball 安装、CLI/SDK 安全回归通过。CI 覆盖 Linux、Windows、ARM64/Intel macOS、Node 22.19/24、真实 DSH rc.2/rc.4（含隔离 profile）及真实 Codex App Server 的直接 MCP 调用。用户提供的 Windows Antigravity 2.42.0 验收记录在获批提交 `0bb952a`（与发布树一致）完成 12 次模型原生 MCP 调用，覆盖敏感参数、正常参数保留、历史配对和基本闭环。此前版本及提交的验收记录见[测试范围](docs/CROSS-AGENT.md)。

**边界：** Codex 已通过真实宿主直接工具调用，但登录模型自主选择工具及三个平台的完整真实模型会话交接尚未认证；Antigravity Remote Agent 云端会话无法自动加载本地 stdio MCP。不要将 SDK 测试等同于真实模型验收。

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
