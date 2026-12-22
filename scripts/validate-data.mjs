/**
 * GitHubデータ領域（data/）スキーマ検証・manifest.json 自動同期スクリプト
 * 外部npmパッケージ不要（Node.js 20+ 標準ライブラリのみ）
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeYearMonth,
  parseMonthlyTable,
  parseStoreTable,
  summarizeMonthFromStores,
} from '../src/core.js';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const STORES_DIR = path.join(DATA_DIR, 'stores');
const MONTHLY_PATH = path.join(DATA_DIR, 'monthly.csv');
const NOTES_PATH = path.join(DATA_DIR, 'notes.json');
const MANIFEST_PATH = path.join(DATA_DIR, 'manifest.json');
const WRITE_MANIFEST = process.argv.includes('--write-manifest');

const errors = [];
const warnings = [];

if (!fs.existsSync(STORES_DIR)) {
  errors.push('data/stores/ フォルダが見つかりません。');
}

const storeFiles = fs.existsSync(STORES_DIR)
  ? fs.readdirSync(STORES_DIR).filter((f) => f.toLowerCase().endsWith('.csv')).sort()
  : [];

const months = [];
const summariesFromStores = new Map();

for (const file of storeFiles) {
  const stem = path.basename(file, '.csv');
  const ym = normalizeYearMonth(stem);
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    errors.push(`data/stores/${file}: ファイル名は YYYY-MM.csv 形式にしてください。`);
    continue;
  }
  const fullPath = path.join(STORES_DIR, file);
  const text = fs.readFileSync(fullPath, 'utf8');
  const res = parseStoreTable(text, ym);
  if (!res.ok) {
    errors.push(`data/stores/${file}: ${res.message}`);
    continue;
  }
  const list = res.grouped[ym] || [];
  if (!list.length) {
    errors.push(`data/stores/${file}: 有効な店舗データが0件です。`);
    continue;
  }
  for (const w of res.warnings) {
    warnings.push(`data/stores/${file}: ${w}`);
  }
  for (const row of list) {
    if (!Number.isFinite(row.views) || !Number.isFinite(row.total) || !Number.isFinite(row.cvr)) {
      errors.push(`data/stores/${file}: 数値異常を検出しました (${row.name})。`);
    }
  }
  months.push(ym);
  summariesFromStores.set(ym, summarizeMonthFromStores(ym, list));
}

months.sort();

if (fs.existsSync(MONTHLY_PATH)) {
  const monthlyText = fs.readFileSync(MONTHLY_PATH, 'utf8');
  const resM = parseMonthlyTable(monthlyText);
  if (!resM.ok) {
    errors.push(`data/monthly.csv: ${resM.message}`);
  } else {
    for (const m of resM.monthly) {
      const calc = summariesFromStores.get(m.ym);
      if (calc) {
        if (calc.views !== m.views || calc.total !== m.total) {
          warnings.push(
            `data/monthly.csv (${m.ym}): 店舗明細合計(閲覧${calc.views}/アクション${calc.total})と差異あり(月次CSV 閲覧${m.views}/アクション${m.total})`
          );
        }
      }
    }
  }
} else {
  warnings.push('data/monthly.csv が見つかりません（店舗明細から自動集計されます）。');
}

if (fs.existsSync(NOTES_PATH)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(NOTES_PATH, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push('data/notes.json: ルートは年月をキーとしたJSONオブジェクトにしてください。');
    }
  } catch (err) {
    errors.push(`data/notes.json: JSON構文エラー (${err.message})`);
  }
}

if (errors.length > 0) {
  console.error('❌ データ検証エラー:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

if (WRITE_MANIFEST) {
  const manifest = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString().slice(0, 10),
    latestMonth: months[months.length - 1] || '',
    months,
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`✅ manifest.json を更新しました（対象: ${months.length}ヶ月）`);
} else if (fs.existsSync(MANIFEST_PATH)) {
  try {
    const mf = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const mfMonths = Array.isArray(mf.months) ? mf.months.slice().sort() : [];
    if (mfMonths.join(',') !== months.join(',')) {
      warnings.push('data/manifest.json の月一覧と data/stores/ に差異があります（ビルド時に自動更新されます）。');
    }
  } catch (err) {
    errors.push(`data/manifest.json: JSON構文エラー (${err.message})`);
    process.exit(1);
  }
}

for (const w of warnings) console.warn('⚠️ 警告:', w);
console.log(`✅ データ検証完了: 店舗CSV ${months.length}ヶ月分（${months.join(', ')}）`);
