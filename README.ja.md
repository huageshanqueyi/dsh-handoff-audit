<p align="center">
  <img src="icon.svg" width="80" alt="dsh-handoff-audit">
</p>

<h1 align="center">dsh-handoff-audit</h1>

<p align="center">DSH・Codex・Antigravity 対応のローカル双方向引き継ぎ監査ツール</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml"><img alt="Plugin CI" src="https://github.com/huageshanqueyi/dsh-handoff-audit/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CHANGELOG.md"><img alt="Version 0.2.1 (unreleased)" src="https://img.shields.io/badge/version-0.2.1--unreleased-blue"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

複数の AI エージェントで開発を進めると、進捗、テスト結果、失敗した方法、ユーザーの制約を何度も説明する必要が生じます。**dsh-handoff-audit** はこれらの情報を標準的な引き継ぎファイルにまとめ、Git スナップショットと SHA-256 フィンガープリントで作業環境の変化を確認します。

共通の TypeScript コアを DSH のネイティブツール、独立 CLI、Codex と Antigravity 向けのローカル MCP・共通 Agent Skill で利用します。全プラットフォームで同一ファイルペアの出力・読み込み・照合が可能です。会話やアカウントは移行しません。

[クイックスタート](#クイックスタート) · [機能](#機能) · [安全性と制限](#安全性と制限) · [ドキュメント](#ドキュメントとサポート)

[DSH インストール](docs/INSTALL-DSH.md) · [Codex インストール](docs/INSTALL-CODEX.md) · [Antigravity インストール](docs/INSTALL-ANTIGRAVITY.md) · [双方向引き継ぎ例](docs/CROSS-AGENT.md)

CLI: `handoff-audit export --workspace <絶対パス>`（標準入力の UTF-8 JSON）、`handoff-audit import --workspace <絶対パス> --file handoff/handoff.json`、`handoff-audit verify --workspace <絶対パス> --file handoff/handoff.json`。MCP: `handoff-audit mcp --workspace <絶対パス>`。ツールの引数で作業領域を変更できません。

**v0.2.1 セキュリティ更新（未公開）**：ハードリンクを拒否し、JSON エラーに原文を表示せず、POSIX で出力・一時・バックアップを 0600 に制限します。Windows はディレクトリの ACL を継承するため非公開の作業領域を使用してください。Schema 1.3 は実行ビットを検証し、1.0–1.2 も読み込めますが変更ファイルがある旧記録は unverifiable。双方が Git の実行ビットを無視する場合は対象外、設定が異なるか不明な場合は unverifiable です。

## クイックスタート

### 1. 動作環境

| 項目 | 要件 |
| --- | --- |
| Node.js | `^22.19.0 \|\| >=24.0.0` |
| DeepSeek Harness | 宣言上の互換範囲：`^0.3.0-rc.2`。実機確認済み：`0.3.0-rc.2`、`0.3.0-rc.4` |
| Git | 作業環境の検証に必要。Git 管理外でも引き継ぎファイルの出力は可能 |

### 2. インストール

v0.2.0 は [npm](https://www.npmjs.com/package/dsh-handoff-audit/v/0.2.0) と [GitHub Releases](https://github.com/huageshanqueyi/dsh-handoff-audit/releases/tag/v0.2.0) で公開済みです。DSH に追加する際は、公開直後に旧版が選択される場合があるため、バージョンを明示してください。

```sh
dsh plugin --profile web add dsh-handoff-audit@0.2.0
```

独立 CLI は `npm install -g dsh-handoff-audit@0.2.0` でインストールできます。Release の tgz をダウンロードするか、以下のように セキュリティ更新ブランチからローカルパッケージを生成することも可能です。

```sh
git clone --branch fix/security-hardening-021 https://github.com/huageshanqueyi/dsh-handoff-audit.git
cd dsh-handoff-audit
npm ci
npm pack
dsh plugin --profile web add ./dsh-handoff-audit-0.2.1.tgz
```

`web` は実際に利用する DSH プロファイル名に置き換えてください。デスクトップ版では「プラグイン」画面から生成したローカルパッケージを追加できます。インストール後、新しい DSH セッションで 3 つのツールを利用できます。

### 3. エクスポート・インポート・検証

Agent A にタスクの状況をまとめさせ、`handoff_export` を呼び出します。以下は、ホストが `commands` サービスを提供している場合のスラッシュコマンドの最小例です。

```text
/handoff-export {"projectGoal":"残りの機能を実装してテストする","outputDir":"handoff"}
```

次の 2 つのファイルが生成されます。

| ファイル | 用途 |
| --- | --- |
| `handoff/HANDOFF.md` | 人間や他のエージェントが直接読める引き継ぎ概要 |
| `handoff/handoff.json` | DSH プラグインで取り込み・検証する構造化データ |

同じ作業環境を引き継ぐ DSH セッションで、次を実行します。

```text
/handoff-import "handoff/handoff.json"
/handoff-verify "handoff/handoff.json"
```

スラッシュコマンドが利用できない場合は、DSH エージェントに対応するツールの呼び出しを依頼してください。編集・コミット・公開の前に検証結果を確認し、文書に書かれたコマンドをそのまま実行しないでください。

## 機能

| ツール | スラッシュコマンド | 役割 |
| --- | --- | --- |
| `handoff_export` | `/handoff-export` | Git 状態・フィンガープリントと、呼び出し元が提供した作業・テスト・制約・計画を出力 |
| `handoff_import` | `/handoff-import` | 形式・バージョン・サイズを検証し、信頼できないデータと明示した構造化コンテキストを生成 |
| `handoff_verify` | `/handoff-verify` | コミット・ブランチ・変更ファイル・フィンガープリントを読み取り専用で比較し、状態のずれを検出 |

引き継ぎデータには、プロジェクト目標、完了作業と根拠、実行済みテスト、未完了タスク、失敗案、ブロッカー、ユーザー制約、次の作業と完了条件を含められます。全パラメーターは[使用ガイド](docs/USAGE.ja.md)を参照してください。

### 検証結果

| 結果 | 意味 |
| --- | --- |
| `current` | 検証範囲内でコミット・ブランチ・変更一覧・比較可能な指紋が一致。未コミット変更の警告は残る場合があります |
| `stale` | 明確な不一致、またはファイルの欠落が見つかった |
| `unverifiable` | 比較可能な Git 情報や安全な指紋が不足し、完全な検証ができない |

作業・テストの根拠には、`verified`（呼び出し元が根拠を添付）、`stated`（呼び出し元の申告）、`unverified`（未確認）という別の状態があります。プラグイン自身がテストを実行したり、作業の申告を独立して検証したりするわけではありません。Schema 1.1–1.3 では `evidenceOrigin: "caller_reported"` で根拠の出所を明示します。

## 安全性と制限

- **ローカル動作**：引き継ぎファイルのアップロードやネットワーク通信を行わず、元の会話・完全なソースコード・Git Diff を出力しません。
- **信頼できない入力**：文書はデータとして解析し、記載されたコマンドは実行しません。検証時にファイルの変更・復元は行いません。
- **パスと上書きの保護**：作業環境内にアクセスを制限し、パストラバーサルや安全でないシンボリックリンクを拒否します。既存ファイルは既定で上書きしません。
- **認証情報の保護**：既知の機密パスの内容を読み取らず、一般的なトークン、パスワード、Cookie、鍵、データベースやキャッシュの DSN を含む URI の認証情報を可能な範囲でマスクします。共有前に目視確認が必要です。 URI の authority の認証情報全体（有効なアポストロフィ、その他の記号、パーセント符号化、複数の @ を含む）をマスクし、ホストは維持します。機密 URL クエリのキーは標準のフォームクエリ規則で一度だけ復号し（パーセント符号化・大文字小文字に対応）、値のみをマスクして元のキー符号化・他のパラメータ・順序を維持します。入れ子の符号化された値は再帰的に復号しません。通常のテキストと URL は共通の機密キー規則を使用します（`client_secret`、`client-secret` など、アンダースコア・ハイフン・区切りなしの表記）。URL 固有の署名・セッションのキーも対象で、クエリのキーは末尾ではなく完全一致で判定します。新しいルールが検出した認証情報を含む旧ペア（Schema 1.3 も含む）は元のハッシュと元の Markdown の厳密な一致を要求し、秘匿化済みの検証不能なコンテキストとして扱います。DSH、CLI、MCP の共通の安全なエラー境界で未知のフィールド名や JSON 解析時の入力断片を非表示にします。
- **検証範囲**：Git が報告する変更ファイルのみを対象とし、通常ファイルの指紋計算は 1 ファイル 16 MiB、合計 128 MiB までです。上限超過・安全に読み取れないファイルは完全に検証できず、改行コードの違いでも指紋が変化します。
- **Git の隔離**：状態とインデックスの確認には最小限の一時設定を使い、外部フィルター、fsmonitor、フック、ネットワークプロトコルを実行しません。有効なグローバル無視ルール（`core.excludesFile` または XDG の既定 ignore）を最大 8 MiB のデータとして隔離環境へ複製し、実行可能な設定は復元しません。読み取れない・特殊・相対パス・上限超過の無視ルール、独自フィルター、グローバル／リポジトリの include、再現できないインデックスやサブモジュール状態は `unverified` / `unverifiable` とします。Git for Windows／MinGit の既定のシステム LFS 設定は対象範囲でフィルターが有効でない場合のみ許容し、無条件のシステム include は設定の読み取り専用調査に限定します。有効な無視ルールは保持し、システム／グローバル属性はデータとして評価します。フィルターコマンドは読み込まず、条件付き include・明示的な外部属性ファイル・不明なルールは拒否します。
- **作業範囲**：現在の作業ディレクトリ内の変更とインデックス指紋のみを収集します。旧記録の範囲外パスは名前を表示せずに除外します。HEAD とブランチはリポジトリ全体の情報で、Schema 1.2 は `git.workspacePath`（ルートは `.`）を記録・比較し、異なる兄弟ディレクトリを一致と判定しません。旧形式や伏字で範囲が不明な場合は `unverifiable`。端末の絶対パスは記録しません。
- **インデックスの非表示フラグ**：作業範囲内の `assume-unchanged` と `skip-worktree` を検出し、元のインデックスを変更せずに `unverified` / `unverifiable` とします。
- **ペアの整合性**：新しい Markdown は JSON と対応する SHA-256 マーカーを含み、読み込み・検証時に両方の内容を照合します。独自の JSON ファイル名も同じディレクトリの HANDOFF.md と照合し、不一致を拒否します。欠落またはマーカーのないペアは警告付きで読み込めますが、完全一致とは判定しません。電子署名ではありません。
- **書き込み中断**：排他的な `.dsh-handoff-write.lock` の下で両ファイルを準備し、通常の上書き失敗時は復元を試みます。中断や復元失敗時にはマーカーを残し、読み込みを拒否します。実行中の出力処理がないことを確認し、同じディレクトリの隠し `.bak` バックアップを確認して不完全なファイルを復元または移動し、マーカーを削除して再出力してください。二つのファイルは一つの原子的な操作では置換できません。
- **形式の互換性**：Schema 1.3 を出力し、1.0/1.1/1.2 の読み込みにも対応します。旧形式は作業範囲を特定できず、1.0 の変更ファイルには内容の指紋もありません。旧プラグインは新形式を読み込めません。各引き継ぎファイルは最大 1 MiB です。

`current` はプロジェクトの正しさ、テストの成功、作成元の認証を保証するものではありません。クラウド同期、他のエージェントのネイティブセッション復元、自動バックグラウンド出力には対応していません。

## 開発とテスト

```sh
npm ci
npm test
npm pack
npm run check:pack -- ./dsh-handoff-audit-0.2.1.tgz
```

CI では Linux / Windows / macOS（ARM64・Intel）、Node.js 22.19 / 24、および DSH rc.2 / rc.4 の実ホストテストを実施します。rc.4 では隔離プロファイルでのインストール・引き継ぎ・アンインストールも検証します。実際の Codex CLI 0.180.0 で Linux と両 macOS アーキテクチャの App Server セッション内の直接 MCP 呼び出しに成功しました。Antigravity 1.6.2 はインストールと MCP 設定登録まで確認済みです。その後、ユーザー提供の Windows Antigravity 2.42.0 のログイン済み実セッションの記録（v0.2.1、コミット 76dbdae）では、3 つのネイティブツールを検出し、21 回呼び出しました。エクスポート・インポート・改ざんとパスの拒否・秘匿化は成功しましたが、MinGit システム LFS 設定によって Git 確認は失敗しました。修正コミット `386da3c5dfebad611210a9f8b61bbf37b03a980b` のユーザー提供の Windows Antigravity 2.42.0 ログイン済み実セッション記録では、23 回のネイティブ MCP 呼び出しで current → stale → current、改ざんとパスの拒否、7 種の架空 DSN の秘匿化に成功しました。MinGit のシステム設定は維持しています。実際の LFS とカナリアの確認は独立した CLI/SDK テストです。ユーザー提供のコミット `b9d49e63832ddcea96829cdb8ff523e38cf14e6a` の記録では、43 回のネイティブ MCP 呼び出しで基本往復、URI 認証情報、エラー境界、旧ペアの確認に成功しました。ユーザー提供の `6fdd8ddb23a021e074be4c8c27e0382e9c4ac877` の記録では、17 回のネイティブ MCP 呼び出しで符号化クエリ、旧ペア、基本往復の確認に成功し、共通キーの別表記の漏れも確認しました。今回のキー規則統一は新コミットで重点的な実ホスト再検証が必要です。Codex のモデル主導の呼び出しと 3 プラットフォーム間の完全な実セッション引き継ぎは未完了です。SDK プロトコルテストとは区別しています。[テスト範囲](docs/CROSS-AGENT.md)と[使用ガイド](docs/USAGE.ja.md)を参照してください。

独立した Antigravity Remote Agent の Linux 環境で公開済み v0.2.0 の CLI、stdio MCP プロトコル、アダプター間の引き継ぎを検証し、標準 37 項目が成功しました。コンテナ内のローカル stdio MCP を動的に読み込めず、実ホストの 11 項目は未実施です。発見された問題は未公開の v0.2.1 の修正・回帰テストに反映しており、モデル主導の MCP 呼び出しが成功したことを意味しません。

## ドキュメントとサポート

| ドキュメント | 内容 |
| --- | --- |
| [使用ガイド](docs/USAGE.ja.md) | インストール、ツールパラメーター、Schema、エラー |
| [プラグインの詳細](docs/DETAIL.ja.md) | 設計目的、機能と制限 |
| [Markdown サンプル](examples/HANDOFF.md) · [JSON サンプル](examples/handoff.json) | 引き継ぎファイルの例 |
| [変更履歴](CHANGELOG.md) | バージョン履歴 |
| [Issues](https://github.com/huageshanqueyi/dsh-handoff-audit/issues) | 不具合報告・機能要望 |

## ライセンス

[MIT License](LICENSE) の下で公開し、[huageshanqueyi](https://github.com/huageshanqueyi) がメンテナンスしています。
