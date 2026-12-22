/**
 * 純粋関数コアモジュール（ブラウザ・Node.jsテスト・CI検証スクリプト共用）
 * カンマ区切り数値、全角文字、空欄、店舗コード欠損、0除算を安全に処理します。
 */
import { STATUS, THRESHOLDS } from './config.js';

export function toHalfWidth(str) {
  return String(str == null ? '' : str)
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/[−ー―]/g, '-')
    .replace(/％/g, '%');
}

export function parseNullableNumber(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  let s = toHalfWidth(val).trim();
  if (!s || /^(-|--|—|n\/?a|null|#div\/0!|#n\/a|#value!)$/i.test(s)) return null;
  s = s.replace(/[,\s¥円件回店%]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function safeNum(val, fallback = 0) {
  const n = parseNullableNumber(val);
  return n === null ? fallback : n;
}

export function safeDiv(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 0;
  return num / den;
}

export function classifyStore(views, cvr) {
  const v = Number.isFinite(views) ? views : 0;
  const c = Number.isFinite(cvr) ? cvr : 0;
  if (v >= THRESHOLDS.alertMinViews && c < THRESHOLDS.alertMaxCvr) return STATUS.ALERT;
  if (c >= THRESHOLDS.excellentMinCvr) return STATUS.EXCELLENT;
  if (c >= THRESHOLDS.standardMinCvr) return STATUS.STANDARD;
  return STATUS.IMPROVE;
}

export function statusRank(status) {
  switch (status) {
    case STATUS.ALERT:     return 0;
    case STATUS.IMPROVE:   return 1;
    case STATUS.STANDARD:  return 2;
    case STATUS.EXCELLENT: return 3;
    default:               return 4;
  }
}

export function statusDisplayLabel(status) {
  switch (status) {
    case STATUS.ALERT:     return '⚠️ 要テコ入れ';
    case STATUS.EXCELLENT: return '★ 優秀店舗';
    case STATUS.STANDARD:  return '標準';
    case STATUS.IMPROVE:   return '要改善';
    default:               return status || '—';
  }
}

export function statusCssClass(status) {
  switch (status) {
    case STATUS.ALERT:     return 'warn';
    case STATUS.EXCELLENT: return 'good';
    case STATUS.STANDARD:  return 'std';
    case STATUS.IMPROVE:   return 'improve';
    default:               return 'std';
  }
}

export function normalizeYearMonth(raw) {
  const s = toHalfWidth(raw || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*月?/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`;
  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}`;
  return s;
}

export function formatYearMonthJp(ym) {
  const norm = normalizeYearMonth(ym);
  const m = norm.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${m[1]}年${Number(m[2])}月`;
  return ym || '—';
}

export function formatYearMonthShort(ym) {
  const norm = normalizeYearMonth(ym);
  const m = norm.match(/^(\d{4})-(\d{2})$/);
  if (m) return `${m[1].slice(2)}/${Number(m[2])}`;
  return ym || '—';
}

export function fmtInt(n) {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('ja-JP');
}

export function fmtPct(n, digits = 2) {
  if (!Number.isFinite(n)) return '0.' + '0'.repeat(digits);
  return n.toFixed(digits);
}

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeStoreRow(raw) {
  const code = String(raw.code == null ? '' : raw.code).trim();
  const name = String(raw.name == null ? '' : raw.name).trim() || '(店舗名未設定)';
  const views = Math.max(0, Math.round(safeNum(raw.views, 0)));
  const phone = Math.max(0, Math.round(safeNum(raw.phone, 0)));
  const route = Math.max(0, Math.round(safeNum(raw.route, 0)));
  const web = Math.max(0, Math.round(safeNum(raw.web, 0)));

  const sumParts = phone + route + web;
  const rawTotal = parseNullableNumber(raw.total);
  const total = rawTotal !== null && rawTotal >= 0 ? Math.round(rawTotal) : sumParts;

  const computedCvr = safeDiv(total, views) * 100;
  let cvr = computedCvr;
  const rawCvrStr = raw.cvr == null ? '' : toHalfWidth(raw.cvr).trim();
  const rawCvrNum = parseNullableNumber(raw.cvr);

  if (views === 0) {
    cvr = 0;
  } else if (rawCvrNum !== null && rawCvrStr !== '') {
    const hasPctSign = rawCvrStr.includes('%');
    if (
      !hasPctSign &&
      rawCvrNum > 0 &&
      rawCvrNum <= 0.5 &&
      computedCvr > 0 &&
      Math.abs(rawCvrNum * 100 - computedCvr) < Math.abs(rawCvrNum - computedCvr)
    ) {
      cvr = rawCvrNum * 100;
    } else {
      cvr = rawCvrNum;
    }
    if (!Number.isFinite(cvr) || cvr < 0) cvr = computedCvr;
  }
  cvr = Math.round(cvr * 100) / 100;

  return {
    code,
    name,
    views,
    phone,
    route,
    web,
    total,
    cvr,
    status: classifyStore(views, cvr),
  };
}

export function summarizeMonthFromStores(ym, stores) {
  let views = 0, total = 0, route = 0, web = 0, phone = 0;
  for (const s of stores) {
    views += s.views;
    total += s.total;
    route += s.route;
    web += s.web;
    phone += s.phone;
  }
  const cvr = Math.round(safeDiv(total, views) * 10000) / 100;
  return { ym, views, total, route, web, phone, cvr };
}

export function computeStoreStats(stores) {
  const totalCount = stores.length;
  let alertCount = 0, goodCount = 0, stdCount = 0, improveCount = 0;
  for (const s of stores) {
    if (s.status === STATUS.ALERT) alertCount++;
    else if (s.status === STATUS.EXCELLENT) goodCount++;
    else if (s.status === STATUS.STANDARD) stdCount++;
    else improveCount++;
  }
  const issueCount = alertCount + improveCount;
  const issueRate = totalCount > 0 ? (issueCount / totalCount) * 100 : 0;
  return { totalCount, alertCount, goodCount, stdCount, improveCount, issueCount, issueRate };
}

export function detectDelimiter(text) {
  const firstLines = String(text || '')
    .split(/\r?\n/)
    .slice(0, 5)
    .filter((l) => l.trim().length > 0);
  if (!firstLines.length) return ',';
  const sample = firstLines.join('\n');
  const tabs = (sample.match(/\t/g) || []).length;
  const commas = (sample.match(/,/g) || []).length;
  return tabs > commas ? '\t' : ',';
}

export function parseDelimited(text, delimiter) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const delim = delimiter || detectDelimiter(clean);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

export function normHeader(h) {
  return toHalfWidth(h || '')
    .replace(/[\s　_()（）【】[\]「」]/g, '')
    .toLowerCase();
}

export function detectDataType(headers) {
  const norm = headers.map(normHeader);
  const hasStoreIdentity = norm.some(
    (h) => h.includes('店舗コード') || h.includes('店舗名') || h.includes('店番') || h.includes('店名')
  );
  const hasMonthOnly =
    norm.some((h) => h === '年月' || h === '対象月' || h === '月') && !hasStoreIdentity;
  if (hasStoreIdentity) return 'stores';
  if (
    hasMonthOnly ||
    norm.some(
      (h) => h.includes('全社平均cvr') || h.includes('電話問い合わせ') || h.includes('web遷移')
    )
  ) {
    return 'monthly';
  }
  return 'unknown';
}

export function findCol(normHeaders, candidates) {
  for (const cand of candidates) {
    const idx = normHeaders.findIndex((h) => h === cand);
    if (idx !== -1) return idx;
  }
  for (const cand of candidates) {
    const idx = normHeaders.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseStoreTable(text, fallbackYm = '2026-11') {
  const rows = parseDelimited(text);
  if (rows.length < 2) {
    return { ok: false, message: 'ヘッダ行とデータ行が見つかりませんでした。' };
  }
  const normHeaders = rows[0].map(normHeader);
  const iYm = findCol(normHeaders, ['年月', '対象月', '月']);
  const iCode = findCol(normHeaders, ['店舗コード', '店番', 'コード', 'code']);
  const iName = findCol(normHeaders, ['店舗名', '店名', '店舗', 'name']);
  const iViews = findCol(normHeaders, ['閲覧数', '表示回数', 'インプレッション', 'views']);
  const iPhone = findCol(normHeaders, ['電話問い合わせ', '電話', '通話', 'phone']);
  const iRoute = findCol(normHeaders, ['ルート検索', 'ルート', '経路', 'route']);
  const iWeb = findCol(normHeaders, ['web遷移', 'web', 'ウェブサイト', 'サイト遷移']);
  const iTotal = findCol(normHeaders, ['総アクション数', 'アクション数', 'アクション合計', '合計', 'total']);
  const iCvr = findCol(normHeaders, ['cvr', '転換率', '反応率']);

  if (iName === -1 || iViews === -1) {
    return { ok: false, message: '必須列（店舗名・閲覧数）が見つかりませんでした。' };
  }

  const grouped = {};
  let missingCodeCount = 0;
  let zeroViewsCount = 0;
  const defaultYm = normalizeYearMonth(fallbackYm) || '2026-11';

  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const rawName = iName !== -1 ? (line[iName] || '').trim() : '';
    const rawCode = iCode !== -1 ? (line[iCode] || '').trim() : '';
    const rawViews = iViews !== -1 ? line[iViews] : '';
    if (!rawName && !rawCode && parseNullableNumber(rawViews) === null) continue;

    const ym =
      iYm !== -1 && normalizeYearMonth(line[iYm]) ? normalizeYearMonth(line[iYm]) : defaultYm;
    const normalized = normalizeStoreRow({
      code: rawCode,
      name: rawName,
      views: rawViews,
      phone: iPhone !== -1 ? line[iPhone] : null,
      route: iRoute !== -1 ? line[iRoute] : null,
      web: iWeb !== -1 ? line[iWeb] : null,
      total: iTotal !== -1 ? line[iTotal] : null,
      cvr: iCvr !== -1 ? line[iCvr] : null,
    });
    if (!normalized.code) missingCodeCount++;
    if (normalized.views === 0) zeroViewsCount++;
    if (!grouped[ym]) grouped[ym] = [];
    grouped[ym].push(normalized);
  }

  const months = Object.keys(grouped).sort();
  if (!months.length) {
    return { ok: false, message: '有効な店舗データ行が0件でした。' };
  }

  const warnings = [];
  if (missingCodeCount > 0) warnings.push(`店舗コード欠損 ${missingCodeCount}件（「—」表示）`);
  if (zeroViewsCount > 0) warnings.push(`閲覧数0件 ${zeroViewsCount}件（0除算回避済）`);

  return { ok: true, type: 'stores', grouped, months, warnings };
}

export function parseMonthlyTable(text) {
  const rows = parseDelimited(text);
  if (rows.length < 2) {
    return { ok: false, message: 'ヘッダ行とデータ行が見つかりませんでした。' };
  }
  const normHeaders = rows[0].map(normHeader);
  const iYm = findCol(normHeaders, ['年月', '対象月', '月', 'ym']);
  const iViews = findCol(normHeaders, ['閲覧数', '表示回数', 'views']);
  const iTotal = findCol(normHeaders, ['総アクション数', 'アクション数', '合計', 'total']);
  const iRoute = findCol(normHeaders, ['ルート検索', 'ルート', '経路', 'route']);
  const iWeb = findCol(normHeaders, ['web遷移', 'web', 'ウェブサイト']);
  const iPhone = findCol(normHeaders, ['電話問い合わせ', '電話', '通話', 'phone']);
  const iCvr = findCol(normHeaders, ['全社平均cvr', '平均cvr', 'cvr']);

  if (iYm === -1 || iViews === -1) {
    return { ok: false, message: '必須列（年月・閲覧数）が見つかりませんでした。' };
  }

  const monthly = [];
  for (let r = 1; r < rows.length; r++) {
    const line = rows[r];
    const ym = normalizeYearMonth(line[iYm]);
    if (!ym) continue;
    const views = Math.max(0, Math.round(safeNum(line[iViews], 0)));
    const route = iRoute !== -1 ? Math.max(0, Math.round(safeNum(line[iRoute], 0))) : 0;
    const web = iWeb !== -1 ? Math.max(0, Math.round(safeNum(line[iWeb], 0))) : 0;
    const phone = iPhone !== -1 ? Math.max(0, Math.round(safeNum(line[iPhone], 0))) : 0;
    const rawTotal = iTotal !== -1 ? parseNullableNumber(line[iTotal]) : null;
    const total = rawTotal !== null && rawTotal >= 0 ? Math.round(rawTotal) : route + web + phone;

    const computedCvr = safeDiv(total, views) * 100;
    let cvr = computedCvr;
    if (iCvr !== -1 && views > 0) {
      const rawCvrStr = toHalfWidth(line[iCvr] || '').trim();
      const rawCvrNum = parseNullableNumber(line[iCvr]);
      if (rawCvrNum !== null && rawCvrStr !== '') {
        const hasPct = rawCvrStr.includes('%');
        cvr =
          !hasPct &&
          rawCvrNum > 0 &&
          rawCvrNum <= 0.5 &&
          computedCvr > 0 &&
          Math.abs(rawCvrNum * 100 - computedCvr) < Math.abs(rawCvrNum - computedCvr)
            ? rawCvrNum * 100
            : rawCvrNum;
      }
    }
    cvr = Math.round(cvr * 100) / 100;
    monthly.push({ ym, views, total, route, web, phone, cvr });
  }

  if (!monthly.length) {
    return { ok: false, message: '有効な月別推移行が0件でした。' };
  }
  monthly.sort((a, b) => a.ym.localeCompare(b.ym));
  return { ok: true, type: 'monthly', monthly, warnings: [] };
}

export function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function serializeStoreCsv(stores, { includeBom = true } = {}) {
  const header = ['店舗コード', '店舗名', '閲覧数', '電話', 'ルート検索', 'WEB', '総アクション数', 'CVR', '要テコ入れ判定'];
  const rows = [
    header,
    ...stores.map((s) => [
      s.code,
      s.name,
      s.views,
      s.phone,
      s.route,
      s.web,
      s.total,
      `${fmtPct(s.cvr, 2)}%`,
      statusDisplayLabel(s.status),
    ]),
  ];
  return (includeBom ? '\uFEFF' : '') + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function serializeMonthlyCsv(monthly, { includeBom = true } = {}) {
  const header = ['年月', '閲覧数', '総アクション数', 'ルート検索', 'WEB遷移', '電話問い合わせ', '全社平均CVR'];
  const sorted = monthly.slice().sort((a, b) => a.ym.localeCompare(b.ym));
  const rows = [
    header,
    ...sorted.map((m) => [m.ym, m.views, m.total, m.route, m.web, m.phone, `${fmtPct(m.cvr, 2)}%`]),
  ];
  return (includeBom ? '\uFEFF' : '') + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
