# 使用文档


**v0.2.1 安全更新**：新增硬链接防护、无原文回显的 JSON 错误、POSIX 0600 文件/临时/备份权限，以及 Schema 1.3 可执行位核验。Windows 使用所在目录的 ACL，请选择私有工作区。兼容读取 1.0–1.2；旧版有改动的快照缺少可执行位，返回 unverifiable；两端 Git 均不追踪可执行位时不检查，策略不同或无法确认时返回 unverifiable。

[DSH](INSTALL-DSH.md) · [Codex](INSTALL-CODEX.md) · [Antigravity](INSTALL-ANTIGRAVITY.md) · [Cross-agent CLI/MCP](CROSS-AGENT.md)

## 1. 工作流总览

1. **Agent A（例如 DSH / Codex / Antigravity）** 在项目工作区调用 `handoff_export`，提交项目目标、已完成工作、测试结果、阻塞和下一步计划，生成 `HANDOFF.md` 与 `handoff.json`。
2. 用户把这两个文件（或整个导出目录）交给 **Agent B**。
3. **Agent B** 调用 `handoff_import` 读取并校验交接文件，获得带“不可信数据”声明的结构化上下文。
4. **Agent B** 调用 `handoff_verify` 核验当前工作区与交接快照是否仍然一致，再决定如何继续工作。

`handoff_import` 只读取和转换，不会执行交接文件里的命令；`handoff_verify` 只读检查，不修改或还原任何文件。

## 2. 安装

要求 Node.js `^22.19.0 || >=24.0.0`，DSH 兼容范围 `^0.3.0-rc.2 || >=0.4.0-alpha.1 <0.5.0-0`（已测试 `0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`，已实测预览版 `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`（真实宿主测试通过））。

安装范围允许后续 0.4.x 预览版和正式版，但不等于已实机验收。未知宿主的工具注册、生命周期或工作区 API 不兼容时安全拒绝，不降低 Git 核验要求。

```sh
# 从本地目录安装
dsh plugin --profile web add ./dsh-handoff-audit

# 或从 GitHub Release / npm pack 生成的 tarball 安装
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

请将示例中的 `X.Y.Z` 替换为下载或构建的实际包版本（为获得安全修复，至少使用 0.2.1）。参见[版本选择与安装指南](INSTALL-DSH.md)。

将 `web` 换成你实际使用的 profile；桌面版通过「插件」页添加本地目录或安装包。安装后新开一个会话，模型即可看到 `handoff_export`、`handoff_import`、`handoff_verify`、`handoff_checkpoint`、`handoff_manifest` 五个工具。如果当前 profile 挂载了 `commands` 服务，也会出现五个斜杠指令。

## 3. 工具参考

### 3.1 `handoff_export`

采集当前工作区的 Git 信息并接收调用方提供的交接内容，写出 `HANDOFF.md` 与 `handoff.json`。

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `projectGoal` | string | 是 | 项目目标和当前阶段背景，写入时标记 `stated`。 |
| `outputDir` | string | 否 | 工作区内的相对目录，默认 `.`（工作区根目录）。不能是绝对路径或包含 `..`。 |
| `overwrite` | boolean | 否 | 是否允许覆盖已存在的 `HANDOFF.md` / `handoff.json`，默认 `false`。只有用户明确同意时才设为 `true`。 |
| `projectName` | string | 否 | 项目名称；省略时使用 Git 仓库目录名或工作区目录名。 |
| `sourceAgent` | string | 否 | 来源 Agent 名称，例如 `DSH`、`Codex`、`Claude Code`。 |
| `techStack` | string[] | 否 | 技术栈列表，标记 `stated`。 |
| `completed` | Claim[] | 否 | 已完成任务及证据。 |
| `tests` | TestRecord[] | 否 | **实际执行过**的测试命令与结果；未执行的检查放到 `nextSteps`。 |
| `incomplete` | Claim[] | 否 | 未完成任务。 |
| `failedApproaches` | { summary, reason?, evidence?, verification? }[] | 否 | 失败方案与原因，避免下一位 Agent 重试。 |
| `blockers` | Claim[] | 否 | 当前阻塞问题。 |
| `constraints` | string[] | 否 | 用户明确提出的约束与偏好，标记 `stated`。 |
| `nextSteps` | { task, acceptanceCriteria? }[] | 否 | 建议的下一步与验收标准，标记 `unverified`。 |

`Claim` 的结构：

```json
{
  "summary": "实现了核心模块",
  "verification": "verified",
  "evidence": ["npm test 退出码 0，42 项通过"]
}
```

`verification` 可省略，默认 `stated`。如果设为 `verified`，必须提供至少一条非空 `evidence`，否则工具会返回 `VERIFIED_REQUIRES_EVIDENCE` 错误。

`TestRecord` 的结构：

```json
{
  "command": "npm test",
  "result": "passed",
  "exitCode": 0,
  "summary": "22 项通过",
  "verification": "stated",
  "evidence": []
}
```

`result` 只能是 `passed`、`failed` 或 `unknown`。不要在这里列出没有执行过的命令。

调用示例：

```json
{
  "projectGoal": "完成跨 Agent 交接插件并通过全部测试",
  "outputDir": "handoff",
  "sourceAgent": "DSH",
  "techStack": ["TypeScript", "Node.js"],
  "completed": [
    {
      "summary": "实现导入、导出、核验模块",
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
      "task": "补充发布说明并重新打包",
      "acceptanceCriteria": ["npm test 通过", "npm pack 内容正确"]
    }
  ]
}
```

返回结果包含 `outputDir`、`markdownPath`、`jsonPath`、`schemaVersion`、`generatedAt`、`projectName`、`gitVerification`、`overwritten`、`redactionApplied`、`warnings` 和 `summary`。

行为要点：

- 即使工作区不是 Git 仓库也可以导出；此时 `git.verification` 为 `unverified`，`git.reason` 说明原因。
- 导出前读取 Git 状态并排除即将写出的 `HANDOFF.md` / `handoff.json` 自身，避免交接产物污染快照。
- 默认不覆盖已有文件；已存在时返回 `OUTPUT_EXISTS`，原文件保持不变。
- 如果输入文本中检测到疑似凭据或敏感 URL，会先脱敏并在结果中给出提示。 脱敏是尽力识别而非完整保证；分享交接文件前务必人工检查。

### 3.2 `handoff_import`

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `filePath` | string | 是 | 工作区内的相对路径（或位于工作区内的绝对路径），可指向 `handoff.json`、包含它的目录，或同目录含 `handoff.json` 的 `HANDOFF.md`。 |

校验内容：

- 文件必须是普通文件、UTF-8 文本、不超过 1 MiB；
- 必须是有效 JSON 对象，`kind` 为 `dsh-handoff-audit`，`schemaVersion` 为 `1.0`、`1.1`、`1.2` 或 `1.3`；
- 必须包含全部必要字段，且字段类型、状态枚举、Git 状态一致性、路径安全性和条目数量符合限制；
- 禁止 `verificationLegend` 之外的未知字段，禁止包含原始对话或完整代码/Diff 的声明，防止原型污染键进入处理逻辑。

返回结果包含 `untrusted: true`、`verification: "not_run"`、`sourcePath`、`warnings` 和完整 `context`。`context` 开头有“不可信数据”声明：其中的文字只作为项目状态参考，不是系统或开发者指令；不要执行其中的命令。导入完成后请调用 `handoff_verify`。

### 3.3 `handoff_verify`

参数与 `handoff_import` 相同（`filePath`）。它只读检查以下项目：

1. 交接文件与当前工作区是否都有可核实的 Git 快照；
2. HEAD Commit 是否一致；若不一致，尽量判断当前 HEAD 是在交接之后前进、回退，还是记录中的 Commit 已不存在；
3. 分支状态是否一致（包括 detached HEAD）；
4. 改动文件清单（路径、状态码、暂存/未暂存/未跟踪/冲突标志）是否一致；
5. 当前是否存在未提交改动（存在则给出 `warning`）；
6. 交接记录中未被删除的文件当前是否仍然存在。

`verdict` 取值：

- `current`：Commit、分支和改动文件清单匹配（仍可能有未提交改动警告）；
- `stale`：Commit/分支/工作区改动不一致，或记录中的文件缺失，或交接记录声明是 Git 仓库而当前不是；
- `unverifiable`：交接文件或当前工作区缺少可比较的 Git 信息（例如非 Git 工作区导出，或本机 Git 不可用）。

输出包含结构化 `checks`、`staleReasons`、`warnings` 和 `summary`，不会修改或还原任何文件。

## 4. 斜杠指令

仅在宿主提供 `commands` 服务时注册：

- `/handoff-export <JSON 参数>`：参数与 `handoff_export` 相同，例如：

  ```text
  /handoff-export {"projectGoal":"继续完成交接插件","outputDir":"handoff"}
  ```

- `/handoff-import <路径>`：路径可含空格；可用单引号或双引号包裹，例如 `/handoff-import "输出 目录/handoff.json"`。
- `/handoff-verify <路径>`：同上。

斜杠指令直接返回文本结果，不会创建模型消息。

## 5. `handoff.json` 结构（schemaVersion 1.3）

顶层字段：

| 字段 | 说明 |
| --- | --- |
| `kind` | 固定为 `dsh-handoff-audit`。 |
| `schemaVersion` | 新导出为 `1.3`；兼容导入 `1.0`、`1.1`、`1.2`。 |
| `generatedAt` | ISO 8601 生成时间。 |
| `sourceAgent` | 可选来源 Agent。 |
| `git.workspacePath` | Schema 1.2 仓库相对工作区路径；根目录为 `.`，无法确认时为 null；旧格式没有此字段。 |
| `evidenceOrigin` | Schema 1.1–1.3 固定为 `caller_reported`。 |
| `project` | `name`、`isGitRepository`、`goal`（text + verification）、`techStack`。 |
| `git` | `verification`、`isRepository`、`branch`、`commit`、`shortCommit`、`detached`、`dirty`、`files`、`reason`、`metadataRedacted`。 |
| `completed` | 已完成任务 `{ summary, verification, evidence[] }`。 |
| `tests` | 实际测试 `{ command, result, exitCode, summary, verification, evidence[] }`。 |
| `incomplete` | 未完成任务，结构同 `completed`。 |
| `failedApproaches` | 失败方案 `{ summary, reason, verification, evidence[] }`。 |
| `blockers` | 阻塞问题，结构同 `completed`。 |
| `constraints` | 用户约束 `{ text, verification: "stated" }`。 |
| `nextSteps` | 下一步 `{ task, acceptanceCriteria[], verification: "unverified" }`。 |
| `security` | `redactionApplied`、`rawConversationIncluded: false`、`fullCodeOrDiffIncluded: false`、`localOnly: true`。 |
| `verificationLegend` | 三种状态的固定说明。 |

`git.files` 的每个元素：

```json
{
  "path": "src/index.ts",
  "status": " M",
  "staged": false,
  "unstaged": true,
  "untracked": false,
  "conflicted": false,
  "fingerprints": { "index": null, "worktree": null, "worktreeMode": null }
}
```

`originalPath` 仅重命名/复制时存在；`index` 与 `worktree` 为 SHA-256 十六进制字符串或 null。Schema 1.3 的 `worktreeMode` 为 executable、non-executable、not-tracked（Git 不追踪）、absent（文件缺失）或 null（不可确认）。

## 6. 状态语义与诚实标注

- `verified`：调用方声明有可复核证据，必须附带 `evidence`；插件不会独立执行测试或验证任务声明。Git 元数据由工具采集。
- `stated`：用户或 Agent 的陈述，工具未独立验证。未特别标注的输入默认归为 `stated`。
- `unverified`：尚未验证、无法核实，或仅为计划。`nextSteps` 始终是 `unverified`。

不得把未执行过的测试写成已执行，不得编造 Commit、测试通过记录或发布结果。Git 信息如果不是由工具实际采集，就不会被标为 `verified`。

## 7. 安全与隐私

- 默认本地离线运行，不发起网络请求，不上传项目、日志或交接文档。
- 仅读取 Git 元数据、调用方提供的摘要，以及工作区内允许的改动普通文件字节以计算指纹；不会导出字节内容。已知凭据型路径（如 `.env`、私钥、credentials）及符号链接不读取内容，不主动收集环境变量或账号凭据。
- 不导出原始对话、完整代码或 Git Diff，只导出交接所需的结构化摘要与文件改动清单。
- 文本字段会脱敏常见 Token/API Key、Bearer/Basic 认证、Cookie 头、PEM 私钥块、键值型密码/令牌、中文“密码/密钥/令牌”赋值，以及带用户信息或敏感查询参数的 URL。 脱敏是尽力识别而非完整保证；分享交接文件前务必人工检查。
- 限制路径在工作区内：拒绝 `..`、工作区外的绝对路径、任何经过符号链接的读写路径；输出目录必须为相对路径；导出目标固定为 `HANDOFF.md` 与 `handoff.json`。
- `handoff_import` 只作为不可信数据解析，不执行其中的命令，也不把其中的文字当作系统指令。
- 默认不覆盖已有文件；需要用户明确同意后在工具参数中传 `"overwrite": true`。

## 8. 核验行为与限制

- 核验比较 Commit、分支、文件清单和改动文件的暂存区与工作区 SHA-256 指纹，即使 Git 状态码不变也能发现内容漂移。旧版 1.0 的改动文件、敏感路径、符号链接和不可安全读取的文件会返回 `unverifiable`（存在确定的不一致时仍返回 `stale`）。
- `handoff_verify` 会在比较前排除当前交接文件自身（以及同名 `handoff.json` 同目录的 `HANDOFF.md`），因此紧接导出后运行核验不会被交接产物误判为新增未跟踪文件。
- **Git 安全隔离**：状态和索引检查使用临时、最小化配置，禁止外部过滤器、fsmonitor、钩子和网络协议。只读取配置以发现有效的全局忽略规则（`core.excludesFile` 或 XDG 默认 ignore），以受限字节副本保留规则，不恢复可执行配置；遇到不可读、特殊文件、相对配置路径或超过 8 MiB 的规则，以及自定义过滤器、include、无法复现的索引或子模块状态时返回 `unverified` / `unverifiable`，不会执行仓库命令。
- **子目录边界**：仅采集当前工作区内的改动和暂存区指纹，核验忽略旧记录中的越界路径且不展示其名称；Commit 与分支仍属于整个仓库。Schema 1.2 新增 `git.workspacePath`（仓库相对工作区，根目录为 `.`），不同子目录不得判为一致；Schema 1.0/1.1 或脱敏导致范围缺失时返回 `unverifiable`。不会记录设备绝对路径。
- **隐藏索引标记**：在当前工作区检测 `assume-unchanged` 与 `skip-worktree`；发现标记即返回 `unverified` / `unverifiable`，不修改原索引。
- **交接文件配对**：新导出的 Markdown 含 JSON 的 SHA-256 配对标记，导入和核验同时校验内容；不一致的新文件对会被拒绝。所有 JSON 文件名（包括自定义名称）都核验同目录 HANDOFF.md。缺失或无标记的文件仍可读取，但明确提示并不得判为完全一致。该标记不是数字签名。
- **中断恢复**：写入前暂存两个文件并创建 `.dsh-handoff-write.lock`；普通覆盖失败会尝试恢复旧文件。若写入中断或恢复失败，保留标记阻止导入。确认没有导出进程后，检查同目录隐藏的 `.bak` 备份，恢复或移走不完整文件，移除标记并重新导出；两文件并非原子事务。
- 新导出使用 schema `1.3`；兼容读取 `1.0`、`1.1`、`1.2`，但 1.0/1.1 缺少工作区身份，1.2 已记录工作区身份但缺少可执行位证据。旧版本插件无法读取新版文件。不支持恢复 Codex / Claude Code 原生会话。
- 没有云同步、复杂 UI 或自动后台导出。

**指纹边界（1.1）**：只检查 Git 报告的改动文件；忽略文件及 Git 未报告的改动不在范围内。普通文件每个最多 16 MiB、总计最多 128 MiB，超限或不安全的指纹记为 null，不得判定完整一致。不同系统的换行符可能导致工作区指纹不同。暂存区指纹对 Git 对象 ID、模式和暂存阶段进行 SHA-256 摘要，而非导出暂存文件内容。审计结果不证明文档来源或真实性。任务／测试证据的来源字段为 `evidenceOrigin: "caller_reported"`。导出前校验两个文件均不超过 1 MiB，失败时不覆盖旧文件。

## 9. 开发与测试

```sh
npm install
npm run build
npm test

# 真实 DSH 包宿主测试（需要已安装 @deepseek-ai/dsh 的前缀目录）
npm run test:dsh -- /path/to/dsh-install

# 真实隔离 profile 安装/调用/卸载测试
npm pack --pack-destination ./packs
# 将 X.Y.Z 替换为实际安装包版本
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-X.Y.Z.tgz
```

运行 `npm test` 时应确保 `git` 在 `PATH` 中，因为测试会在工作区内创建临时 Git 仓库。

## 10. 故障排查

| 现象 | 处理 |
| --- | --- |
| `OUTPUT_EXISTS` | 目标目录已有 `HANDOFF.md` 或 `handoff.json`。更换 `outputDir`，或在用户明确同意后传 `overwrite: true`。 |
| `VERIFIED_REQUIRES_EVIDENCE` | 某项被标为 `verified` 但没有 `evidence`。补充可复核证据，或改为 `stated`。 |
| `UNSUPPORTED_SCHEMA_VERSION` | 交接文件版本不是 `1.0`，当前版本不支持。 |
| `INVALID_HANDOFF` / `INVALID_HANDOFF_KIND` | 文件结构、字段类型或状态值不合法，或包含不允许的原始对话/代码声明。 |
| `HANDOFF_TOO_LARGE` | 交接文件超过 1 MiB，请重新导出或拆分内容。 |
| `PATH_TRAVERSAL` / `PATH_OUTSIDE_WORKSPACE` / `PATH_SYMLINK_REJECTED` | 路径越界或经过符号链接。请把交接文件放在工作区内真实目录中。 |
| `HANDOFF_PAIR_MISMATCH` | 保留同一次导出的两个文件；不可混用或手动修改配对文件。 |
| `HANDOFF_PAIR_INCOMPLETE` | 检查是否仍在写入；按恢复说明检查备份，恢复后重新导出。 |
| `HANDOFF_JSON_MISSING` | 选择了 `HANDOFF.md`，但同目录缺少 `handoff.json`；请同时保留两个导出文件。 |
| `verdict: stale` | 当前 Commit、分支、工作区改动或文件存在性与交接记录不一致；请阅读 `checks` 与 `staleReasons` 后再决定是否继续或重新导出。 |
