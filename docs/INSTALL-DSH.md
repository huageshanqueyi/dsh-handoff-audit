# DeepSeek Harness 安装指南 / DSH installation

DSH retains the original three native tools and optional slash commands; v0.3.0 adds checkpoint and manifest tools. Node.js 22.19+ (22.x) or 24+ and DSH 0.3.0-rc.2/rc.3/rc.4/rc.5 have passed native host tests. No MCP or separate Skill is required for these DSH native integrations. Older 0.2.x hosts are not certified (the 0.2.2-rc.5 acceptance harness found a missing host module); use the tested DSH releases or the independent CLI instead.

**安装范围与实际验收不同**：v0.2.4 保留 `^0.3.0-rc.2`，新增 `>=0.4.0-alpha.1 <0.5.0-0`，允许后续 0.4.x 预览版及正式版尝试安装，不允许 0.2.x、0.3.0-rc.1 或 0.5 系列。已真实验收 `0.4.0-alpha.1`、alpha.2、alpha.3 和 rc.1，真实原生工具、斜杠命令、安全错误检查、隔离 profile 安装/交接/卸载均通过。0.3.0-rc.5 和上述已测试 0.4.0 宿主要求 Node.js `^24.22.3 || >=26.13.1`。尚未发布/未验收的宿主仅允许安装；注册、生命周期或工作区 API 不兼容时安全拒绝，不降低 Git 核验要求，不支持多工作区聚合。日常优先使用已验证宿主。 / Install eligibility is bounded forward compatibility; only the tested hosts have runtime acceptance. Incompatible Host capability checks fail closed.

## 选择版本 / Choose a version

从 [npm](https://www.npmjs.com/package/dsh-handoff-audit) 与 [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases) 查看版本、兼容范围及发布说明。优先使用经验证的最新稳定版，至少使用 0.2.1（含重要安全修复），三个 Agent 推荐选择同一版本。

```sh
npm view dsh-handoff-audit dist-tags.latest
npm view dsh-handoff-audit versions --json
# 将 X.Y.Z / Replace X.Y.Z with the confirmed exact version
dsh plugin --profile web add dsh-handoff-audit@X.Y.Z
```

也可以省略版本：`dsh plugin --profile web add dsh-handoff-audit`。DSH 的无版本解析可能因新包发布不足 24 小时或宿主策略而选择旧版，与 npm 的 `latest` 不等同；安装后核对版本。 / DSH's unversioned resolution is subject to the host's publication-age policy (a release less than 24 hours old may not be selected), and differs from npm latest. Verify the installed version.

直接从 [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases) 下载所选版本的 tgz，无需克隆源码。下面及后续命令中的 `X.Y.Z` 都需换成真实版本号（下载文件可能具有不同文件名，按实际名称安装）：

```sh
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

或从所选发布标签构建（Windows PowerShell、Linux/macOS 终端通用），用 `npm pack` 实际打印的包名替换示例路径：

```sh
git clone --branch vX.Y.Z --depth 1 https://github.com/huageshanqueyi/dsh-handoff-audit.git
cd dsh-handoff-audit
npm ci
npm pack
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

Pick a verified release rather than assuming every future DSH host is compatible. Match all agents' package versions; Schema 1.3 reads 1.0–1.2, not necessarily the other way around. Legacy records may be unverifiable. See [test scope](CROSS-AGENT.md).

将 `web` 替换为自己的 profile。已安装旧版的用户先确认当前 profile，备份必要的设置，再安装本地新版包；不需要改变工具名、指令或交接目录。DSH 桌面版也可在插件页添加生成的 tgz。重新开启会话，确认五个工具已注册（原三项加 checkpoint、manifest）。不要同时启用同名插件的多个版本。

Use the same commands for a local package upgrade, replacing `web` with your actual profile. Open a fresh DSH session. Set its working directory to the same repository-relative directory as the other agent.

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
/handoff-export {"sourceAgent":"DSH","projectGoal":"继续完成任务并记录真实检查结果","outputDir":"handoff"}
```

若文件已存在，只有用户批准更新交接对后才传入 `"overwrite":true`。不支持斜杠指令时调用同名下划线工具即可。导入后必须核验；遇到 stale/unverifiable/error 先核对工作区与文件对，不要盲目继续。详见 [使用文档](USAGE.zh.md) 和 [跨平台示例](CROSS-AGENT.md)。

Uninstall from the chosen profile: `dsh plugin --profile web remove dsh-handoff-audit`. This does not delete handoff documents. DSH host tests use real 0.3.0-rc.2/rc.3/rc.4/rc.5 registries and the four exact 0.4.0 previews above; the bounded forward-install range is not an assertion about every DSH runtime.
