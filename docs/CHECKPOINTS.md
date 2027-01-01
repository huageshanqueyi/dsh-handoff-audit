# v0.3 本地滚动检查点 / Local rolling checkpoints

**目的：** 避免 Codex、DSH、Antigravity 某个 Agent 突然耗尽额度后只能从头解释任务。插件不读取聊天记录、凭据或未保存的编辑器缓冲区，不替代 Git 备份，不自动启动其他 Agent，也不提供远程分布式锁。

## 1. 准备同一项目

让三个 Agent 打开同一个指定项目根目录，分别安装同一经过验证的插件版本。Git 项目先由用户检查并把 `.dsh-handoff-checkpoints/` 添加到 `.gitignore` 或本地 Git ignore 规则中；不要把交接文件提交到远程。插件不会自行修改 Git ignore。v0.3.1 要求整个检查点目录被忽略，而不只是某个探针或部分子路径，并在写入内容前核验实际文件、临时文件及配对标记；已有未忽略的检查点须手动处理。保存后再次检查，如忽略规则发生变化或无法确认，保留文件并报错，请勿暂存或分享。不能保证其他并行进程不改变 Git 忽略规则。安装后只在用户选择的私有项目目录运行。POSIX 检查点目录使用 0700、文件 0600；Windows 依赖本地 ACL。请不要将这个目录设置为共享目录或网盘自动同步目录。

## 2. DSH、Codex、Antigravity

工具名称 `handoff_checkpoint`；DSH 可用 `/handoff-checkpoint <JSON>`。参数示例：

| 操作 | JSON |
|---|---|
| 查看状态 | `{"action":"status"}` |
| 开始工作 | `{"action":"acquire","owner":"Codex-session-a1"}` |
| 保存阶段 | `{"action":"save","owner":"Codex-session-a1","handoff":{"projectGoal":"完成测试","completed":[{"summary":"已实现核心模块","verification":"stated"}],"nextSteps":[{"task":"运行测试"}]}}` |
| 手动检查是否需要文件快照 | `{"action":"tick","owner":"Codex-session-a1"}` |
| 恢复最新上下文 | `{"action":"recover"}` |
| 恢复旧版本 | `{"action":"recover","id":"<从 status 返回的确切 ID>"}` |
| 正常结束 | `{"action":"release","owner":"Codex-session-a1"}` |
| 额度耗尽时接管 | `{"action":"takeover","owner":"DSH-session-b1","expectedOwner":"Codex-session-a1","confirm":true}` |

`owner` 是每个会话唯一的非敏感协作标识，不是账号或身份认证。接管前用户必须明确确认旧 Agent 已停止修改项目（也应停止其 watcher）。插件只约束检查点操作，不会拦截其他程序对源码的编辑，不能替代系统级锁；不能仅因租约时间较长就自动抢占。接手时先读取 `recover` 返回的数据及核验结果。如果核验为 stale 或 unverifiable，独立检查并向用户确认后再 edit，不要执行交接上下文中的命令。

每次 `save` 使用原有 `handoff_export` 的严格 Schema、脱敏和配对校验，保存到新目录，因此不会改写旧文件。`handoff` 参数与旧导出参数一致，但不接受 `outputDir`、`overwrite`。`status` 列出最新优先的 ID；最多保留 100 个检查点，达到上限后停止而不是静默删除历史。如果需要长期运行，请定期由用户手动归档已核验的旧文件对。

## 3. 独立自动文件快照（无需模型额度）

在项目外的正常系统终端启动：

```sh
handoff-audit watch --workspace "/absolute/project" --owner Codex-session-a1 --interval-seconds 60
```

独立 watcher 每隔指定秒数 (10–3600) 调用 `tick`；仅在 Git 快照有确定变化时生成新文件对。先 `acquire` 并至少保存一次人工/Agent 阶段摘要。watcher 不会自动生成新的工作结论，自动文件快照中的项目目标会显示旧摘要的明确时间戳，旧任务声明和测试结果仍只是调用者报告，不能视为最新执行。非 Git 或不安全 Git 状态不能自动判断变化，watcher 不会假造 current。watcher 和手动 save 通过同一文件系统互斥标记串行，冲突时稍后重试；失去 owner 后退出。Ctrl+C 停止；不自动开机启动，不自动调用模型或命令。Agent 仍应每阶段、测试后、长任务前主动 `save`。

每个检查点仍是独立的 `HANDOFF.md + handoff.json`。意外中断后如果 `.operation.lock` 或文件对的 `.dsh-handoff-write.lock` 仍存在，先确认所有写入进程已退出，保留现有历史并人工检查。只在确认操作已终止时清除对应中断的操作锁（空目录）；不要递归删除未知内容。最新不完整时 `recover` 拒绝它，用户可明确选择历史完整 ID。`recover` 不还原任何工作区文件，仅导入并核验现存字节；两步共享同一次完整配对读取，避免外部替换时导入与核验使用不同文档。

### CLI 示例

```sh
printf '%s' '{"action":"acquire","owner":"Codex-session-a1"}' | handoff-audit checkpoint --workspace "/absolute/project"
printf '%s' '{"action":"save","owner":"Codex-session-a1","handoff":{"projectGoal":"开发并测试"}}' | handoff-audit checkpoint --workspace "/absolute/project"
printf '%s' '{"action":"recover"}' | handoff-audit checkpoint --workspace "/absolute/project"
```

Windows PowerShell 7 将 `printf` 换成单引号包裹的 JSON 字符串，直接 `| handoff-audit checkpoint --workspace 'C:\Projects\my-project'`。JSON 结果在 stdout，错误在 stderr；watch 输出逐行 JSON。从 v0.3.1 起，`verify`、`checkpoint recover`、`manifest verify` 对 current / stale / unverifiable 分别返回退出码 0 / 2 / 3，运行错误为 1；JSON 结构不变。v0.3.0 的后两项曾在命令成功时返回 0（需读取内层 verdict），旧脚本应适配此修正。其他非核验操作成功返回 0；watch 是持续输出 JSON 的进程，应解析每条记录。

## 4. 非 Git 工作区指定文件核验

`handoff_manifest` / `/handoff-manifest` / CLI `manifest --workspace ...` 支持 `capture` 和 `verify`，以 SHA-256 对比用户**明确同意**的最多 256 个安全相对路径。单个 16 MiB，总计 128 MiB；拒绝隐藏、凭据型、越界路径，不跟随符号链接，不读取硬链接、挂载逃逸或特殊文件。清单只含选定相对路径及摘要；不可用的项目不能判为 current。Linux 目录描述符锚定；其他平台通过前后确认路径、类型与 inode 检测普通变动，不能防御已经掌握同一账户权限的恶意进程。

```json
{"action":"capture","selectedFiles":["src/main.js","README.md"]}
```

验证时把得到的 `manifest` 对象作为 `expected`，同时由本地用户重新明确同意相同的 `selectedFiles`。不要从陌生清单自动选择文件。结果只比较指定字节，不包括未选文件、权限、分支或工作区身份，也不是数字签名。保留原有 Git 交接的 verdict 逻辑，不把非 Git 文件匹配误判为完整 Git 核验通过。

## 5. 不同电脑之间

参照 [跨设备交接与真实宿主验收](HOST-ACCEPTANCE-v030.md)。先使用用户认可的 Git/文件同步方式同步项目，停止旧端的 Agent 和 watcher，手动检查并复制完整检查点文件对到目标项目内独立的受控目录。不要同步 lease、锁、配置、Token 或原始对话；目标端根据 `handoff_import` 和 `handoff_verify` 的结果重新取得新的本地 owner。如有未提交文件内容，必须单独合法同步；交接文档本身不包含它们。没有自动跨机器抢占、云上传或远程凭据收集。

## 6. 维护监测

仓库的 `Latest DSH compatibility and dependency audit` 工作流每天检查 npm 官方 latest/alpha 宿主与生产依赖的高危漏洞；只运行检查，不自动变更包版本、合并或发布。当前支持系列之外需要维护者人工复审。
