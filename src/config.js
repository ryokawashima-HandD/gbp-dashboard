/**
 * アプリ設定・定数
 */
export const STORAGE_KEYS = {
  data: 'gbp_dashboard_data_v2',
  notes: 'gbp_dashboard_notes_v2',
  github: 'gbp_dashboard_github_config_v1',
  githubTokenSession: 'gbp_dashboard_github_pat_session_v1',
};

export const DATA_PATHS = {
  manifest: './data/manifest.json',
  monthly: './data/monthly.csv',
  notes: './data/notes.json',
  storeCsv: (ym) => `./data/stores/${ym}.csv`,
};

export const THRESHOLDS = {
  alertMinViews: 1000,
  alertMaxCvr: 5.0,
  excellentMinCvr: 8.0,
  standardMinCvr: 5.0,
};

export const STATUS = {
  ALERT: '要テコ入れ',
  EXCELLENT: '優秀店舗',
  STANDARD: '標準',
  IMPROVE: '要改善',
};

export const DEFAULT_NOTES = {
  '2026-11': {
    insight:
      '・全社閲覧数は53,750回（前月比+2.9%）と伸長し、年末の買取需要・ギフト需要に向けた検索流入が増加。\n' +
      '・一方で、越谷店(3.43%)・水戸店(3.69%)・岡山店(3.93%)の3店舗は高閲覧ながらCVR 4%未満が継続しており、町田店(4.35%)・熊本店(4.54%)も今月5.0%未満へ低下（要テコ入れ5店／前月比+2店）。\n' +
      '・銀座本店(8.86%)・京都四条店(8.52%)など優秀5店舗はCVR 8%超を維持しており、写真更新頻度とクチコミ返信率が差分の主因と推測。',
    action:
      '1. 【越谷・水戸・岡山】トップ写真・店内写真・最新買取強化ブランド投稿を週2回実施（12/15まで）。\n' +
      '2. 【町田・熊本】WEB予約／査定導線リンクの文言見直しと、駐車場・アクセス説明を詳細欄へ追記。\n' +
      '3. 【全要テコ入れ店】未返信クチコミを48時間以内に解消し、優秀店舗（銀座・京都四条）のGBP投稿テンプレを横展開。',
  },
};
