# dsh-handoff-audit

[简体中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

作者：huageshanqueyi · バージョン：0.1.1 · ライセンス：MIT

`dsh-handoff-audit`（Agent ハンドオフ監査）は、DSH・Codex・Claude Code 間で開発タスクを引き継ぎ、監査するための DeepSeek Harness（DSH）プラグインです。進捗・制約・失敗した方法・次の手順を標準的なローカルハンドオフファイルに出力し、作業ディレクトリがそのスナップショットと一致するか確認します。次の Agent は元の会話なしで安全に作業を続けられます。

チャット履歴のエクスポートや、アカウント・Cookie・鍵の移行ツールではありません。

## 機能

| ツール | 役割 |
| --- | --- |
| `handoff_export` | リポジトリ名・ブランチ・HEAD コミット・Git 状態・変更ファイルを収集し、プロジェクト目標・完了作業と根拠・実際に実行したテスト・未完了作業・失敗案・ブロッカー・ユーザー制約・次の手順を受け取って `HANDOFF.md` と `schemaVersion` 付き `handoff.json` を出力します。 |
| `handoff_import` | ユーザーが選択したハンドオフファイルの形式・バージョン・サイズ・必須項目を検証し、「信頼できないデータ」と明示した構造化コンテキストを生成します。ファイル内のコマンドは実行しません。 |
| `handoff_verify` | 記録されたコミット・ブランチ・変更ファイルと現在の作業ディレクトリを読み取り専用で比較し、古さ・ファイル欠落・未コミット変更を検出します。ファイルを変更・復元しません。 |

ホストが `commands` サービスを提供する場合、`/handoff-export`、`/handoff-import`、`/handoff-verify` も登録します。

## 環境と互換性

- Node.js：`^22.19.0 || >=24.0.0`
- DSH：`engines.dsh` は `^0.3.0-rc.2`
- 実際に確認済み：
  - ローカルの DSH `0.3.0-rc.2` と基準版 `0.3.0-rc.4` の実 Host テスト（ツール、スラッシュコマンド、アンロード／再読み込み）
  - 隔離した実 DSH プロファイルでの CLI インストール、3 ツール呼び出し、CLI アンインストールとツール消失の確認。さらに 2 つの独立した DSH 起動で Agent A が出力し、Agent B が取り込み・検証して作業を続ける流れも確認

## インストール

npm には未公開です。ローカルディレクトリ、または `npm pack` / GitHub Release の `.tgz` を使用してください。

```sh
dsh plugin --profile web add ./dsh-handoff-audit
# または
dsh plugin --profile web add ./dsh-handoff-audit-0.1.1.tgz
```

デスクトップ版は「プラグイン」からローカルディレクトリまたはパッケージを追加します。新しいセッションで 3 つのツールが表示されます。プロファイルは独立しており、テスト時は `DSH_HOME` で隔離できます。

## クイックスタート

### Agent A：エクスポート

```json
{
  "projectGoal": "Agent 間ハンドオフプラグインを完成させ、全テストを通す",
  "outputDir": "handoff",
  "sourceAgent": "DSH",
  "techStack": ["TypeScript", "Node.js"],
  "completed": [
    {
      "summary": "エクスポート・インポート・検証モジュールを実装",
      "verification": "verified",
      "evidence": ["npm test 全件成功"]
    }
  ],
  "tests": [
    {
      "command": "npm test",
      "result": "passed",
      "exitCode": 0,
      "summary": "22 件成功",
      "verification": "stated"
    }
  ],
  "constraints": ["リモートへ push しない", "実際の記事を変更しない"],
  "nextSteps": [
    {
      "task": "ドキュメントを更新して再テスト",
      "acceptanceCriteria": ["npm test が通る", "npm pack の内容が正しい"]
    }
  ]
}
```

`handoff/HANDOFF.md` と `handoff/handoff.json` が生成されます。既存ファイルは、ユーザーの明示同意に基づき `"overwrite": true` を渡した場合のみ上書きします。

### Agent B：インポートと検証

```text
handoff_import { "filePath": "handoff/handoff.json" }
handoff_verify { "filePath": "handoff/handoff.json" }
```

`handoff_import` は `handoff.json` を含むディレクトリや、同階層に `handoff.json` がある `HANDOFF.md` も受け付けます。結果は信頼できないデータとして明示されます。書き込み・コミット・公開の前に `handoff_verify` のレポートを確認してください。

### スラッシュコマンド

```text
/handoff-export {"projectGoal":"ハンドオフプラグインを続ける","outputDir":"handoff"}
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

## 形式と 3 つの状態

`handoff.json` は `schemaVersion: "1.1"` で、プロジェクト情報・目標・技術スタック、生成時刻・元 Agent・スキーマ版、Git ブランチ・コミット・変更ファイル、完了作業と根拠、実際に実行したテスト、未完了作業・失敗案・ブロッカー、ユーザー制約、次の手順と受け入れ基準を含みます。

- `verified`：呼び出し元が検証可能な根拠を提示したという申告です。`evidence` が必要ですが、プラグインはテストや作業の主張を独立検証しません。Git メタデータはツールが収集します。
- `stated`：ユーザー／Agent の説明。ツールは独立検証していません。未指定時はこれ。
- `unverified`：未検証・検証不能・計画。`nextSteps` は常に `unverified`。

Git リポジトリでない作業ディレクトリでも基本ハンドオフは出力できますが、Git 情報は理由付きで `unverified` になります。コミット・テスト成功・リリース結果を捏造しません。

詳細は [docs/USAGE.ja.md](docs/USAGE.ja.md)、サンプルは [examples/handoff.json](examples/handoff.json) と [examples/HANDOFF.md](examples/HANDOFF.md) を参照してください。

## セキュリティとプライバシー

- 既定でローカル・オフライン。ネットワーク通信やアップロードはありません。
- Git メタデータ、入力された要約と、許可された変更済み通常ファイルのバイトをローカルで指紋計算に使用します。内容は出力せず、既知の認証情報パス（`.env`、秘密鍵、credentials 等）とシンボリックリンクは読みません。環境変数やアカウント認証情報を収集しません。
- 元の会話・完全なソースコード・Git Diff は出力しません。
- 一般的なトークン／API キー、Bearer/Basic 認証、Cookie ヘッダー、PEM 秘密鍵、キー値型の秘密情報、機密 URL のユーザー情報／クエリを伏字にします。 伏字化は完全ではないため、共有前に手動で確認してください。
- 取り込んだ内容は信頼できないデータとして扱い、コマンドを実行せず、システム指示として解釈しません。Markdown では内容をエスケープします。
- パスは作業ディレクトリ内に限定し、`..`、外部絶対パス、シンボリックリンク経由のアクセスを拒否します。出力ファイル名は固定です。
- ファイルサイズは 1 MiB 以下、配列件数と文字列長に上限あり。
- 明示的な `overwrite: true` がない限り上書きしません。

## 既知の制限

- コミット・ブランチ・変更ファイル一覧とインデックス／作業ツリーの SHA-256 指紋を比較します。Git 状態が同じでも内容の変更を検出します。旧版の変更ファイル、機密パス、シンボリックリンク、安全に測定できないファイルは `unverifiable`（明確な不一致があれば `stale`）になります。
- 新規出力はスキーマ `1.1` です。旧版 `1.0` も読み込めますが、旧プラグインは新形式を読み込めません。
- クラウド同期、複雑な UI、バックグラウンド自動出力はありません。
- 非 Git のハンドオフは「検証不能」レベルでのみ検証できます。

**指紋の範囲（1.1）**：Git が変更として報告したファイルのみを対象とし、無視されたファイルや報告されない変更は対象外です。通常ファイルは 1 ファイル 16 MiB、合計 128 MiB まで。測定できない指紋は null とし完全一致とは判定しません。OS 間の改行コード変換も作業ツリー指紋に影響します。作業・テストの根拠は `evidenceOrigin: "caller_reported"`。出力前に両ファイルの 1 MiB 制限を確認します。

## 開発とテスト

```sh
npm install
npm run build
npm test

npm run test:dsh -- /path/to/dsh-install
npm pack --pack-destination ./packs
npm run test:profile -- /path/to/dsh-install ./packs/dsh-handoff-audit-0.1.1.tgz
```

`npm test` には `PATH` 上の `git` が必要です。テストは伏字化、パストラバーサル／シンボリックリンク脱出、悪意あるハンドオフファイル、一時 Git リポジトリ、往復インポート／エクスポート、古さ・ファイル欠落・未コミット変更の検出、実 DSH ツールとスラッシュコマンド、隔離プロファイルのインストール／アンインストールを網羅します。

## ドキュメント

- [詳細な使い方（日本語）](docs/USAGE.ja.md)
- [プラグイン詳細ページ用ドキュメント](docs/DETAIL.ja.md)
- [変更履歴](CHANGELOG.md)
- [简体中文 README](README.md)
- [English README](README.en.md)

## ライセンス

[MIT](LICENSE)
