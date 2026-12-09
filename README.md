# プロジェクトセカイ ストーリー

プロジェクトセカイ（プロセカ）のイベントストーリーとユニットストーリーをまとめて読むためのページです。本文の全文表示に加え、ボイスと効果音の再生にも対応しています。

## 機能

- イベントストーリー／ユニットストーリーの一覧と全文表示
- JP / EN の切り替え（設定で変更）
- 並び替え（初期値は古い順、いつでも新しい順に切り替え可能）
- ユニットでの絞り込み
  - ユニット判定は `eventStoryUnits.json` のみを参照します。`main` があればそのユニット、`main` がなく `sub` が重複を除いて1つだけならそのユニット、2つ以上・`none` のみ・`sub` なしの場合は「混合」として、1イベントにつき1ユニットだけを表示します
- お気に入り機能（お気に入りだけがサーバー側に保存されます）
- ストーリーのサムネイル（バナー・各話の画像）とキャラクターアイコンの表示（サーバー側プロキシ経由で配信）
- 音声再生
  - 行ごとの再生ボタン
  - 自動再生：押下後にその話のボイスと効果音をすべて先読み（進捗表示：読み込み済み／全体のファイル数、パーセント、プログレスバー、現在読み込んでいるファイル、キャンセル対応）してから再生開始
  - 連続再生：各話の音声を1本のトラックに結合して再生するため、画面を消したり他のアプリに切り替えてもバックグラウンドで再生が続きます。各セリフの位置は元の音声の長さから参照し、現在の行のハイライト、前へ／次へ、一時停止／再開がそのまま使えます。ロック画面などのOS側メディア操作にも対応
  - 全話連続：ストーリー詳細の「全話連続で見る」から、第1話から最終話までテキストも音声も連続して再生できます（次の話の音声は再生中に先読み）
  - BGMは再生対象に含みません

## データの取得元（ライブ取得）

ストーリーの本文・音声・画像などの素材はこのリポジトリには含まれていません。すべて実行時に以下の公開ソースからライブ取得します。

- カタログ情報（イベント一覧、話数・タイトル、`assetbundleName`、`scenarioId` など）
  - JP: `https://sekai-world.github.io/sekai-master-db-diff/`
  - EN: `https://sekai-world.github.io/sekai-master-db-en-diff/`
- 本文・音声・画像のアセット
  - JP: `https://storage.sekai.best/sekai-jp-assets/`
  - EN: `https://storage.sekai.best/sekai-en-assets/`
  - イベントストーリー本文: `event_story/{assetbundleName}/scenario/{scenarioId}.asset`
  - ユニットストーリー本文: `scenario/unitstory/{chapterBundle}/{scenarioId}.asset`

カタログと本文はアクセスのたびに取得元から読み込みます。サーバー側に保存されるのはお気に入りだけです。画像と音声は、サンドボックス化されたWebビューからCDNを直接読み込めない環境向けに、サーバー側で取得してキャッシュし同一オリジンで配信します（`getImage` / `getAudio` アクション）。

## 構成

Muse の TypeScript スペース（Web アーティファクト）として実装されています。クライアントは React、サーバー側は型付きアクション（RPC）で、データ保存には SQLite（Drizzle ORM）を使います。

```
client/
  index.html          エントリHTML
  build.mjs           クライアントのビルド（@hatch/space-sdk/build を使用）
  tsconfig.json
  src/
    main.tsx          エントリポイント
    App.tsx           画面全体（一覧・詳細・1話リーダー・全話連続リーダー・音声エンジン）
    api.ts            型付きアクションクライアント
    theme.css         テーマ（Tailwind CSS v4）
    globals.d.ts
server/
  tsconfig.json
  src/
    actions.ts        サーバーアクション群（下記）
    schema.ts         DBスキーマ（お気に入りのみ）
drizzle/              DBマイグレーションSQL
space.json            スペースのメタデータ（名前・入口・ランタイム）
tsconfig.base.json    共通TypeScript設定
bunfig.toml           Bun設定
package.json
```

### サーバーアクション（`server/src/actions.ts`）

| アクション | 役割 |
| --- | --- |
| `getCatalog` | 指定リージョンのカタログ（イベント／ユニットストーリー）を取得元からライブ取得して返す |
| `getScenario` | 1話分の本文（セリフ・話者・キャラクターID・ボイス候補URL）と、Snippetsから組み立てた再生タイムライン（ボイス＋効果音、BGM除く）を返す |
| `getAudio` | ボイス／効果音のMP3をサーバー側で取得してキャッシュし、同一オリジンの再生URLを返す |
| `getImage` | バナー・各話画像・キャラクターアイコンをサーバー側で取得してキャッシュし、同一オリジンのURLを返す |
| `listFavorites` | お気に入りのストーリーキー一覧を返す |
| `toggleFavorite` | お気に入りの追加／削除 |

## 動作環境

- Node.js 20 以上
- Bun 1.3 以上（ビルドとサーバー実行に使用します。`package.json` の `packageManager` は `bun@1.3.10` です）
- 環境変数は不要です。APIキーや認証情報などの秘密情報は一切使いません

> 補足: `@hatch/space-sdk` は Muse のスペースランタイムが提供するSDKで、npmレジストリには公開されていません。`package.json` ではランタイム同梱のtgzを `file:` で参照しています。Muse のスペース環境で開く場合はそのまま動作します。

## インストールと起動

```bash
npm install
```

ビルド（サーバーアクション）:

```bash
npm run build:server
```

型チェック:

```bash
npm run typecheck
```

クライアント（`client/dist/`）の生成と配信は Muse のスペースランタイムのビルドパイプラインが行います（`space.json` の `entry` = `client/dist/index.html`）。`@hatch/space-sdk` のガードにより、ランタイム外で `build:client` を直接実行することはできません。型チェックとサーバー側のビルドは単体でも実行できます。

## 含めていないもの

- ストーリー本文・音声・画像などの素材ファイル（上記の通り、実行時に取得元からライブ取得します）
- 秘密情報・認証情報・APIキー（そもそも使用していません）
- `node_modules` やビルド成果物などのバイナリ（`.gitignore` で除外しています）
