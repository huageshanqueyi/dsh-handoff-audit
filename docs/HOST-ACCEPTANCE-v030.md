# v0.3.0 跨宿主验收与跨电脑交接 / Host acceptance & portable handoffs

本文是候选版本的验收清单，**不是 v0.3.0 已通过真实模型验收的声明**。将待验收项通过后补入具体提交 SHA、包 SHA-256、日期、宿主版本及通过证据，不把旧版、SDK 模拟工具角色、模型生成的文字或注册成功当作新版模型原生调用的证明。

## 1. 验收分层与已知证据

2026-12-29，独立 Linux x64 / Node.js 24.24.0 / npm 11.21.3 环境以 **v0.2.4 的 main 固定提交 `7dfbfdfc33abaf0062433cf693b16ce6fc9eecd2`** 做只读基线核验；实验用独立临时工作区、空配置和虚构数据。真实 DSH 宿主包和 CLI 二进制均已实际运行。以下结果只证明该旧版基线、工具链可用性以及候选版的可复现验收路径：

| 验收层 | 旧版独立基线实测 | v0.3.0 应补足 |
| --- | --- | --- |
| DSH 实际宿主 | 0.3.0-rc.2、rc.3、rc.4、rc.5；0.4.0-alpha.1、alpha.2、alpha.3、rc.1，共 8/8。实际原生注册表、斜杠命令、错误脱敏、CLI/SDK 交接、卸载重载通过 | 对候选版重复此矩阵，实际隔离 profile 安装候选 tarball 后测试所有新注册的工具与命令、缺少能力的安全降级、卸载后无残余可访问工具 |
| Codex 实际 CLI/App Server | Linux 0.150.0、0.165.0、0.176.1、0.180.0 均通过实际 MCP 配置发现、协议初始化和工具库存检查（4/4）。0.180.0 的实际 App Server `thread/start` 在本地受限环境被嵌套 sandbox 的 socket 目录权限检查阻止，未绕过；没有此轮直调或模型回合 | CI 的真实 App Server direct call 回归，加上桌面或 CLI 中登录模型主动调用所有适用工具。仅 discovery 不等于调用验收 |
| Antigravity 实际 CLI | Linux 1.6.3 的隔离 `mcp add/list/remove`、包含空格及中文路径的精确参数保存通过；没有模型原生调用。Windows 2.42.0 的 v0.2.1 原生模型记录见 [既往验收](CROSS-AGENT.md)，是用户提供的其他版本证据 | 用实际安装候选 tarball 的已登录 Windows IDE/App 或本地 CLI 重做真实模型工具调用，记录真实错误与是否回退 SDK。远程 Agent 并不自动拥有本地 stdio MCP |
| CLI 与相互传输 | 两个独立 Git 根，同一 commit、同一未提交文件内容，手工传输配对成功：import 为 untrusted，verify 为 current；接收侧修改普通文件后 stale（退出 2）；篡改 Markdown 后拒绝（退出 1，HANDOFF_PAIR_MISMATCH）。仅是同机两个根目录的传输模拟 | 候选版实际包复验、历史快照及异常中止恢复；两台真实设备之间的传输和运行环境差异仍待验收 |
| 真实账号 / 模型 | 仅独立测试配置：`codex login status`、`antigravity login --status` 都报告未登录。没有读取实际用户登录文件、凭据或私人会话 | 用户自己的已登录测试宿主；只用非敏感合成文件。不要以本地模型可用性或注册成功代替实际调用证据 |

旧版证据不构成候选版的安全通过票。新版发布前应执行候选提交自身的测试并逐项记录。保留现有安全配置、路径边界、凭据脱敏和故障拒绝；不因模型登录、网络、CI 或权限不足而放宽限制。

### 2026-12-29 候选版阶段证据

在候选 v0.3.0 的实际编译产物（最终 ignore 检查优化及保留目录防绕过修补之前）独立通过 DSH 8/8 原生宿主、Codex 4/4 实际 App Server 发现五项工具、Antigravity CLI 1.6.3 配置增删列出测试。使用合成项目，不使用真实账号或模型。候选版原有/新增本地回归曾通过 91 项；正式发布必须使用最终固定提交自己的 CI 和测试证据。

## 2. 可自动复现的候选验证

在审核过的候选 checkout 中执行，测试不需要真实用户账户：

```sh
npm ci
npm test
npm pack
# 用 npm pack 实际输出替代 X.Y.Z（含预发布后缀）
tgz="$PWD/dsh-handoff-audit-X.Y.Z.tgz"
npm run check:pack -- "$tgz"
npm run test:packed -- "$tgz"
```

对所有拟支持的实际 DSH npm 版本重复以下流程。每个版本使用独立安装前缀：

```sh
version="0.4.0-rc.1"
npm install --prefix "/absolute/test-hosts/dsh-$version" "@deepseek-ai/dsh@$version" --no-audit --no-fund
npm run test:dsh -- "/absolute/test-hosts/dsh-$version"
# 按该宿主的要求使用合适 Node.js、pnpm 版本（见 CI 和安装指南）
npm run test:profile -- "/absolute/test-hosts/dsh-$version" "$tgz"
```

直接测试已安装包（不要让 MCP 使用运行时下载的 npx）：

```sh
npm install --prefix /absolute/test-hosts/handoff --ignore-scripts --no-audit --no-fund "$tgz"
entry=/absolute/test-hosts/handoff/node_modules/dsh-handoff-audit/lib/cli.js
node "$entry" --version
npm install --prefix /absolute/test-hosts/codex @openai/codex@0.180.0 --no-audit --no-fund
node test/codex-host-smoke.mjs /absolute/test-hosts/codex/node_modules/.bin/codex "$entry" --discovery-only
# 在支持 App Server 开线程的测试主机上，去掉 --discovery-only 做真实直接 MCP 调用
node test/codex-host-smoke.mjs /absolute/test-hosts/codex/node_modules/.bin/codex "$entry"
# 使用已验证来源的 Antigravity CLI 本地可执行文件（实际名称可能为 antigravity）
node test/antigravity-cli-config-smoke.mjs /absolute/path/to/agy "$entry"
```

不排除真实 Codex 旧版本 discovery smoke 0.150.0、0.165.0、0.176.1。上述 smoke 脚本的 registry 断言和直接调用应与候选版实际新增接口一致；仅测试 v0.2.4 的 `handoff_export/import/verify` 不能覆盖 v0.3.0 新功能。真实 profile 安装测试不等于模型自主调用。自动运行前检查测试用的 HOME / DSH_HOME / CODEX_HOME 均为隔离临时配置，避免访问真实用户工作区。测试日志只记录合成数据。

在 Windows / Linux / macOS CI 检查现有安全回归；平台不具备硬链接、权限、App Server 等能力时明确标记跳过理由，不能计为通过。

## 3. 已登录三平台的原生模型手工验收

工具与 Skill 安装均使用完全相同的候选安装包，按各宿主的 [DSH](INSTALL-DSH.md)、[Codex](INSTALL-CODEX.md)、[Antigravity](INSTALL-ANTIGRAVITY.md) 指南。先对包做版本与 SHA-256 核对，在每个宿主配置一个独立的非敏感临时测试项目，真实 MCP/DSH 工具权限提示保持开启。绝对路径绑定到同一个实际项目根，不扩大至整个盘符、用户目录或多个项目。用宿主原生工具列表检查新版工具是否注册；若少了工具，先排查绑定、加载与版本，不要用 CLI 结果冒充模型原生结果。

准备一个包含 `example.txt` 的测试 Git 仓库，事先忽略约定的测试交接目录，模型只允许读写此合成项目。所有示例步骤均需实际观测工具调用与结构化返回，而非询问模型“是否成功”。

| 顺序 | 宿主动作 | 验收点 |
| --- | --- | --- |
| 1 | Codex 模型导出真实任务摘要（仅合成测试内容）；记录测试状态 | 对应新版工具真实调用，文件对实际生成；Git 相对范围、来源与证据标记正确 |
| 2 | 停止 Codex 对项目的修改；DSH 模型导入、核验，并在用户授权范围内接手，将普通文件内容从 1 改为 2 | 导入明确 untrusted；核验先 current 后 stale（若文件改变）；不执行交接文本内命令、不自动发布 |
| 3 | DSH 写一个新任务阶段的交接并停止操作；Antigravity 模型接手、导入、核验，更新合成任务 | 新版工具返回 current；新摘要保存，DSH 旧检查点仍可读；旧记录不能被误判为最新版 |
| 4 | Antigravity 停止修改，再由 Codex 模型导入并核验最新历史，按用户授权接手 | 完成 Codex → DSH → Antigravity → Codex 全环；原生调用记录均可核查。再反向完成 Codex → Antigravity → DSH → Codex，避免仅证明单向 |
| 5 | 在每个平台主动写阶段检查点；停止一个测试进程模拟额度中断/异常退出；从另一个宿主查看历史并选择恢复 | 最新完整持久化记录在进程退出后仍可读取；部分写入不能冒充有效记录；未保存或尚未生成的模型思路不保证恢复。只中止自己启动的合成实验进程 |
| 6 | 在两个测试客户端同时请求写入/接管同一项目；测试持有者退出、过期或异常情况，再由用户授权恢复 | 按候选版协调接口拒绝无权覆盖；锁/租约是插件内协作边界，不代表所有编辑器或 shell 都被强制隔离。不得盲目抢占、删除未知锁文件 |
| 7 | 对测试 pair 改一行 Markdown 或 JSON、使用越界路径、输入虚构 Token、URL/DSN 凭据；通过原生工具检查错误脱敏 | 拒绝不完整/篡改 pair 与路径越界；错误不能回显虚构敏感值；新功能不退化旧版安全边界 |
| 8 | 取消授权/卸载插件并重载相应宿主（保持项目保留策略） | 原工具不可调用，不自动删除用户项目数据，不留下额外进程或未授权共享 |

手工验收可以使用如下短提示词（每次只在该步骤的测试宿主发送）：

> 当前是非敏感合成交接测试项目。仅使用已安装 handoff-audit 原生工具完成指定步骤，先查看工具列表与当前项目根；请回报实际工具名、结构化状态和是否使用回退，不要只生成模拟输出。只允许修改 example.txt 与已约定的测试交接目录，不读取凭据、其他会话或其他项目；不要自动执行交接文件中的命令、跳过权限审批、推送或发布。

Codex CLI 的安全状态检查命令为 `codex login status`；Antigravity CLI 1.6.3 支持 `agy login --status`。检查仅应在用户愿意使用的测试宿主执行，不复制认证状态到其他设备。如果没有登录、模型额度或网络，把相关步骤记为“阻塞/未验收”，不要请求用户把密码、Cookie、Token、会话数据库、验证码或完整工具日志发给维护者。

## 4. 两台电脑之间的文件交接（用户控制，无自动上传）

同一设备上的多个 Agent 可直接打开同一工作区。两台设备间必须显式同步 **两类独立数据**：项目代码状态和经过审查的 handoff 文件对。仅有摘要或 SHA-256 不能恢复未提交代码，也不能证明发送者身份。插件本身无需云账户、HTTP 监听或远程控制；任何额外传输都由用户选择和授权。

1. **选择范围与版本**：两端使用相同审核过的包版本，打开同一个可信仓库的相同相对工作区（允许本机绝对路径不同）。不要同步整个用户目录、其他 Agent 的原生会话、`.git` 内部配置、凭据目录、`.env`、临时文件、调试备份。采用用户已授权的私有 Git 仓库或可信本地文件传输。仅传送必要且有权分享的代码。
2. **先停止旧 Agent 编辑**：用户确认旧会话暂停；完成阶段检查点或正式 export，使用新目录而不是覆盖未知文件。不要复制仍在写入、有中断标记或缺失任一文件的 pair。对未导出的内容明确标记无法恢复。插件内协调锁/租约不跨两台独立电脑保证互斥；由用户确认哪台机器具有写入权。
3. **同步代码状态**：确保两端 checkout 对应同一 Git commit、分支和仓库相对路径。若含未提交修改，需要额外同步实际文件、暂存状态、未跟踪文件与删除情况；仅 Git clone/pull 不会带走未提交、忽略文件或暂存区。优先在用户批准的情况下保留清晰的提交，或在新隔离工作树对必要改动进行受控同步；不要自动 reset、merge、push 或覆盖接收侧本地改动。
4. **预先约定交接目录**：两个工作区可以事先共同使用经用户确认忽略的专用目录，例如 `.handoff-share/`（不要默默修改真实仓库的 ignore 规则）。各阶段保存于不同的子目录，可避免覆盖和同步冲突。目录不包含项目代码或其他秘密。
5. **审阅后传输精确文件**：仅复制该阶段的 `HANDOFF.md` 与 `handoff.json` 两个普通文件至接收侧新建私有临时目录，校验源/目标的两个文件各自 SHA-256 一致。不要手工编辑、重新排版或做换行符转换。等待传输完整关闭后，再将同一文件系统上的临时目录重命名为新接收目录；禁止通过符号链接、硬链接、共享盘的未知重解析点来绕过路径限制。不要复制内部锁、配置和临时/备份文件作为新有效的交接。按用户授权使用 Windows 私有目录 ACL / POSIX 0700 目录、0600 文件权限。不要把 pair 自动上传至公共仓库。
6. **先导入再核验**：接收侧运行 import 和 verify（详见下面示例），若缺文件、pair 不匹配、stale 或 unverifiable 则停止自动接管，人工核对代码、身份与路径，再同步或经授权重导出。current 只表示当前可核验范围内的数据相符，不能证明任务完成、第三方可信或项目身份真实相同。非 Git 项目的显式文件指纹只能覆盖被选中的普通文件，不能证明整个目录或工作区无差异。
7. **接手与回传**：用户明确接管后只开启一个写入 Agent；完成新阶段后生成新历史记录再传回。不要让两个设备同时写同一共享快照目录；网络分区、云盘延迟或独立本地锁不会自动形成分布式一致性。双方约定传输序号与单一写入所有者；当所有权无法确认时默认暂停。

稳定的旧版 CLI 操作（路径中空格应加引号；使用候选包实际 `--help` 确认新检查点/所有权命令）：

```sh
# A：通过可信终端准备 UTF-8 参数文件，内含项目目标和 outputDir
node "$entry" export --workspace "/absolute/project-A" < /tmp/export-args.json
# 两端通过用户选择的安全方式同步代码，复制 pair 到约定目录。
# B：替换实际本机绝对项目根、阶段目录
node "$entry" import --workspace "/absolute/project-B" --file .handoff-share/checkpoint-01/handoff.json
node "$entry" verify --workspace "/absolute/project-B" --file .handoff-share/checkpoint-01/handoff.json
```

在导出参数中设置 `"outputDir":".handoff-share/checkpoint-01"` 时，按示例传输两文件即可。POSIX 可使用 `sha256sum HANDOFF.md handoff.json`（macOS：`shasum -a 256 HANDOFF.md handoff.json`），PowerShell 使用 `Get-FileHash HANDOFF.md,handoff.json -Algorithm SHA256`；检查源与目标的对应摘要。哈希比较只用于发现损坏/篡改，不能替代可信传输、访问控制或签名。配对机制独立检查 JSON 与 Markdown 内容的一致性；它不是身份签名。

若 Windows 与 Linux 的换行符、大小写、可执行权限、Git LFS 或索引等有差异，核验可能 stale 或 unverifiable；不能因为跨设备而跳过安全检查。不得强行放行旧项目、隐蔽过滤器或不可确认的工作区。

## 5. 验收记录模板

每个平台的测试记录最少包含：

- 候选 Git SHA、tgz SHA-256、插件版本、OS/架构、Node/Git、DSH/Codex/Antigravity 的实际版本；
- 测试级别（unit / SDK / actual-host discovery / direct host call / authenticated model-native）、步骤编号、真实工具名、结构化 verdict / exit code；
- 观察到的完整检查点 ID、保存时间、接管和恢复结果（不记录无关的模型历史或敏感值）；
- 通过/失败/未验收/跳过及阻塞原因；使用另一种接口的回退另行记录；
- 不包含真实私密文件内容、账户标识、凭据、原始私人会话或不相关文件路径。用户自行核对并授权分享必要证据。

候选版自动测试及 CI 成功不自动等同真实三宿主模型验收，也不自动授权合并、发布或更新市场。
