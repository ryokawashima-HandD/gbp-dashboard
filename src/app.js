/**
 * GBP店舗パフォーマンス ダッシュボード メインアプリ
 */
import { renderDonutChart, renderTrendChart } from './charts.js';
import { DEFAULT_NOTES, STATUS, STORAGE_KEYS } from './config.js';
import {
  computeStoreStats,
  detectDataType,
  escapeHtml,
  fmtInt,
  fmtPct,
  formatYearMonthJp,
  parseDelimited,
  parseMonthlyTable,
  parseStoreTable,
  serializeMonthlyCsv,
  serializeStoreCsv,
  statusCssClass,
  statusDisplayLabel,
  statusRank,
  summarizeMonthFromStores,
  toHalfWidth,
} from './core.js';
import {
  buildGitHubUploadUrl,
  commitMonthToGitHub,
  getSessionToken,
  loadFromGitHubRepo,
  loadFromStaticDataFolder,
  loadGitHubConfig,
  saveGitHubConfig,
  setSessionToken,
} from './github.js';

const el = (id) => document.getElementById(id);

const state = {
  data: { source: 'loading', updatedAt: '', storesByMonth: {}, monthly: [] },
  notes: {},
  currentMonth: '',
  searchQuery: '',
  statusFilter: 'ALL',
  viewMode: 'priority',
  sortKey: 'default',
  sortDir: 'desc',
};

function showToast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 3200);
}

function getSortedMonths(dataset = state.data) {
  const set = new Set();
  Object.keys(dataset.storesByMonth || {}).forEach((k) => set.add(k));
  (dataset.monthly || []).forEach((m) => { if (m.ym) set.add(m.ym); });
  return Array.from(set).sort();
}

function getMonthStores(ym) {
  return (state.data.storesByMonth && state.data.storesByMonth[ym]) || [];
}

function getMonthSummary(ym) {
  const found = (state.data.monthly || []).find((m) => m.ym === ym);
  if (found) return found;
  const stores = getMonthStores(ym);
  if (stores.length) return summarizeMonthFromStores(ym, stores);
  return { ym, views: 0, total: 0, route: 0, web: 0, phone: 0, cvr: 0 };
}

function getPrevMonthYm(ym) {
  const months = getSortedMonths();
  const idx = months.indexOf(ym);
  return idx > 0 ? months[idx - 1] : null;
}

function saveLocalOverrides() {
  try {
    localStorage.setItem(STORAGE_KEYS.data, JSON.stringify(state.data));
  } catch (_) {}
}

function loadLocalOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.data);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.storesByMonth && Array.isArray(parsed.monthly) && parsed.monthly.length > 0) {
      return parsed;
    }
  } catch (_) {}
  return null;
}

function saveLocalNotes() {
  try {
    localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(state.notes));
  } catch (_) {}
}

function loadLocalNotes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.notes);
    if (raw) return JSON.parse(raw) || {};
  } catch (_) {}
  return null;
}

/* Tooltip */
const tooltip = el('chartTooltip');
function showTooltip(evt, html) {
  tooltip.innerHTML = html;
  tooltip.style.display = 'block';
  const pad = 12;
  const rect = tooltip.getBoundingClientRect();
  let x = evt.clientX + pad;
  let y = evt.clientY - rect.height - 10;
  if (x + rect.width > window.innerWidth - 8) x = evt.clientX - rect.width - pad;
  if (y < 8) y = evt.clientY + 14;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}
function hideTooltip() { tooltip.style.display = 'none'; }

function setMomPill(node, text, tone) {
  node.textContent = text;
  node.className = `mom-pill num ${tone || 'flat'}`;
}

/* Renderers */
function renderHeader() {
  const months = getSortedMonths();
  if (!months.length) {
    el('monthSelect').innerHTML = '<option value="">データなし</option>';
    el('printMonthLabel').textContent = '—';
    return;
  }
  if (!months.includes(state.currentMonth)) {
    state.currentMonth = months[months.length - 1];
  }
  el('monthSelect').innerHTML = months
    .slice()
    .reverse()
    .map(
      (ym) =>
        `<option value="${escapeHtml(ym)}" ${ym === state.currentMonth ? 'selected' : ''}>${escapeHtml(formatYearMonthJp(ym))}</option>`
    )
    .join('');

  el('fileTargetMonth').value = state.currentMonth;
  el('pasteTargetMonth').value = state.currentMonth;

  const srcTag = el('dataSourceTag');
  srcTag.classList.remove('github', 'custom');
  if (state.data.source === 'github-pages') {
    srcTag.textContent = `GitHubデータ読込${state.data.updatedAt ? ` (${state.data.updatedAt})` : ''}`;
    srcTag.classList.add('github');
  } else if (state.data.source === 'github-api') {
    srcTag.textContent = `GitHub API (${state.data.repoLabel || ''})`;
    srcTag.classList.add('github');
  } else if (state.data.source === 'local-override') {
    srcTag.textContent = 'ブラウザ一時取込中（未コミット）';
    srcTag.classList.add('custom');
  } else {
    srcTag.textContent = '読込中';
  }

  el('printMonthLabel').textContent = formatYearMonthJp(state.currentMonth);
  const today = new Date();
  el('printDateLabel').textContent = `出力日：${today.getFullYear()}/${String(today.getMonth() + 1).padStart(2, '0')}/${String(today.getDate()).padStart(2, '0')}`;
}

function renderKPIs() {
  const curYm = state.currentMonth;
  const prevYm = getPrevMonthYm(curYm);
  const cur = getMonthSummary(curYm);
  const prev = prevYm ? getMonthSummary(prevYm) : null;
  const curStores = getMonthStores(curYm);
  const prevStores = prevYm ? getMonthStores(prevYm) : [];
  const curStats = computeStoreStats(curStores);
  const prevStats = prevStores.length ? computeStoreStats(prevStores) : null;

  el('kpiViews').textContent = fmtInt(cur.views);
  if (prev && prev.views > 0) {
    const pct = ((cur.views - prev.views) / prev.views) * 100;
    setMomPill(el('kpiViewsMom'), `前月比 ${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`, pct > 0.05 ? 'good' : pct < -0.05 ? 'bad' : 'flat');
    el('kpiViewsPrev').textContent = `前月 ${fmtInt(prev.views)}`;
  } else {
    setMomPill(el('kpiViewsMom'), '前月比 —', 'flat');
    el('kpiViewsPrev').textContent = '前月データなし';
  }

  el('kpiActions').textContent = fmtInt(cur.total);
  if (prev && prev.total > 0) {
    const pct = ((cur.total - prev.total) / prev.total) * 100;
    setMomPill(el('kpiActionsMom'), `前月比 ${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`, pct > 0.05 ? 'good' : pct < -0.05 ? 'bad' : 'flat');
    el('kpiActionsPrev').textContent = `前月 ${fmtInt(prev.total)}`;
  } else {
    setMomPill(el('kpiActionsMom'), '前月比 —', 'flat');
    el('kpiActionsPrev').textContent = '前月データなし';
  }

  el('kpiCvr').textContent = fmtPct(cur.cvr, 2);
  if (prev && prev.views > 0) {
    const diffPt = cur.cvr - prev.cvr;
    setMomPill(el('kpiCvrMom'), `前月比 ${diffPt > 0 ? '+' : ''}${diffPt.toFixed(2)}pt`, diffPt > 0.01 ? 'good' : diffPt < -0.01 ? 'bad' : 'flat');
    el('kpiCvrPrev').textContent = `前月 ${fmtPct(prev.cvr, 2)}%`;
  } else {
    setMomPill(el('kpiCvrMom'), '前月比 —', 'flat');
    el('kpiCvrPrev').textContent = '目標 5.0%以上';
  }

  el('kpiAlertCount').textContent = curStats.totalCount ? fmtInt(curStats.alertCount) : '—';
  el('kpiAlertWrap').classList.toggle('has-issue', curStats.alertCount > 0);
  if (prevStats && curStats.totalCount) {
    const diff = curStats.alertCount - prevStats.alertCount;
    setMomPill(el('kpiAlertMom'), `前月比 ${diff > 0 ? '+' : ''}${diff}店`, diff < 0 ? 'good' : diff > 0 ? 'bad' : 'flat');
    el('kpiAlertPrev').textContent = `前月 ${prevStats.alertCount}店`;
  } else {
    setMomPill(el('kpiAlertMom'), '前月比 —', 'flat');
    el('kpiAlertPrev').textContent = curStats.totalCount ? `全${curStats.totalCount}店中` : '店舗明細なし';
  }

  el('kpiIssueRate').textContent = curStats.totalCount ? fmtPct(curStats.issueRate, 1) : '—';
  el('kpiIssueRateWrap').classList.toggle('has-issue', curStats.issueRate >= 25);
  if (prevStats && curStats.totalCount) {
    const diffPt = curStats.issueRate - prevStats.issueRate;
    setMomPill(el('kpiIssueRateMom'), `前月比 ${diffPt > 0 ? '+' : ''}${diffPt.toFixed(1)}pt`, diffPt < -0.05 ? 'good' : diffPt > 0.05 ? 'bad' : 'flat');
  } else {
    setMomPill(el('kpiIssueRateMom'), '前月比 —', 'flat');
  }
  el('kpiIssueFraction').textContent = curStats.totalCount ? `課題${curStats.issueCount} / 全${curStats.totalCount}店` : '店舗明細なし';

  const banner = el('insightBanner');
  const alertStores = curStores.filter((s) => s.status === STATUS.ALERT).sort((a, b) => b.views - a.views);
  if (alertStores.length > 0) {
    const topNames = alertStores.slice(0, 3).map((s) => `${escapeHtml(s.name)}(${fmtPct(s.cvr, 2)}%)`).join('・');
    banner.classList.remove('ok');
    el('insightText').innerHTML = `<span class="warn-em">⚠️ 要テコ入れ重点対象：</span>${topNames}${alertStores.length > 3 ? ' ほか' : ''}（計 <strong>${alertStores.length}店舗</strong> が閲覧1,000以上×CVR 5.0%未満）`;
  } else if (curStores.length > 0) {
    banner.classList.add('ok');
    el('insightText').innerHTML = `<strong>良好：</strong>${escapeHtml(formatYearMonthJp(curYm))}は「要テコ入れ」該当店舗がありません。`;
  } else {
    banner.classList.add('ok');
    el('insightText').innerHTML = `${escapeHtml(formatYearMonthJp(curYm))}の店舗明細は未登録です。「データ取込・GitHub」からCSVを取り込んでください。`;
  }
  el('insightMeta').textContent = `優秀 ${curStats.goodCount} ／ 標準 ${curStats.stdCount} ／ 要改善 ${curStats.improveCount} ／ 要テコ入れ ${curStats.alertCount}`;
}

function getFilteredAndSortedStores() {
  const all = getMonthStores(state.currentMonth).slice();
  const q = toHalfWidth(state.searchQuery).trim().toLowerCase();

  const filtered = all.filter((s) => {
    if (state.statusFilter !== 'ALL' && s.status !== state.statusFilter) return false;
    if (q) {
      const hay = `${toHalfWidth(s.code)} ${toHalfWidth(s.name)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (state.sortKey === 'default') {
      const rDiff = statusRank(a.status) - statusRank(b.status);
      if (rDiff !== 0) return rDiff;
      if (b.views !== a.views) return b.views - a.views;
      return a.cvr - b.cvr;
    }
    const key = state.sortKey;
    const dir = state.sortDir === 'asc' ? 1 : -1;
    if (key === 'name' || key === 'code') return a[key].localeCompare(b[key], 'ja') * dir;
    if (key === 'status') {
      const r = (statusRank(a.status) - statusRank(b.status)) * dir;
      return r !== 0 ? r : b.views - a.views;
    }
    return (a[key] - b[key]) * dir;
  });

  let displayed = filtered;
  const isUnfiltered = state.statusFilter === 'ALL' && !q;
  const alertTotal = filtered.filter((s) => s.status === STATUS.ALERT).length;
  const priorityCap = Math.max(8, alertTotal);
  let capped = false;
  if (state.viewMode === 'priority' && isUnfiltered && filtered.length > priorityCap) {
    displayed = filtered.slice(0, priorityCap);
    capped = true;
  }
  return { all, filtered, displayed, capped };
}

function updatePrintScopeLabel(allCount, dispCount, capped) {
  const filterTxt = state.statusFilter === 'ALL' ? 'すべて' : statusDisplayLabel(state.statusFilter);
  const modeTxt = capped ? `優先上位${dispCount}店` : `全${dispCount}店表示`;
  const qTxt = state.searchQuery.trim() ? `・検索「${state.searchQuery.trim()}」` : '';
  el('printScopeLabel').textContent = `表示対象：${modeTxt} / 全${allCount}店（判定：${filterTxt}${qTxt}）`;
}

function renderStoreTable() {
  const { all, displayed, capped } = getFilteredAndSortedStores();
  const stats = computeStoreStats(all);

  const chipsDef = [
    { key: 'ALL', label: `全店 ${stats.totalCount}`, cls: '' },
    { key: STATUS.ALERT, label: `⚠️ 要テコ入れ ${stats.alertCount}`, cls: 'chip-warn' },
    { key: STATUS.IMPROVE, label: `要改善 ${stats.improveCount}`, cls: 'chip-improve' },
    { key: STATUS.STANDARD, label: `標準 ${stats.stdCount}`, cls: '' },
    { key: STATUS.EXCELLENT, label: `★ 優秀 ${stats.goodCount}`, cls: 'chip-good' },
  ];
  el('statusChips').innerHTML = chipsDef
    .map(
      (c) =>
        `<button type="button" class="status-chip num ${c.cls} ${state.statusFilter === c.key ? 'active' : ''}" data-chip="${escapeHtml(c.key)}">${c.label}</button>`
    )
    .join('');
  el('statusChips')
    .querySelectorAll('.status-chip')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        state.statusFilter = btn.getAttribute('data-chip');
        el('statusFilter').value = state.statusFilter;
        renderStoreTable();
      });
    });

  el('viewPriorityBtn').classList.toggle('active', state.viewMode === 'priority');
  el('viewAllBtn').classList.toggle('active', state.viewMode === 'all');
  el('tableCountPill').textContent = capped
    ? `表示 ${displayed.length} / 全${all.length}店（優先上位）`
    : `表示 ${displayed.length} / 全${all.length}店`;

  document.querySelectorAll('#storeTable thead th').forEach((th) => {
    const k = th.getAttribute('data-key');
    const arrow = th.querySelector('.sort-arrow');
    if (state.sortKey === k) {
      th.classList.add('sorted');
      arrow.textContent = state.sortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sorted');
      arrow.textContent = '';
    }
  });

  const tbody = el('storeTbody');
  const tfoot = el('storeTfoot');
  if (!displayed.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="table-empty">該当する店舗データがありません。フィルタ条件を変更するか、「データ取込・GitHub」からCSVを取り込んでください。</td></tr>`;
    tfoot.innerHTML = '';
  } else {
    tbody.innerHTML = displayed
      .map((s) => {
        const cls = statusCssClass(s.status);
        const barPct = Math.min(100, Math.max(0, (s.cvr / 10) * 100));
        return `
          <tr class="${s.status === STATUS.ALERT ? 'row-warn' : ''}">
            <td class="align-center store-code num">${s.code ? escapeHtml(s.code) : '—'}</td>
            <td class="align-left store-name">${escapeHtml(s.name)}</td>
            <td class="num">${fmtInt(s.views)}</td>
            <td class="num">${fmtInt(s.phone)}</td>
            <td class="num">${fmtInt(s.route)}</td>
            <td class="num">${fmtInt(s.web)}</td>
            <td class="num total-col">${fmtInt(s.total)}</td>
            <td class="num">
              <span class="cvr-cell">
                <span class="cvr-bar-track" aria-hidden="true">
                  <span class="cvr-bar-fill fill-${cls}" style="width:${barPct.toFixed(1)}%;"></span>
                  <span class="cvr-threshold-tick"></span>
                </span>
                <span class="cvr-val val-${cls}">${fmtPct(s.cvr, 2)}%</span>
              </span>
            </td>
            <td class="align-center"><span class="status-badge ${cls}">${statusDisplayLabel(s.status)}</span></td>
          </tr>`;
      })
      .join('');

    const dispSum = summarizeMonthFromStores(state.currentMonth, displayed);
    const dispLabel = displayed.length === all.length ? `全社合計（${displayed.length}店）` : `表示店舗合計（${displayed.length}店）`;
    tfoot.innerHTML = `
      <tr>
        <td colspan="2" class="align-left">${dispLabel}</td>
        <td class="num">${fmtInt(dispSum.views)}</td>
        <td class="num">${fmtInt(dispSum.phone)}</td>
        <td class="num">${fmtInt(dispSum.route)}</td>
        <td class="num">${fmtInt(dispSum.web)}</td>
        <td class="num">${fmtInt(dispSum.total)}</td>
        <td class="num">${fmtPct(dispSum.cvr, 2)}%</td>
        <td class="align-center" style="font-size:10px;color:#64748B;">加重平均CVR</td>
      </tr>`;
  }

  el('tableFootnoteLeft').textContent = capped
    ? `※ 「⚠️ 要テコ入れ」全件と優先上位の計${displayed.length}店を表示中（A4 1ページ印刷に最適）。全店を確認する場合は「全店表示」に切り替えてください。`
    : `※ 列名クリックで昇順/降順ソートできます。CVRバー内の縦線は判定基準5.0%を示します。`;
  el('tableFootnoteRight').textContent = all.length > 0 ? `全社${all.length}店：課題店舗率 ${fmtPct(stats.issueRate, 1)}%` : '';
  updatePrintScopeLabel(all.length, displayed.length, capped);
}

function renderNotes() {
  const ym = state.currentMonth;
  const saved = state.notes[ym] || DEFAULT_NOTES[ym] || { insight: '', action: '' };
  el('insightNoteInput').value = saved.insight || '';
  el('actionNoteInput').value = saved.action || '';
  syncNotesToPrint();
}

function syncNotesToPrint() {
  el('insightNotePrint').textContent = el('insightNoteInput').value.trim() || '（未記入）';
  el('actionNotePrint').textContent = el('actionNoteInput').value.trim() || '（未記入）';
}

function persistNotes() {
  const ym = state.currentMonth;
  state.notes[ym] = {
    insight: el('insightNoteInput').value,
    action: el('actionNoteInput').value,
  };
  saveLocalNotes();
  syncNotesToPrint();
  const now = new Date();
  el('noteSaveStatus').textContent = `ブラウザ保存済 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function renderAll() {
  renderHeader();
  renderKPIs();
  const curYm = state.currentMonth;
  const prevYm = getPrevMonthYm(curYm);
  renderDonutChart({
    container: el('donutContainer'),
    tbody: el('breakdownTbody'),
    monthLabelNode: el('breakdownMonthLabel'),
    cur: getMonthSummary(curYm),
    prev: prevYm ? getMonthSummary(prevYm) : null,
    curMonth: curYm,
    onHover: showTooltip,
    onLeave: hideTooltip,
  });
  renderTrendChart({
    container: el('trendContainer'),
    monthly: state.data.monthly,
    curMonth: curYm,
    storesByMonth: state.data.storesByMonth,
    onSelectMonth: (ym) => {
      if (state.currentMonth !== ym) {
        state.currentMonth = ym;
        renderAll();
      }
    },
    onHover: showTooltip,
    onLeave: hideTooltip,
  });
  renderStoreTable();
  renderNotes();
}

/* Import helpers */
function importTableText(text, requestedType, fallbackYm) {
  const rows = parseDelimited(text);
  if (rows.length < 2) return { ok: false, message: 'ヘッダ行とデータ行が見つかりませんでした。' };
  const type = requestedType === 'auto' ? detectDataType(rows[0]) : requestedType;
  if (type === 'unknown') {
    return { ok: false, message: 'データ種別を自動判別できませんでした。「店舗別集計」または「月別推移サマリ」を選択してください。' };
  }

  if (type === 'stores') {
    const res = parseStoreTable(text, fallbackYm || state.currentMonth);
    if (!res.ok) return res;
    let totalRows = 0;
    res.months.forEach((ym) => {
      state.data.storesByMonth[ym] = res.grouped[ym];
      totalRows += res.grouped[ym].length;
      const calcSummary = summarizeMonthFromStores(ym, res.grouped[ym]);
      const idx = state.data.monthly.findIndex((m) => m.ym === ym);
      if (idx >= 0) state.data.monthly[idx] = calcSummary;
      else state.data.monthly.push(calcSummary);
    });
    state.data.monthly.sort((a, b) => a.ym.localeCompare(b.ym));
    state.data.source = 'local-override';
    state.currentMonth = res.months[res.months.length - 1];
    saveLocalOverrides();
    renderAll();
    const warnSuffix = res.warnings.length ? `（${res.warnings.join(' / ')}）` : '';
    return {
      ok: true,
      message: `店舗別集計 ${totalRows}件（${res.months.map(formatYearMonthJp).join('・')}）を取り込みました${warnSuffix}。チーム全体に反映する場合は「GitHub連携」タブからコミットしてください。`,
    };
  }

  const res = parseMonthlyTable(text);
  if (!res.ok) return res;
  state.data.monthly = res.monthly;
  state.data.source = 'local-override';
  if (!state.data.storesByMonth[state.currentMonth]) {
    const latest = Object.keys(state.data.storesByMonth).sort().pop();
    if (latest) state.currentMonth = latest;
  }
  saveLocalOverrides();
  renderAll();
  return {
    ok: true,
    message: `月別推移サマリ ${res.monthly.length}ヶ月分を取り込みました。チーム全体に反映する場合は「GitHub連携」タブからコミットしてください。`,
  };
}

async function readTextSmart(file) {
  const buf = await file.arrayBuffer();
  const utf8Text = new TextDecoder('utf-8').decode(buf);
  if (utf8Text.includes('\uFFFD')) {
    try { return new TextDecoder('shift_jis').decode(buf); } catch (_) { return utf8Text; }
  }
  return utf8Text;
}

function downloadText(filename, content, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showImportFeedback(ok, msg) {
  const box = el('importFeedback');
  box.className = `import-feedback ${ok ? 'ok' : 'err'}`;
  box.textContent = msg;
}
function clearImportFeedback() {
  const box = el('importFeedback');
  box.className = 'import-feedback';
  box.textContent = '';
}

function syncGitHubInputs() {
  const cfg = loadGitHubConfig();
  el('ghOwnerInput').value = cfg.owner || '';
  el('ghRepoInput').value = cfg.repo || '';
  el('ghBranchInput').value = cfg.branch || 'main';
  el('ghPathInput').value = cfg.basePath || 'data';
  el('ghTokenInput').value = getSessionToken();
  const uploadLink = el('ghWebUploadLink');
  const url = buildGitHubUploadUrl(cfg);
  if (url) {
    uploadLink.href = url;
    uploadLink.style.display = 'inline-flex';
  } else {
    uploadLink.style.display = 'none';
  }
}

function readGitHubInputs() {
  const cfg = {
    owner: el('ghOwnerInput').value.trim(),
    repo: el('ghRepoInput').value.trim(),
    branch: el('ghBranchInput').value.trim() || 'main',
    basePath: el('ghPathInput').value.trim() || 'data',
  };
  saveGitHubConfig(cfg);
  const token = el('ghTokenInput').value.trim();
  setSessionToken(token);
  const uploadLink = el('ghWebUploadLink');
  const url = buildGitHubUploadUrl(cfg);
  if (url) {
    uploadLink.href = url;
    uploadLink.style.display = 'inline-flex';
  }
  return { ...cfg, token };
}

async function handleFiles(files) {
  if (!files || !files.length) return;
  const reqType = el('fileTargetType').value;
  const fallbackYm = el('fileTargetMonth').value;
  const messages = [];
  let allOk = true;
  for (const file of Array.from(files)) {
    try {
      const text = await readTextSmart(file);
      const res = importTableText(text, files.length > 1 ? 'auto' : reqType, fallbackYm);
      if (!res.ok) allOk = false;
      messages.push(`${file.name}: ${res.message}`);
    } catch (err) {
      allOk = false;
      messages.push(`${file.name}: 読込エラー (${err.message || err})`);
    }
  }
  showImportFeedback(allOk, messages.join(' / '));
  if (allOk) showToast('CSVを取り込みました');
}

async function reloadFromGitHubPages() {
  const loaded = await loadFromStaticDataFolder();
  state.data = loaded.data;
  if (loaded.notes) {
    state.notes = loaded.notes;
    saveLocalNotes();
  }
  const months = getSortedMonths();
  state.currentMonth = months[months.length - 1] || '';
  try { localStorage.removeItem(STORAGE_KEYS.data); } catch (_) {}
  renderAll();
}

/* Events */
el('monthSelect').addEventListener('change', (e) => { state.currentMonth = e.target.value; renderAll(); });
el('searchInput').addEventListener('input', (e) => { state.searchQuery = e.target.value; renderStoreTable(); });
el('statusFilter').addEventListener('change', (e) => { state.statusFilter = e.target.value; renderStoreTable(); });
el('viewPriorityBtn').addEventListener('click', () => { state.viewMode = 'priority'; state.sortKey = 'default'; state.sortDir = 'desc'; renderStoreTable(); });
el('viewAllBtn').addEventListener('click', () => { state.viewMode = 'all'; renderStoreTable(); });

document.querySelectorAll('#storeTable thead th').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.getAttribute('data-key');
    if (!key) return;
    if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
    else {
      state.sortKey = key;
      state.sortDir = key === 'name' || key === 'code' || key === 'status' ? 'asc' : 'desc';
    }
    renderStoreTable();
  });
});

el('exportCsvBtn').addEventListener('click', () => {
  const { displayed } = getFilteredAndSortedStores();
  downloadText(`gbp_stores_${state.currentMonth}.csv`, serializeStoreCsv(displayed));
  showToast(`表示中 ${displayed.length}件をCSV出力しました`);
});

el('printBtn').addEventListener('click', () => { syncNotesToPrint(); window.print(); });
window.addEventListener('beforeprint', syncNotesToPrint);

el('insightNoteInput').addEventListener('input', persistNotes);
el('actionNoteInput').addEventListener('input', persistNotes);
el('resetInsightNoteBtn').addEventListener('click', () => {
  el('insightNoteInput').value = (DEFAULT_NOTES[state.currentMonth] && DEFAULT_NOTES[state.currentMonth].insight) || '';
  persistNotes();
});
el('clearInsightNoteBtn').addEventListener('click', () => { el('insightNoteInput').value = ''; persistNotes(); });
el('resetActionNoteBtn').addEventListener('click', () => {
  el('actionNoteInput').value = (DEFAULT_NOTES[state.currentMonth] && DEFAULT_NOTES[state.currentMonth].action) || '';
  persistNotes();
});
el('clearActionNoteBtn').addEventListener('click', () => { el('actionNoteInput').value = ''; persistNotes(); });

/* Modal */
const modal = el('importModal');
const openModal = () => { clearImportFeedback(); syncGitHubInputs(); modal.classList.add('open'); };
const closeModal = () => modal.classList.remove('open');
el('openImportBtn').addEventListener('click', openModal);
el('closeModalBtn').addEventListener('click', closeModal);
el('doneModalBtn').addEventListener('click', closeModal);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.classList.contains('open')) closeModal(); });

document.querySelectorAll('.modal-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.getAttribute('data-tab');
    document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));
    clearImportFeedback();
  });
});

/* CSV Drop Zone */
const dropZone = el('dropZone');
const fileInput = el('csvFileInput');
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (e) => { e.preventDefault(); dropZone.classList.remove('dragover'); handleFiles(e.dataTransfer.files); });
fileInput.addEventListener('change', (e) => { handleFiles(e.target.files); fileInput.value = ''; });

/* Paste */
el('applyPasteBtn').addEventListener('click', () => {
  const txt = el('pasteTextarea').value.trim();
  if (!txt) return showImportFeedback(false, 'データを貼り付けてください。');
  const res = importTableText(txt, el('pasteTargetType').value, el('pasteTargetMonth').value);
  showImportFeedback(res.ok, res.message);
  if (res.ok) showToast('貼り付けデータを反映しました');
});
el('clearPasteBtn').addEventListener('click', () => { el('pasteTextarea').value = ''; clearImportFeedback(); });

/* GitHub Actions inside Modal */
el('ghLoadBtn').addEventListener('click', async () => {
  const cfg = readGitHubInputs();
  const btn = el('ghLoadBtn');
  btn.disabled = true;
  try {
    showImportFeedback(true, 'GitHubリポジトリから取得中...');
    const loaded = await loadFromGitHubRepo(cfg);
    state.data = loaded.data;
    if (loaded.notes) {
      state.notes = loaded.notes;
      saveLocalNotes();
    }
    const months = getSortedMonths();
    state.currentMonth = months[months.length - 1] || '';
    try { localStorage.removeItem(STORAGE_KEYS.data); } catch (_) {}
    renderAll();
    showImportFeedback(true, `GitHub（${cfg.owner}/${cfg.repo}）から全${months.length}ヶ月分の最新データを読み込みました。`);
    showToast('GitHubから最新データを取得しました');
  } catch (err) {
    showImportFeedback(false, err.message || String(err));
  } finally {
    btn.disabled = false;
  }
});

el('ghCommitBtn').addEventListener('click', async () => {
  const cfg = readGitHubInputs();
  if (!cfg.owner || !cfg.repo) {
    return showImportFeedback(false, 'オーナー名とリポジトリ名を入力してください。');
  }
  if (!cfg.token) {
    return showImportFeedback(false, 'GitHubへ保存するには Fine-grained PAT（Contents: Read and write）を入力してください。');
  }
  const ym = state.currentMonth;
  const stores = getMonthStores(ym);
  const okConfirm = window.confirm(
    `以下の内容を GitHub（${cfg.owner}/${cfg.repo} の ${cfg.branch} ブランチ）へコミットします。\n\n・対象月：${formatYearMonthJp(ym)}（${stores.length}店舗）\n・月別推移サマリ / 考察メモ / manifest.json\n\n実行しますか？`
  );
  if (!okConfirm) return;

  const btn = el('ghCommitBtn');
  btn.disabled = true;
  try {
    showImportFeedback(true, 'GitHubへコミット中...');
    const result = await commitMonthToGitHub({
      ...cfg,
      ym,
      stores,
      monthly: state.data.monthly,
      allMonths: getSortedMonths(),
      notes: state.notes,
    });
    state.data.source = 'github-api';
    state.data.repoLabel = `${cfg.owner}/${cfg.repo}`;
    state.data.updatedAt = result.manifest.updatedAt;
    try { localStorage.removeItem(STORAGE_KEYS.data); } catch (_) {}
    renderHeader();
    showImportFeedback(true, `GitHubへ保存完了：${result.committedFiles.join(', ')}。GitHub Actionsの検証後に自動公開されます。`);
    showToast('GitHubへコミットしました');
  } catch (err) {
    showImportFeedback(false, err.message || String(err));
  } finally {
    btn.disabled = false;
  }
});

/* Templates & Reset */
el('dlStoreTplBtn').addEventListener('click', () => {
  downloadText(`template_stores_${state.currentMonth}.csv`, serializeStoreCsv(getMonthStores(state.currentMonth)));
});
el('dlMonthlyTplBtn').addEventListener('click', () => {
  downloadText('template_monthly_summary.csv', serializeMonthlyCsv(state.data.monthly));
});
el('dlNotesTplBtn').addEventListener('click', () => {
  downloadText('notes.json', JSON.stringify(state.notes, null, 2) + '\n', 'application/json;charset=utf-8;');
});
el('resetSampleBtn').addEventListener('click', async () => {
  try {
    await reloadFromGitHubPages();
    showImportFeedback(true, 'GitHub Pages上の最新データ（./data/）へ再同期しました。');
    showToast('GitHubデータへ再同期しました');
  } catch (err) {
    showImportFeedback(false, `再読込に失敗しました: ${err.message || err}`);
  }
});

/* Init */
async function bootstrap() {
  const localNotes = loadLocalNotes();
  if (localNotes) state.notes = localNotes;
  const localOverride = loadLocalOverrides();

  try {
    const loaded = await loadFromStaticDataFolder();
    if (localOverride && localOverride.source === 'local-override') {
      state.data = localOverride;
      if (!state.notes || !Object.keys(state.notes).length) {
        state.notes = loaded.notes || DEFAULT_NOTES;
      }
    } else {
      state.data = loaded.data;
      if (!localNotes && loaded.notes) state.notes = loaded.notes;
    }
  } catch (_) {
    if (localOverride) {
      state.data = localOverride;
    } else {
      state.data = { source: 'empty', updatedAt: '', storesByMonth: {}, monthly: [] };
      showToast('データ読込に失敗しました。ローカルサーバー経由で開くかCSVを取り込んでください。');
    }
  }

  const months = getSortedMonths();
  state.currentMonth = months[months.length - 1] || '';
  if (!Object.keys(state.notes).length) state.notes = JSON.parse(JSON.stringify(DEFAULT_NOTES));
  renderAll();
}

bootstrap();
