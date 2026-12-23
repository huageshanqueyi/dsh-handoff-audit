# DeepSeek Harness 安装指南 / DSH installation

DSH retains the three native tools and optional slash commands. Node.js 22.19+ (22.x) or 24+ and DSH 0.3.0-rc.2/rc.4 are the compatibility targets. No MCP or separate Skill is required for DSH.

v0.2.1 已发布至 [npm](https://www.npmjs.com/package/dsh-handoff-audit/v/0.2.1) 和 [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/tag/v0.2.1)。指定版本安装（首次发布后 DSH 的无版本号安装可能选择发布较早的旧版）：

```sh
dsh plugin --profile web add dsh-handoff-audit@0.2.1
```

也可直接下载 [Release tgz](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/download/v0.2.1/dsh-handoff-audit-0.2.1.tgz) 后在下载目录执行 `dsh plugin --profile web add ./dsh-handoff-audit-0.2.1.tgz`，无需克隆源码。或者从固定发布标签构建（Windows PowerShell、Linux/macOS 终端通用）：

```sh
git clone --branch v0.2.1 --depth 1 https://github.com/huageshanqueyi/dsh-handoff-audit.git
cd dsh-handoff-audit
npm ci
npm pack
dsh plugin --profile web add ./dsh-handoff-audit-0.2.1.tgz
```

将 `web` 替换为自己的 profile。已安装旧版的用户先确认当前 profile，备份必要的设置，再安装本地新版包；不需要改变工具名、指令或交接目录。DSH 桌面版也可在插件页添加生成的 tgz。重新开启会话，确认三个工具已注册。不要同时启用同名插件的多个版本。

Use the same commands for a local package upgrade, replacing `web` with your actual profile. Open a fresh DSH session. Set its working directory to the same repository-relative directory as the other agent.

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
/handoff-export {"sourceAgent":"DSH","projectGoal":"继续完成任务并记录真实检查结果","outputDir":"handoff"}
```

若文件已存在，只有用户批准更新交接对后才传入 `"overwrite":true`。不支持斜杠指令时调用同名下划线工具即可。导入后必须核验；遇到 stale/unverifiable/error 先核对工作区与文件对，不要盲目继续。详见 [使用文档](USAGE.zh.md) 和 [跨平台示例](CROSS-AGENT.md)。

Uninstall from the chosen profile: `dsh plugin --profile web remove dsh-handoff-audit`. This does not delete handoff documents. DSH host tests use real rc.2/rc.4 registries; existing compatibility is retained, not an assertion about every DSH release.
