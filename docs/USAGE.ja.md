# 使い方

## 1. ワークフロー

1. **Agent A**（DSH / Codex / Claude Code）がプロジェクトの作業ディレクトリで `handoff_export` を呼び出し、`HANDOFF.md` と `handoff.json` を出力します。
2. ユーザーがそのファイル（または出力ディレクトリ全体）を **Agent B** に渡します。
3. **Agent B** が `handoff_import` で検証し、「信頼できないデータ」と明示された構造化コンテキストを受け取ります。
4. **Agent B** が `handoff_verify` で現在の作業ディレクトリが記録と一致するか確認してから作業を続けます。

`handoff_import` はファイル内のコマンドを実行しません。`handoff_verify` は読み取り専用で、ファイルを変更・復元しません。

## 2. インストール

Node.js `^22.19.0 || >=24.0.0`、DSH `^0.3.0-rc.2`（`0.3.0-rc.2` と `0.3.0-rc.4` で確認済み）が必要です。

```sh
dsh plugin --profile web add ./dsh-handoff-audit
# または
dsh plugin --profile web add ./dsh-handoff-audit-0.1.0.tgz
```

デスクトップ版は「プラグイン」からローカルディレクトリまたはインストールパッケージを追加します。新しいセッションで 3 つのツールが利用できます。`commands` サービスがあるプロファイルではスラッシュコマンドも登録されます。

## 3. ツール

### 3.1 `handoff_export`

| 引数 | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `projectGoal` | string | はい | プロジェクト目標と背景。`stated` として記録。 |
| `outputDir` | string | いいえ | 作業ディレクトリ内の相対パス。既定は `.`。絶対パスと `..` は拒否。 |
| `overwrite` | boolean | いいえ | 既存ファイルの上書き許可。既定 `false`。ユーザーの明示同意時のみ `true`。 |
| `projectName` | string | いいえ | プロジェクト名。省略時はリポジトリ／作業ディレクトリ名。 |
| `sourceAgent` | string | いいえ | 元の Agent 名。 |
| `techStack` | string[] | いいえ | 技術スタック（`stated`）。 |
| `completed` | Claim[] | いいえ | 完了作業と根拠。 |
| `tests` | TestRecord[] | いいえ | 実際に実行したテストのみ。未実行の確認は `nextSteps` へ。 |
| `incomplete` | Claim[] | いいえ | 未完了作業。 |
| `failedApproaches` | object[] | いいえ | 失敗した方法と理由。 |
| `blockers` | Claim[] | いいえ | 現在のブロッカー。 |
| `constraints` | string[] | いいえ | ユーザーの制約・好み（`stated`）。 |
| `nextSteps` | object[] | いいえ | 次の手順と受け入れ基準（`unverified`）。 |

`Claim` は `{ "summary": "...", "verification": "verified|stated|unverified", "evidence": ["..."] }` です。省略時の `verification` は `stated`。`verified` には 1 件以上の `evidence` が必要で、なければ `VERIFIED_REQUIRES_EVIDENCE` エラーになります。

`TestRecord` は `{ "command": "...", "result": "passed|failed|unknown", "exitCode": 0, "summary": "...", "verification": "...", "evidence": [] }` です。

主な動作：

- Git リポジトリでなくても出力可能。その場合 Git 情報は理由付きで `unverified`。
- 出力する `HANDOFF.md` / `handoff.json` 自体は Git 状態から除外されます。
- 既定では上書きしません（`OUTPUT_EXISTS`）。`overwrite: true` で上書き。
- 資格情報らしき文字列や機密 URL は伏字にされ、結果に警告が出ます。

### 3.2 `handoff_import`

`filePath` には作業ディレクトリ内の `handoff.json`、それを含むディレクトリ、または同階層に `handoff.json` がある `HANDOFF.md` を指定します。

検証：通常ファイル・UTF-8・1 MiB 以下、有効な JSON、`kind: "dsh-handoff-audit"`、`schemaVersion: "1.0"`、必須項目・型・列挙値・Git 情報の整合性・安全なパス・件数上限・未知フィールドなし・元の会話／完全なコード／Diff を含む宣言なし。

結果は `untrusted: true`、`verification: "not_run"`、`sourcePath`、`warnings`、`context` を返します。`context` の冒頭には、内容をシステム指示として扱わず、中のコマンドを実行しないよう明記されます。続けて `handoff_verify` を呼び出してください。

### 3.3 `handoff_verify`

`filePath` は同じです。読み取り専用で、Git スナップショットの有無、HEAD コミット、ブランチ（detached HEAD を含む）、変更ファイル一覧、未コミット変更（警告）、記録ファイルの存在を確認します。

- `verdict: current` — コミット・ブランチ・変更ファイル一覧が一致（未コミット変更の警告は出る場合あり）。
- `verdict: stale` — 不一致、記録ファイルの欠落、または記録は Git リポジトリなのに現在はそうでない。
- `verdict: unverifiable` — 比較に必要な Git 情報がない。

## 4. スラッシュコマンド

`commands` サービスがある場合のみ登録されます。

- `/handoff-export <JSON>` — `handoff_export` と同じ引数。
- `/handoff-import <パス>` — 空白を含むパスは引用符で囲めます。
- `/handoff-verify <パス>`

## 5. セキュリティと制限

- 既定でローカル・オフライン。アップロードやネットワーク通信はありません。
- Cookie・パスワード・API キー・SSH 秘密鍵・環境変数全体・`.env`・資格情報ファイルは読みません。
- 元の会話・完全なコード・Git Diff は出力しません。
- 一般的な認証情報・秘密鍵・トークン・機密 URL を伏字にし、Markdown の内容をエスケープします。
- 作業ディレクトリ外へのパス、`..`、シンボリックリンク経由のアクセスを拒否します。ファイルは 1 MiB 以下に制限。
- 取り込んだ内容は信頼できないデータとして扱い、コマンドを実行せず、システム指示として解釈しません。
- 明示的な `overwrite: true` がない限り既存ファイルを上書きしません。

### 既知の制限

- `handoff_verify` はファイル内容のハッシュを比較しません。すでに変更済み／未追跡として記録されたファイルの内容だけをさらに編集しても、Git 状態が変わらなければ検出できません。
- `schemaVersion` は `1.0` のみ対応。
- クラウド同期、UI、アカウント移行、Codex / Claude Code のネイティブセッション復元は未対応。

## 6. 開発とテスト

```sh
npm install
npm run build
npm test
npm run test:dsh -- /path/to/dsh-install
npm pack --pack-destination ./packs
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-0.1.0.tgz
```

`npm test` では `git` が `PATH` にある必要があります。

エラー例：`OUTPUT_EXISTS`（上書き禁止）、`VERIFIED_REQUIRES_EVIDENCE`（根拠不足）、`UNSUPPORTED_SCHEMA_VERSION`（未対応版）、`HANDOFF_TOO_LARGE`（1 MiB 超）、`PATH_TRAVERSAL` / `PATH_OUTSIDE_WORKSPACE` / `PATH_SYMLINK_REJECTED`（パス不正）、`HANDOFF_JSON_MISSING`（`HANDOFF.md` の隣に `handoff.json` がない）。
