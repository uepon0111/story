# プロジェクトセカイ ストーリー

プロジェクトセカイ（プロセカ）のイベントストーリーとユニットストーリーをまとめて読むためのページです。本文の全文表示に加え、ボイスと効果音の再生にも対応しています。

**公開サイト:** https://uepon0111.github.io/story/

## 機能

- イベントストーリー／ユニットストーリーの一覧と全文表示
- ホーム／ライブラリ／お気に入り／設定の画面構成（スマホでは下部ナビ）
- サーバー（日本／グローバル）と表示言語（日本語／English）を設定画面でそれぞれ個別に変更可能。ストーリーのタイトルと本文はサーバーの言語で表示され、ボタンや見出しなどの表示は表示言語に従います
- 並び替え（初期値は古い順、いつでも新しい順に切り替え可能）
- ユニットでの絞り込み
  - ユニット判定は `eventStoryUnits.json` のみを参照します。`main` があればそのユニット、`main` がなく `sub` が重複を除いて1つだけならそのユニット、2つ以上・`none` のみ・`sub` なしの場合は「混合」として、1イベントにつき1ユニットだけを表示します
- お気に入り機能（ブラウザの localStorage に保存されます）
- ストーリーのサムネイル（バナー・各話の画像）とキャラクターアイコンの表示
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

カタログと本文はアクセスのたびに取得元から読み込みます。お気に入りだけがブラウザの localStorage に保存されます。画像と音声はCDNから直接読み込みます（取得元は CORS に対応しているため、プロキシは不要です）。

## GitHub Pages での公開方法

`main` ブランチの `docs/` を GitHub Pages の公開元にしています（リポジトリの **Settings → Pages → Build and deployment → Source** で **Deploy from a branch**、ブランチ `main`、フォルダ `/docs` を選択）。GitHub Actions は使いません。公開する手順は次の通りです。

```bash
npm run build    # dist/ に静的ファイルをビルド
cp -r dist/* docs/   # ビルド結果を docs/ にコピー（docs/.nojekyll は残す）
git add src docs README.md
git commit -m "..."
git push origin main
```

`main` への push 後、しばらくすると https://uepon0111.github.io/story/ に反映されます。

## 構成

GitHub Pages で配信する静的サイトです。サーバーはありません。Vite + React で `dist/` に静的ファイルをビルドします。

```
index.html            エントリHTML
vite.config.ts        Vite設定（base: /story/）
public/.nojekyll      GitHub PagesのJekyll処理を無効化
docs/                 ビルド済みの公開サイト（GitHub Pages の公開元）
src/
  main.tsx            エントリポイント
  App.tsx             画面全体（ホーム・ライブラリ・設定・詳細・1話リーダー・全話連続リーダー・音声エンジン）
  api.ts              データ取得（カタログ／本文／音声・画像URL／お気に入り）
  theme.css           テーマ（Tailwind CSS v4）
  globals.d.ts
```

## ローカルでの動作確認

- Node.js 20 以上
- 環境変数は不要です。APIキーや認証情報などの秘密情報は一切使いません

```bash
npm install
npm run dev      # 開発サーバー（http://localhost:5173/story/）
npm run build    # 静的ビルド（dist/ に出力）
npm run preview  # ビルド結果の確認
npm run typecheck
```

## 含めていないもの

- ストーリー本文・音声・画像などの素材ファイル（上記の通り、実行時に取得元からライブ取得します）
- 秘密情報・認証情報・APIキー（そもそも使用していません）
- `node_modules` やビルド成果物などのバイナリ（`.gitignore` で除外しています）
