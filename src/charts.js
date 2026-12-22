/**
 * インラインSVGグラフ描画モジュール（A4 PDFでも滲まないベクター出力）
 */
import { escapeHtml, fmtInt, fmtPct, formatYearMonthJp, formatYearMonthShort } from './core.js';

export function renderDonutChart({
  container,
  tbody,
  monthLabelNode,
  cur,
  prev,
  curMonth,
  onHover,
  onLeave,
}) {
  if (monthLabelNode) {
    monthLabelNode.textContent = `（${formatYearMonthJp(curMonth)}）`;
  }

  const parts = [
    { key: 'route', label: 'ルート検索', val: cur.route, prevVal: prev ? prev.route : null, color: '#1E3A5F' },
    { key: 'web', label: 'WEB', val: cur.web, prevVal: prev ? prev.web : null, color: '#2E7D9B' },
    { key: 'phone', label: '電話', val: cur.phone, prevVal: prev ? prev.phone : null, color: '#7D93AB' },
  ];
  const sum = parts.reduce((acc, p) => acc + p.val, 0);

  const size = 156;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const strokeW = 22;
  const circ = 2 * Math.PI * r;
  const nonZeroCount = parts.filter((x) => x.val > 0).length;

  let offset = 0;
  const segSvg =
    sum > 0
      ? parts
          .map((p) => {
            const len = (p.val / sum) * circ;
            const gap = nonZeroCount > 1 ? 1.5 : 0;
            const dashLen = Math.max(0, len - gap);
            const html = `<circle class="donut-segment" cx="${cx}" cy="${cy}" r="${r}" fill="none"
              stroke="${p.color}" stroke-width="${strokeW}"
              stroke-dasharray="${dashLen.toFixed(2)} ${circ.toFixed(2)}"
              stroke-dashoffset="${(-offset).toFixed(2)}"
              transform="rotate(-90 ${cx} ${cy})"
              data-key="${p.key}" />`;
            offset += len;
            return html;
          })
          .join('')
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="${strokeW}" />`;

  const centerSvg = `
    <text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="9.5" fill="#64748B" font-weight="600">総アクション</text>
    <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="16" fill="#0F172A" font-weight="700" class="num">${fmtInt(sum)}</text>
  `;

  container.innerHTML = `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="行動内訳ドーナツグラフ">${segSvg}${centerSvg}</svg>`;

  tbody.innerHTML = parts
    .map((p) => {
      const pct = sum > 0 ? (p.val / sum) * 100 : 0;
      let momHtml = '—';
      let momCls = '';
      if (p.prevVal !== null && p.prevVal > 0) {
        const diff = ((p.val - p.prevVal) / p.prevVal) * 100;
        momHtml = `${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`;
        momCls = diff > 0.05 ? 'up' : diff < -0.05 ? 'down' : '';
      }
      return `
        <tr data-bd-key="${p.key}" style="cursor:pointer;">
          <td><span class="bd-label"><span class="bd-dot" style="background:${p.color};"></span>${p.label}</span></td>
          <td>${fmtInt(p.val)}</td>
          <td class="bd-pct">${fmtPct(pct, 1)}%</td>
          <td class="bd-mom ${momCls}">${momHtml}</td>
        </tr>`;
    })
    .join('');

  const bindTip = (node, p) => {
    const pct = sum > 0 ? (p.val / sum) * 100 : 0;
    node.addEventListener('mousemove', (evt) => {
      const prevRow =
        p.prevVal !== null
          ? `<div class="tt-row"><span>前月比</span><strong>${
              p.prevVal > 0
                ? `${(((p.val - p.prevVal) / p.prevVal) * 100 >= 0 ? '+' : '')}${(((p.val - p.prevVal) / p.prevVal) * 100).toFixed(1)}%`
                : '—'
            }</strong></div>`
          : '';
      onHover(
        evt,
        `<div class="tt-title">${escapeHtml(p.label)}</div>
         <div class="tt-row"><span>件数</span><strong>${fmtInt(p.val)} 件</strong></div>
         <div class="tt-row"><span>構成比</span><strong>${fmtPct(pct, 1)}%</strong></div>
         ${prevRow}`
      );
    });
    node.addEventListener('mouseleave', onLeave);
  };

  container.querySelectorAll('.donut-segment').forEach((seg) => {
    const p = parts.find((x) => x.key === seg.getAttribute('data-key'));
    if (p) bindTip(seg, p);
  });
  tbody.querySelectorAll('tr').forEach((tr) => {
    const p = parts.find((x) => x.key === tr.getAttribute('data-bd-key'));
    if (p) bindTip(tr, p);
  });
}

export function renderTrendChart({
  container,
  monthly,
  curMonth,
  storesByMonth,
  onSelectMonth,
  onHover,
  onLeave,
}) {
  const months = (monthly || []).slice().sort((a, b) => a.ym.localeCompare(b.ym));
  if (!months.length) {
    container.innerHTML = `<div class="table-empty">月次推移データがありません</div>`;
    return;
  }

  const W = 680;
  const H = 200;
  const padL = 48;
  const padR = 46;
  const innerW = W - padL - padR;

  const uTop = 14;
  const uBottom = 112;
  const uH = uBottom - uTop;
  const lTop = 132;
  const lBottom = 178;
  const lH = lBottom - lTop;

  const maxViews = Math.max(1000, ...months.map((m) => m.views)) * 1.15;
  const maxActions = Math.max(100, ...months.map((m) => m.total)) * 1.2;
  const rawMinCvr = Math.min(...months.map((m) => m.cvr), 5.0);
  const rawMaxCvr = Math.max(...months.map((m) => m.cvr), 5.0);
  const cvrMin = Math.max(0, Math.floor((rawMinCvr - 0.8) * 2) / 2);
  const cvrMax = Math.ceil((rawMaxCvr + 0.8) * 2) / 2;
  const cvrSpan = Math.max(1, cvrMax - cvrMin);

  const stepX = innerW / months.length;
  const barW = Math.min(44, stepX * 0.5);
  const xCenter = (i) => padL + stepX * i + stepX / 2;
  const yViews = (v) => uBottom - (v / maxViews) * uH;
  const yActions = (a) => uBottom - (a / maxActions) * uH;
  const yCvr = (c) => lBottom - ((c - cvrMin) / cvrSpan) * lH;

  const gridUpper = [0, 0.5, 1]
    .map((t) => {
      const y = uBottom - t * uH;
      const vLabel = Math.round((maxViews * t) / 100) * 100;
      const aLabel = Math.round((maxActions * t) / 10) * 10;
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${t === 0 ? '#CBD5E1' : '#EDF2F7'}" stroke-width="1"/>
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748B" class="num">${
          vLabel >= 1000 ? (vLabel / 1000).toFixed(vLabel % 1000 === 0 ? 0 : 1) + 'k' : vLabel
        }</text>
        <text x="${W - padR + 6}" y="${(y + 3).toFixed(1)}" text-anchor="start" font-size="9" fill="#132A4A" class="num">${fmtInt(aLabel)}</text>
      `;
    })
    .join('');

  const highlightBg = months
    .map((m, i) => {
      if (m.ym !== curMonth) return '';
      const x = padL + stepX * i + 2;
      return `<rect x="${x.toFixed(1)}" y="${uTop - 6}" width="${(stepX - 4).toFixed(1)}" height="${lBottom - uTop + 10}" rx="4" fill="#EBF1F7" opacity="0.65"/>`;
    })
    .join('');

  const bars = months
    .map((m, i) => {
      const cx = xCenter(i);
      const y = yViews(m.views);
      const h = Math.max(0, uBottom - y);
      const isCur = m.ym === curMonth;
      return `
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2"
          fill="${isCur ? '#648FB8' : '#C5D5E6'}" />
        <text x="${cx.toFixed(1)}" y="${(uBottom - 4).toFixed(1)}" text-anchor="middle" font-size="8.2" fill="${isCur ? '#FFFFFF' : '#334155'}" font-weight="${isCur ? '700' : '600'}" class="num">${(m.views / 1000).toFixed(1)}k</text>
      `;
    })
    .join('');

  const actionPts = months.map((m, i) => `${xCenter(i).toFixed(1)},${yActions(m.total).toFixed(1)}`).join(' ');
  const actionDots = months
    .map((m, i) => {
      const cx = xCenter(i);
      const cy = yActions(m.total);
      const isCur = m.ym === curMonth;
      return `
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isCur ? 4.2 : 3}" fill="${isCur ? '#132A4A' : '#FFFFFF'}" stroke="#132A4A" stroke-width="2"/>
        <text x="${cx.toFixed(1)}" y="${(cy - 8).toFixed(1)}" text-anchor="middle" font-size="8.8" fill="#132A4A" font-weight="${isCur ? '700' : '600'}" class="num">${fmtInt(m.total)}</text>
      `;
    })
    .join('');

  const yRef5 = yCvr(5.0);
  const showRef5 = yRef5 >= lTop - 4 && yRef5 <= lBottom + 2;
  const cvrLinePts = months.map((m, i) => `${xCenter(i).toFixed(1)},${yCvr(m.cvr).toFixed(1)}`).join(' ');
  const cvrAreaPts = `${xCenter(0).toFixed(1)},${lBottom} ${cvrLinePts} ${xCenter(months.length - 1).toFixed(1)},${lBottom}`;
  const cvrDots = months
    .map((m, i) => {
      const cx = xCenter(i);
      const cy = yCvr(m.cvr);
      const isCur = m.ym === curMonth;
      const lbl = m.cvr >= 10 ? fmtPct(m.cvr, 1) : fmtPct(m.cvr, 2);
      return `
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isCur ? 3.8 : 2.6}" fill="${isCur ? '#0F766E' : '#FFFFFF'}" stroke="#0F766E" stroke-width="1.8"/>
        <text x="${cx.toFixed(1)}" y="${(cy - 6.5).toFixed(1)}" text-anchor="middle" font-size="8.6" fill="#0F766E" font-weight="700" class="num">${lbl}%</text>
      `;
    })
    .join('');

  const xLabels = months
    .map((m, i) => {
      const isCur = m.ym === curMonth;
      return `<text x="${xCenter(i).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="9.5" fill="${isCur ? '#132A4A' : '#475569'}" font-weight="${isCur ? '700' : '500'}" class="num">${escapeHtml(formatYearMonthShort(m.ym))}</text>`;
    })
    .join('');

  const hitCols = months
    .map((m, i) => {
      const x = padL + stepX * i;
      return `<rect class="trend-hit" data-ym="${escapeHtml(m.ym)}" x="${x.toFixed(1)}" y="${uTop - 6}" width="${stepX.toFixed(1)}" height="${H - uTop}"/>`;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="月次推移グラフ">
      ${highlightBg}
      ${gridUpper}
      ${bars}
      <polyline points="${actionPts}" fill="none" stroke="#132A4A" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${actionDots}
      <line x1="${padL}" y1="${lTop - 2}" x2="${W - padR}" y2="${lTop - 2}" stroke="#E2E8F0" stroke-width="1"/>
      <line x1="${padL}" y1="${lBottom}" x2="${W - padR}" y2="${lBottom}" stroke="#CBD5E1" stroke-width="1"/>
      <text x="${padL - 6}" y="${lTop + 8}" text-anchor="end" font-size="8.5" fill="#0F766E" font-weight="700">CVR</text>
      <text x="${W - padR + 6}" y="${lBottom + 3}" text-anchor="start" font-size="8.2" fill="#64748B" class="num">${cvrMin.toFixed(1)}%</text>
      <text x="${W - padR + 6}" y="${lTop + 6}" text-anchor="start" font-size="8.2" fill="#64748B" class="num">${cvrMax.toFixed(1)}%</text>
      ${
        showRef5
          ? `<line x1="${padL}" y1="${yRef5.toFixed(1)}" x2="${W - padR}" y2="${yRef5.toFixed(1)}" stroke="#B91C1C" stroke-width="1" stroke-dasharray="3,3" opacity="0.55"/>
             <text x="${padL - 6}" y="${(yRef5 + 3).toFixed(1)}" text-anchor="end" font-size="7.8" fill="#B91C1C" class="num">基準5%</text>`
          : ''
      }
      <polygon points="${cvrAreaPts}" fill="#0F766E" opacity="0.09"/>
      <polyline points="${cvrLinePts}" fill="none" stroke="#0F766E" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${cvrDots}
      ${xLabels}
      ${hitCols}
    </svg>
  `;

  container.querySelectorAll('.trend-hit').forEach((hit) => {
    const ym = hit.getAttribute('data-ym');
    const m = months.find((x) => x.ym === ym);
    if (!m) return;
    hit.addEventListener('mousemove', (evt) => {
      onHover(
        evt,
        `<div class="tt-title">${escapeHtml(formatYearMonthJp(m.ym))}</div>
         <div class="tt-row"><span>閲覧数</span><strong>${fmtInt(m.views)}</strong></div>
         <div class="tt-row"><span>総アクション数</span><strong>${fmtInt(m.total)}</strong></div>
         <div class="tt-row"><span>ルート検索</span><strong>${fmtInt(m.route)}</strong></div>
         <div class="tt-row"><span>WEB遷移</span><strong>${fmtInt(m.web)}</strong></div>
         <div class="tt-row"><span>電話問い合わせ</span><strong>${fmtInt(m.phone)}</strong></div>
         <div class="tt-row"><span>全社平均CVR</span><strong>${fmtPct(m.cvr, 2)}%</strong></div>
         ${storesByMonth && storesByMonth[ym] ? '<div style="margin-top:3px;font-size:9.5px;color:#93C5FD;">クリックでこの月を表示</div>' : ''}`
      );
    });
    hit.addEventListener('mouseleave', onLeave);
    hit.addEventListener('click', () => onSelectMonth(ym));
  });
}
