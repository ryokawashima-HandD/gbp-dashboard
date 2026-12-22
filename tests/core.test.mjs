import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyStore,
  computeStoreStats,
  normalizeStoreRow,
  parseMonthlyTable,
  parseNullableNumber,
  parseStoreTable,
  serializeStoreCsv,
} from '../src/core.js';

test('判定ルール: 境界値を厳密に判定できる', () => {
  assert.equal(classifyStore(1000, 4.99), '要テコ入れ');
  assert.equal(classifyStore(1000, 5.0), '標準');
  assert.equal(classifyStore(999, 4.99), '要改善');
  assert.equal(classifyStore(1500, 7.99), '標準');
  assert.equal(classifyStore(1500, 8.0), '優秀店舗');
  assert.equal(classifyStore(500, 8.0), '優秀店舗');
  assert.equal(classifyStore(0, 0), '要改善');
});

test('数値パーサ: カンマ・全角・記号・エラー文字列を安全に処理できる', () => {
  assert.equal(parseNullableNumber('12,345'), 12345);
  assert.equal(parseNullableNumber('１，２３４'), 1234);
  assert.equal(parseNullableNumber('4.52%'), 4.52);
  assert.equal(parseNullableNumber(''), null);
  assert.equal(parseNullableNumber('#DIV/0!'), null);
  assert.equal(parseNullableNumber('N/A'), null);
});

test('normalizeStoreRow: 店舗コード欠損・0除算・総アクション欠損・小数CVRを安全に補正できる', () => {
  const zeroRow = normalizeStoreRow({ code: '', name: '新規店舗', views: 0, phone: 0, route: 0, web: 0 });
  assert.equal(zeroRow.code, '');
  assert.equal(zeroRow.cvr, 0);
  assert.equal(zeroRow.status, '要改善');

  const ratioRow = normalizeStoreRow({
    code: '014',
    name: '越谷店',
    views: '3,788',
    phone: '28',
    route: '53',
    web: '49',
    total: '',
    cvr: '0.0343',
  });
  assert.equal(ratioRow.total, 130);
  assert.equal(ratioRow.cvr, 3.43);
  assert.equal(ratioRow.status, '要テコ入れ');
});

test('CSV/TSVパーサ: BOM付きCSV・タブ区切り貼付・クオート付きカンマを読み取れる', () => {
  const csv = [
    '\uFEFF店舗コード,店舗名,閲覧数,電話,ルート検索,WEB,総アクション数,CVR,要テコ入れ判定',
    '014,"越谷, 本店","3,788",28,53,49,130,3.43%,⚠️ 要テコ入れ',
    ',水戸店,"3,120",25,48,42,,,',
  ].join('\n');
  const res = parseStoreTable(csv, '2026-11');
  assert.equal(res.ok, true);
  assert.equal(res.grouped['2026-11'].length, 2);
  assert.equal(res.grouped['2026-11'][0].code, '014');
  assert.equal(res.grouped['2026-11'][0].name, '越谷, 本店');
  assert.equal(res.grouped['2026-11'][0].route, 53);
  assert.equal(res.grouped['2026-11'][1].code, '');
  assert.equal(res.grouped['2026-11'][1].route, 48);
  assert.equal(res.grouped['2026-11'][1].total, 115);
  assert.equal(res.warnings.length, 1);

  const tsv = '年月\t閲覧数\t総アクション数\tルート検索\tWEB遷移\t電話問い合わせ\t全社平均CVR\n2026/11\t"53,750"\t"3,436"\t1414\t1262\t760\t6.39%';
  const mRes = parseMonthlyTable(tsv);
  assert.equal(mRes.ok, true);
  assert.equal(mRes.monthly[0].ym, '2026-11');
  assert.equal(mRes.monthly[0].route, 1414);
  assert.equal(mRes.monthly[0].cvr, 6.39);
});

test('課題店舗率計算とCSV往復変換が一致する', () => {
  const list = [
    normalizeStoreRow({ code: '014', name: '越谷店', views: 3788, phone: 28, route: 53, web: 49 }),
    normalizeStoreRow({ code: '001', name: '銀座本店', views: 4841, phone: 95, route: 176, web: 158 }),
    normalizeStoreRow({ code: '029', name: '松山店', views: 766, phone: 7, route: 14, web: 11 }),
    normalizeStoreRow({ code: '008', name: '横浜元町店', views: 2890, phone: 44, route: 81, web: 72 }),
  ];
  const stats = computeStoreStats(list);
  assert.equal(stats.alertCount, 1);
  assert.equal(stats.improveCount, 1);
  assert.equal(stats.issueRate, 50);

  const roundTrip = parseStoreTable(serializeStoreCsv(list), '2026-11');
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.grouped['2026-11'].length, 4);
  assert.equal(roundTrip.grouped['2026-11'][0].cvr, list[0].cvr);
});
