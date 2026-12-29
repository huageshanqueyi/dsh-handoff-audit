# 使い方


**v0.2.1 セキュリティ更新**：ハードリンクを拒否し、JSON エラーに原文を表示せず、POSIX で出力・一時・バックアップを 0600 に制限します。Windows はディレクトリの ACL を継承するため非公開の作業領域を使用してください。Schema 1.3 は実行ビットを検証し、1.0–1.2 も読み込めますが変更ファイルがある旧記録は unverifiable。双方が Git の実行ビットを無視する場合は対象外、設定が異なるか不明な場合は unverifiable です。

[DSH](INSTALL-DSH.md) · [Codex](INSTALL-CODEX.md) · [Antigravity](INSTALL-ANTIGRAVITY.md) · [Cross-agent CLI/MCP](CROSS-AGENT.md)

## 1. ワークフロー

1. **Agent A**（DSH / Codex / Antigravity）がプロジェクトの作業ディレクトリで `handoff_export` を呼び出し、`HANDOFF.md` と `handoff.json` を出力します。
2. ユーザーがそのファイル（または出力ディレクトリ全体）を **Agent B** に渡します。
3. **Agent B** が `handoff_import` で検証し、「信頼できないデータ」と明示された構造化コンテキストを受け取ります。
4. **Agent B** が `handoff_verify` で現在の作業ディレクトリが記録と一致するか確認してから作業を続けます。

`handoff_import` はファイル内のコマンドを実行しません。`handoff_verify` は読み取り専用で、ファイルを変更・復元しません。

## 2. インストール

Node.js `^22.19.0 || >=24.0.0`、DSH `^0.3.0-rc.2 || >=0.4.0-alpha.1 <0.5.0-0`（`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、検証済みプレビュー `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`（実際に検証したバージョン） で確認済み）が必要です。

後続の 0.4.x プレビュー・安定版もインストール可能ですが、動作確認は記載の実ホストに限ります。登録・ライフサイクル・作業範囲 API が適合しない場合は安全に拒否し、Git 検証を維持します。

```sh
dsh plugin --profile web add ./dsh-handoff-audit
# または
dsh plugin --profile web add ./dsh-handoff-audit-X.Y.Z.tgz
```

例の `X.Y.Z` はダウンロードまたはビルドしたパッケージの実際のバージョン（セキュリティ修正のため 0.2.1 以上）に置き換えてください。[バージョン選択とインストール](INSTALL-DSH.md) 参照。

デスクトップ版は「プラグイン」からローカルディレクトリまたはインストールパッケージを追加します。新しいセッションで 5 つのツール（checkpoint と manifest を含む）が利用できます。`commands` サービスがあるプロファイルではスラッシュコマンドも登録されます。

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

検証：通常ファイル・UTF-8・1 MiB 以下、有効な JSON、`kind: "dsh-handoff-audit"`、schemaVersion `1.0`、`1.1`、`1.2` または `1.3`、必須項目・型・列挙値・Git 情報の整合性・安全なパス・件数上限・未知フィールドなし・元の会話／完全なコード／Diff を含む宣言なし。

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
- Git メタデータ、入力された要約と、許可された変更済み通常ファイルのバイトをローカルで指紋計算に使用します。内容は出力せず、既知の認証情報パス（`.env`、秘密鍵、credentials 等）とシンボリックリンクは読みません。環境変数やアカウント認証情報を収集しません。
- 元の会話・完全なコード・Git Diff は出力しません。
- 一般的な認証情報・秘密鍵・トークン・機密 URL を伏字にし、Markdown の内容をエスケープします。 伏字化は完全ではないため、共有前に手動で確認してください。
- 作業ディレクトリ外へのパス、`..`、シンボリックリンク経由のアクセスを拒否します。ファイルは 1 MiB 以下に制限。
- 取り込んだ内容は信頼できないデータとして扱い、コマンドを実行せず、システム指示として解釈しません。
- 明示的な `overwrite: true` がない限り既存ファイルを上書きしません。

### 既知の制限

- コミット・ブランチ・変更ファイル一覧とインデックス／作業ツリーの SHA-256 指紋を比較します。Git 状態が同じでも内容の変更を検出します。旧版の変更ファイル、機密パス、シンボリックリンク、安全に測定できないファイルは `unverifiable`（明確な不一致があれば `stale`）になります。
- **Git の隔離**：状態とインデックスの確認には最小限の一時設定を使い、外部フィルター、fsmonitor、フック、ネットワークプロトコルを実行しません。有効なグローバル無視ルール（`core.excludesFile` または XDG の既定 ignore）を最大 8 MiB のデータとして隔離環境へ複製し、実行可能な設定は復元しません。読み取れない・特殊・相対パス・上限超過の無視ルール、独自フィルター、include、再現できないインデックスやサブモジュール状態は `unverified` / `unverifiable` とします。
- **作業範囲**：現在の作業ディレクトリ内の変更とインデックス指紋のみを収集します。旧記録の範囲外パスは名前を表示せずに除外します。HEAD とブランチはリポジトリ全体の情報で、Schema 1.2 は `git.workspacePath`（ルートは `.`）を記録・比較し、異なる兄弟ディレクトリを一致と判定しません。1.0/1.1 または伏字により範囲が不明な場合は `unverifiable`。端末の絶対パスは記録しません。
- **インデックスの非表示フラグ**：作業範囲内の `assume-unchanged` と `skip-worktree` を検出し、元のインデックスを変更せずに `unverified` / `unverifiable` とします。
- **ペアの整合性**：新しい Markdown は JSON と対応する SHA-256 マーカーを含み、読み込み・検証時に両方の内容を照合します。独自の JSON ファイル名も同じディレクトリの HANDOFF.md と照合し、不一致を拒否します。欠落またはマーカーのないペアは警告付きで読み込めますが、完全一致とは判定しません。電子署名ではありません。
- **書き込み中断**：排他的な `.dsh-handoff-write.lock` の下で両ファイルを準備し、通常の上書き失敗時は復元を試みます。中断や復元失敗時にはマーカーを残し、読み込みを拒否します。実行中の出力処理がないことを確認し、同じディレクトリの隠し `.bak` バックアップを確認して不完全なファイルを復元または移動し、マーカーを削除して再出力してください。二つのファイルは一つの原子的な操作では置換できません。
- 新規出力はスキーマ `1.3` です。旧版 `1.0`、`1.1`、`1.2` も読み込めますが、1.0/1.1 は作業範囲の情報を持たず、1.2 は実行ビットの証拠を持たず、旧プラグインは新形式を読み込めません。
- クラウド同期、UI、アカウント移行、Codex / Claude Code のネイティブセッション復元は未対応。

**指紋の範囲（1.1）**：Git が変更として報告したファイルのみを対象とし、無視されたファイルや報告されない変更は対象外です。通常ファイルは 1 ファイル 16 MiB、合計 128 MiB まで。測定できない指紋は null とし完全一致とは判定しません。OS 間の改行コード変換も作業ツリー指紋に影響します。インデックスの指紋は Git オブジェクト ID・モード・ステージから計算し、内容は出力しません。ファイルや作成者の真正性を保証するものではありません。作業・テストの根拠は `evidenceOrigin: "caller_reported"`。出力前に両ファイルの 1 MiB 制限を確認します。

## 6. 開発とテスト

```sh
npm install
npm run build
npm test
npm run test:dsh -- /path/to/dsh-install
npm pack --pack-destination ./packs
# X.Y.Z は実際のパッケージバージョンに置き換え
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-X.Y.Z.tgz
```

`npm test` では `git` が `PATH` にある必要があります。

エラー例：`OUTPUT_EXISTS`（上書き禁止）、`VERIFIED_REQUIRES_EVIDENCE`（根拠不足）、`UNSUPPORTED_SCHEMA_VERSION`（未対応版）、`HANDOFF_TOO_LARGE`（1 MiB 超）、`PATH_TRAVERSAL` / `PATH_OUTSIDE_WORKSPACE` / `PATH_SYMLINK_REJECTED`（パス不正）、`HANDOFF_JSON_MISSING`（`HANDOFF.md` の隣に `handoff.json` がない）。
