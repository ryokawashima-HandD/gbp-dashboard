# GBP 店舗パフォーマンス ダッシュボード

ブランド品の新品販売・中古買取・リユース販売事業向けに、Googleビジネスプロフィール（GBP）集計データを **1画面表示・A4縦印刷（PDF）対応** で可視化するWebダッシュボードです。

**公開先（GitHub Pages）** と **データの置き場所（`data/` フォルダ）** の両方をGitHub上で一元管理し、GitHub Actionsで自動検証・単体テスト・自動公開を行うモダンな構成になっています。

---

## ディレクトリ構成

```text
gbp-dashboard/
├── index.html                         # メイン画面
├── styles/main.css                    # UIデザイン + A4縦印刷CSS（@media print）
├── src/
│   ├── app.js                         # 状態管理・イベント制御
│   ├── config.js                      # 判定基準・パス設定
│   ├── core.js                        # 数値正規化・CSV/TSVパーサ・判定ロジック（テスト共用）
│   ├── charts.js                      # ベクターSVGグラフ（行動内訳・月次推移）
│   └── github.js                      # GitHub連携（読込・直接コミット）
├── data/                              # ★ GitHubをデータベースとして使うデータ領域
│   ├── manifest.json                  # 対象月一覧・最終更新日（ビルド時に自動同期）
│   ├── monthly.csv                    # 月別推移サマリ
│   ├── notes.json                     # 月別の考察・次月アクション
│   └── stores/
│       └── YYYY-MM.csv                # 月ごとの店舗別集計CSV
├── scripts/
│   ├── validate-data.mjs              # データスキーマ検証 & manifest.json 自動同期
│   └── build-site.mjs                 # 公開成果物（_site/）構築
├── tests/
│   └── core.test.mjs                  # Node.js標準テストランナーによる単体テスト
└── .github/workflows/
    └── validate-and-deploy.yml        # PR検証 + main反映時GitHub Pages自動公開
```

> 外部npmパッケージ依存ゼロのため、`npm install` や複雑なビルド環境なしでもGitHub Actions上で高速に検証・公開できます。

---

## データの更新手順（2パターン）

### 方法A：画面から直接コミット（おすすめ・エンジニア不要）
1. 公開URLを開き、右上の **「データ取込・GitHub」** をクリック。
2. **「CSVファイル取込」** または **「スプレッドシート貼付」** で最新月データを反映。
3. **「GitHub連携」** タブで対象リポジトリと Fine-grained PAT（`Contents: Read and write`）を入力し、**「表示中の月データをGitHubへ保存」** を押す。
   - ※ PATはリポジトリやコードには保存されず、現在のブラウザタブ（`sessionStorage`）のみに保持されます。

### 方法B：GitHub Web画面からCSVをアップロード（PR運用）
1. GitHub上で `data/stores/` フォルダを開き、`2026-12.csv` などをアップロードしてPR作成。
2. GitHub Actions がCSV形式・数値異常・単体テストを自動チェック。
3. `main` ブランチへマージすると `manifest.json` が自動同期され、GitHub Pagesへ自動公開されます。

---

## GitHub公開時のセキュリティ注意（重要）

| リポジトリ種別 | GitHub料金 | 閲覧できる人 | 社内店舗データ向け適性 |
| --- | --- | --- | --- |
| **Public** | 無料 | インターネット全体 | **非推奨**（実データ公開不可） |
| **Private + Private Pages** | Team以上（有料） | 権限を持つメンバーのみ | **推奨** |
| **Privateデータ + 別ホスティング** | 構成次第 | PAT入力者のみ | 小規模運用向け |

実店舗の業績・CVRデータを置く場合は、**必ず `Private` リポジトリ** を推奨します。Publicで試す場合は、架空のサンプルデータのみを配置してください。

---

## ローカル確認方法（Node.js 20+）

```bash
npm run validate   # CSV / JSON データ検証
npm test           # 単体テスト実行
npm run build      # _site/ 構築
npm run preview    # ローカルプレビュー（http://localhost:4173）
```

> `index.html` を `file://` で直接ダブルクリックした場合、ブラウザのセキュリティ制限によりESモジュールおよび `./data/` の読込がブロックされます。必ずGitHub Pagesまたはローカルサーバー経由で開いてください。

---

## A4縦印刷（PDF出力）のポイント
1. 印刷ダイアログで **A4・縦・倍率100%（既定）** を選択。
2. **「背景のグラフィック」をオン**（色付き判定バッジ・KPI帯・グラフ棒を出力）。
3. `要テコ入れ優先` モードなら **1枚**、`全店表示` モードならヘッダを自動リピートして **2枚** に収まります。
4. 考察・次月アクション欄は印刷時に全文展開され、スクロールバーや見切れが出ません。
