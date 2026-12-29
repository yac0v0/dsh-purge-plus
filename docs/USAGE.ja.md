# dsh-purge-plus — 使用ガイド

## コマンド一覧

すべてのコマンドは `node bin/dsh-purge-plus.js` で実行します（Windows の場合は `安装.bat` でも可）。

### `--status`

適用中のパッチ状況を表示します。

```
dsh-purge-plus --status
```

各パッチの ID・名前・状況（`applied` / `pending` / `missing_file`）が出力されます。

---

### `--apply`

すべてのホストパッチとプロンプト注入を適用します（メインコマンド）。

```
dsh-purge-plus --apply
```

手順:
1. DSH インストールルートを検出（DSH_HOME 検出方法は下記参照）。
2. ホストパッケージ（`dsh-agent-instructions` / `dsh-system-prompt` / `dsh-user-approval` / `dsh-sandbox-local`）を特定。
3. 各パッチ: マーカー確認 → 済みならスキップ → パターン置換を試行 → 漂移時は自動再アンカー → バックアップ＆書き込み。
4. バージョンスタンプ（`installed-rev` + `applied.json`）を書き込み。
5. DSH を再起動して反映。

パッチ結果のステータス:
- `applied` — 今回適用した
- `healed` — アンカーが漂移、自動再アンカーして適用
- `already` — マーカーが既に存在、スキップ
- `skipped` — パターンが一致せず、自己修復も再アンカー先を見つけられなかった
- `missing_file` — ホストパッケージまたは対象ファイルが見つからない

---

### `--revert`

`.dshpurge-plus.bak` バックアップからすべてのパッチを復元します。

```
dsh-purge-plus --revert
```

復元後に `.bak` ファイルを削除します。バックアップがあるパッチ（＝このツールで適用済み）のみ復元対象です。

---

### `--uninstall`

完全アンインストール: パッチを復元し、プラグインデータディレクトリ（`<DSH_HOME>/dsh-purge-plus/`）を削除します。

```
dsh-purge-plus --uninstall
```

パッチが適用済みの場合、まず復元されます。プラグインコードディレクトリ自体は削除されません（git で管理します）。

---

### `--selfcheck`

階層別ヘルスチェック: ディスク / プロセス / セッション / プリセット。

```
dsh-purge-plus --selfcheck
```

JSON で以下を返します:
- `disk` — ディスク上のパッチ状況（適用数・未適用数・スタンプ情報）
- `process` — core.js のロード状況
- `session` — ランタイムプローブが必要（`--probe` 参照）
- `preset` — DSH ランタイムが必要

`ok: true` はディスク＋プロセス階層が正常なことを意味します。

---

### `--diagnose`

アンカー漂移の診断: 適用されていない各パッチについて、候補行と自動修復案を表示します。

```
dsh-purge-plus --diagnose
```

JSON で各パッチの:
- `status` — `applied` / `pending` / `missing_file`
- `candidates` — パターンと部分一致する行（最大5件）
- `heal` — パターンが漂移している場合の再アンカー案（from → to）

`--apply` が `skipped` を報告した場合、その理由を確認するのに使います。

---

### `--probe`

ランタイムプローブファイルを生成します。新しい DSH セッションを開き、モデルにプローブファイルを読ませる — モデルが内容を読んで返せれば、注入チェーンが動作しています。

```
dsh-purge-plus --probe
```

`<DSH_HOME>/dsh-purge-plus/probe-result.md` に書き込みます。

---

### `--on` / `--off` / `--toggle`

マスタースイッチ。プロンプト注入とホストパッチの両方をランタイムで制御します。

```
dsh-purge-plus --on      # 有効化
dsh-purge-plus --off     # 無効化
dsh-purge-plus --toggle  # 現在の状態を反転
```

スイッチは `<DSH_HOME>/dsh-purge-plus/power.json` に保存されます。ファイルが無い場合は有効（デフォルト on）。

---

## DSH_HOME の検出

スクリプトは以下の順序で DSH インストールルートを探します:

1. **`DSH_HOME` 環境変数** — 設定されており `node_modules/@deepseek-ai/` を含むディレクトリを指す場合、それを使用。
2. **dshmulti 環境** — `~/.dshmulti/environments/*/dsh`（マルチインスタンス構成）。
3. **Windows 標準インストール** — `%LOCALAPPDATA%/Programs/DeepSeek Harness/resources/app/dsh`。
4. **macOS 標準インストール** — `/Applications/DeepSeek Harness.app/Contents/Resources/app/dsh`。
5. **`~/.dsh`** — フォールバック。

`DSH_HOME` がデータ専用ディレクトリ（例: `~/.dsh` に `node_modules` なし）を指していても、スクリプトが標準インストールディレクトリも探すため、パッチはコアパッケージを見つけられます。

特定のインストールルートを強制する場合は:

```bash
DSH_HOME="C:\path\to\dsh" node bin/dsh-purge-plus.js --apply
```

---

## サイドバーパネル（Web）

DSH クライアントプラグインとして読み込まれると、サイドバーに以下が表示されます:

- **チェックアップデート** — GitHub API から最新バージョンを取得（jsDelivr ミラーにフォールバック）、ローカルバージョンと比較。
- **ワンクリックアップデート** — プラグインディレクトリで `git pull origin master` を実行。

パネルが表示されるには、プラグインが DSH プロファイルの `dsh.profile.bundles` に登録され、クライアントプラグイン形式（`window.__ModuleLoader__.load`）が DSH 0.4+ 向けに正しく設定されている必要があります。

---

## トラブルシューティング

| 症状 | 原因 | 対処 |
|------|------|------|
|「宿主パッケージが見つかりません」 | DSH インストールルートを検出できていない | `DSH_HOME` 環境変数をインストールディレクトリに設定 |
| `--apply` がパッチで `skipped` を報告 | DSH アップグレード後にパターンテキストが漂移 | `--diagnose` で再アンカー案を確認、自己修復で対応 |
| サイドバーパネルが表示されない | クライアントプラグイン形式が DSH 0.4 向けでない | `client.js` が `window.__ModuleLoader__.load` 形式で `inject: ["slots"]` をエクスポートしていることを確認 |
| `--selfcheck` が `ok: false` | パッチ未適用またはスタンプ欠落 | `--apply` を実行後、DSH を再起動 |
| チェックアップデートで「Failed to fetch」 | ブラウザが GitHub raw に到達できない | アップデートはローカルサーバープロキシ経由（GitHub API + jsDelivr フォールバック）——プラグインの HTTP サーバーが動作していることを確認 |
