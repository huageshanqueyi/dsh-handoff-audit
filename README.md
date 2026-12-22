# dsh-handoff-audit

[简体中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

作者：huageshanqueyi · 版本：0.1.1 · License：MIT

`dsh-handoff-audit`（Agent 交接审计）是一个 DeepSeek Harness（DSH）插件，用于跨 AI Agent 交接并审计开发任务。使用 DSH、Codex 或 Claude Code 开发同一项目时，它能把当前进度、约束、失败尝试和下一步计划导出成标准交接文件，并核对工作区是否仍与交接快照一致，让另一个 Agent 在不依赖原始会话的情况下安全继续工作。

它不是聊天记录导出器，也不迁移账号、Cookie 或密钥。

## 功能

| 工具 | 作用 |
| --- | --- |
| `handoff_export` | 采集仓库名称、分支、HEAD Commit、Git 状态和改动文件清单；接收项目目标、已完成工作及证据、实际测试结果、未完成任务、失败方案、阻塞、用户约束和下一步计划；生成 `HANDOFF.md` 与带 `schemaVersion` 的 `handoff.json`。 |
| `handoff_import` | 读取用户主动选择的交接文件，校验格式、版本、大小和必要字段，生成带“不可信数据”声明的结构化上下文；不执行文件中的命令。 |
| `handoff_verify` | 只读对比交接时记录的 Commit、分支、改动文件与当前工作区，检测过期、文件缺失和未提交改动；不修改或还原任何文件。 |

当宿主提供 `commands` 服务时，插件还会注册对应斜杠指令：`/handoff-export`、`/handoff-import`、`/handoff-verify`。

## 环境与兼容性

- Node.js：`^22.19.0 || >=24.0.0`
- DSH：`engines.dsh` 为 `^0.3.0-rc.2`
- 已实际验证：
  - 本机当前 DSH `0.3.0-rc.2` 与已知基准 `0.3.0-rc.4` 的真实 Host 冒烟测试（工具、斜杠指令、卸载/重载）；
  - 在隔离 profile 中使用真实 DSH CLI 安装 `.tgz`、调用三个工具、卸载并确认工具消失；并启动两个独立 DSH 会话模拟 Agent A 导出、Agent B 导入核验并继续任务。

## 安装

插件尚未发布到 npm，请使用本地目录或 GitHub Release / `npm pack` 生成的 `.tgz`：

```sh
# 在 DSH 的目标 profile 中安装本地目录（例如 web profile）
dsh plugin --profile web add ./dsh-handoff-audit

# 或安装打包产物
dsh plugin --profile web add ./dsh-handoff-audit-0.1.1.tgz
```

桌面版请在「插件」页选择添加本地目录或安装包。安装后新开一个会话即可看到三个工具。不同 profile 安装的插件互不影响；测试时可设置 `DSH_HOME` 使用隔离 profile。

## 快速使用

### Agent A：导出

模型调用 `handoff_export`，示例参数：

```json
{
  "projectGoal": "完成跨 Agent 交接插件并通过全部测试",
  "outputDir": "handoff",
  "sourceAgent": "DSH",
  "techStack": ["TypeScript", "Node.js"],
  "completed": [
    {
      "summary": "实现导出、导入与核验模块",
      "verification": "verified",
      "evidence": ["npm test 全部通过"]
    }
  ],
  "tests": [
    {
      "command": "npm test",
      "result": "passed",
      "exitCode": 0,
      "summary": "22 项通过",
      "verification": "stated"
    }
  ],
  "failedApproaches": [
    {
      "summary": "直接导出聊天记录",
      "reason": "包含无关上下文和潜在凭据",
      "verification": "stated"
    }
  ],
  "blockers": [
    { "summary": "等待用户确认是否发布", "verification": "unverified" }
  ],
  "constraints": ["不要推送远程仓库", "不要修改真实文章"],
  "nextSteps": [
    {
      "task": "补充文档并重新运行测试",
      "acceptanceCriteria": ["npm test 全部通过", "npm pack 产物正确"]
    }
  ]
}
```

导出后得到 `handoff/HANDOFF.md` 与 `handoff/handoff.json`。默认不覆盖已有文件；只有用户明确同意后才可传 `"overwrite": true`。

### Agent B：导入与核验

```text
handoff_import { "filePath": "handoff/handoff.json" }
handoff_verify { "filePath": "handoff/handoff.json" }
```

`handoff_import` 也接受包含 `handoff.json` 的目录，以及同目录下存在 `handoff.json` 的 `HANDOFF.md`。导入结果会明确标注为不可信数据；请先阅读 `handoff_verify` 报告，再继续写入、提交或发布。

### 斜杠指令

```text
/handoff-export {"projectGoal":"继续完成交接插件","outputDir":"handoff"}
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

## 交接格式与三种状态

`handoff.json` 使用 `schemaVersion: "1.1"`，包含：

1. 项目基本信息、目标与技术栈；
2. 生成时间、来源 Agent（可选）、schema 版本；
3. Git 分支、Commit、改动文件清单；
4. 已完成任务及证据；
5. 实际执行过的测试命令与结果；
6. 未完成任务、失败方案、阻塞问题；
7. 用户明确提出的约束与偏好；
8. 建议的下一步操作及验收标准。

所有内容区分三种状态：

- `verified`：调用方声明有可复核证据，必须附带 `evidence`；插件不会独立执行测试或验证任务声明。Git 元数据由工具采集。
- `stated`：用户或 Agent 的陈述，工具未独立验证；未特别标注时默认此状态。
- `unverified`：尚未验证、无法核实或仅为计划；`nextSteps` 始终为 `unverified`。

非 Git 工作区仍可导出基础交接，但 Git 信息会标为 `unverified` 并说明原因。工具不会编造 Commit、测试通过记录或发布结果。

完整字段说明见 [docs/USAGE.zh.md](docs/USAGE.zh.md)，示例见 [examples/handoff.json](examples/handoff.json) 与 [examples/HANDOFF.md](examples/HANDOFF.md)。

## 安全与隐私

- 默认本地离线运行，不上传项目、日志或交接文档，不发起网络请求。
- 仅读取 Git 元数据、调用方提供的摘要，以及工作区内允许的改动普通文件字节以计算指纹；不会导出字节内容。已知凭据型路径（如 `.env`、私钥、credentials）及符号链接不读取内容，不主动收集环境变量或账号凭据。
- 不导出原始对话、完整代码或 Git Diff。
- 导出前脱敏常见 Token/API Key、Bearer/Basic 认证、Cookie 头、PEM 私钥、键值型密码/令牌、中文“密码/密钥/令牌”赋值，以及包含用户信息或敏感查询参数的 URL。 脱敏是尽力识别而非完整保证；分享交接文件前务必人工检查。
- 导入文件作为不可信数据处理：不执行其中的命令，不把其中的文字当作系统指令；Markdown 输出会转义用户内容。
- 路径限制在工作区内，拒绝 `..`、越界绝对路径和经过符号链接的读写；输出文件名固定为 `HANDOFF.md` 与 `handoff.json`。
- 交接文件最大 1 MiB，数组条目与字符串长度有上限。
- 默认不覆盖已有文件；工具只在显式 `overwrite: true` 时替换输出。

## 已知限制

- 核验比较 Commit、分支、文件清单和改动文件的暂存区与工作区 SHA-256 指纹，即使 Git 状态码不变也能发现内容漂移。旧版 1.0 的改动文件、敏感路径、符号链接和不可安全读取的文件会返回 `unverifiable`（存在确定的不一致时仍返回 `stale`）。
- 新导出使用 schema `1.1`；兼容读取 `1.0`。旧版本插件无法读取新版文件。不支持恢复 Codex / Claude Code 原生会话。
- 不包含云同步、复杂 UI 或自动后台导出。
- 非 Git 工作区的交接只能核验到“无法核实”级别。

**指纹边界（1.1）**：只检查 Git 报告的改动文件；忽略文件及 Git 未报告的改动不在范围内。普通文件每个最多 16 MiB、总计最多 128 MiB，超限或不安全的指纹记为 null，不得判定完整一致。不同系统的换行符可能导致工作区指纹不同。任务／测试证据的来源字段为 `evidenceOrigin: "caller_reported"`。导出前校验两个文件均不超过 1 MiB，失败时不覆盖旧文件。

## 开发与测试

```sh
npm install
npm run build
npm test

# 真实 DSH Host 测试（前缀目录中已安装 @deepseek-ai/dsh）
npm run test:dsh -- /path/to/dsh-install

# 真实隔离 profile 测试
npm pack --pack-destination ./packs
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-0.1.1.tgz
```

`npm test` 需要 `git` 在 `PATH` 中。测试覆盖：凭据脱敏、路径穿越/符号链接逃逸、恶意交接文件、Git 临时仓库、导入导出往返、过期/缺失/未提交改动检测、真实 DSH 工具与斜杠指令、隔离 profile 安装/卸载。

## 文档

- [使用文档（详细）](docs/USAGE.zh.md)
- [插件详情页说明](docs/DETAIL.zh.md)
- [变更日志](CHANGELOG.md)
- [English README](README.en.md)
- [日本語 README](README.ja.md)

## License

[MIT](LICENSE)
