/**
 * GitHubデータ連携モジュール
 * 1. 同一オリジン（GitHub Pages の ./data/ 配下）からの自動読込
 * 2. 任意のGitHubリポジトリ（Private含む）からのREST API読込
 * 3. Fine-grained PAT を用いたブラウザからの直接コミット（PUT /contents）
 *
 * ※ PATはコードやリポジトリには絶対に保存せず、既定で sessionStorage のみに保持します。
 */
import { DATA_PATHS, STORAGE_KEYS } from './config.js';
import {
  normalizeYearMonth,
  parseMonthlyTable,
  parseStoreTable,
  serializeMonthlyCsv,
  serializeStoreCsv,
  summarizeMonthFromStores,
} from './core.js';

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64Utf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function cleanRepoPath(p) {
  return String(p || 'data')
    .trim()
    .replace(/^\/+|\/+$/g, '');
}

export function loadGitHubConfig() {
  let cfg = { owner: '', repo: '', branch: 'main', basePath: 'data' };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.github);
    if (raw) cfg = { ...cfg, ...JSON.parse(raw) };
  } catch (_) {}

  // GitHub Pages URL (<owner>.github.io/<repo>/) からの自動推定
  if (!cfg.owner && typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname || '';
    if (host.endsWith('.github.io')) {
      cfg.owner = host.replace(/\.github\.io$/, '');
      const segs = window.location.pathname.split('/').filter(Boolean);
      if (segs.length > 0 && !cfg.repo) {
        cfg.repo = segs[0];
      }
    }
  }
  return cfg;
}

export function saveGitHubConfig(cfg) {
  try {
    localStorage.setItem(
      STORAGE_KEYS.github,
      JSON.stringify({
        owner: String(cfg.owner || '').trim(),
        repo: String(cfg.repo || '').trim(),
        branch: String(cfg.branch || 'main').trim() || 'main',
        basePath: cleanRepoPath(cfg.basePath),
      })
    );
  } catch (_) {}
}

export function getSessionToken() {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.githubTokenSession) || '';
  } catch (_) {
    return '';
  }
}

export function setSessionToken(token) {
  try {
    if (token) sessionStorage.setItem(STORAGE_KEYS.githubTokenSession, token.trim());
    else sessionStorage.removeItem(STORAGE_KEYS.githubTokenSession);
  } catch (_) {}
}

/**
 * GitHub Pages 上の ./data/ から最新データを自動読込
 */
export async function loadFromStaticDataFolder() {
  const manifestRes = await fetch(DATA_PATHS.manifest, { cache: 'no-store' });
  if (!manifestRes.ok) {
    throw new Error(`manifest.json の取得に失敗 (${manifestRes.status})`);
  }
  const manifest = await manifestRes.json();
  const months = Array.isArray(manifest.months)
    ? manifest.months.map(normalizeYearMonth).filter(Boolean).sort()
    : [];

  const storesByMonth = {};
  await Promise.all(
    months.map(async (ym) => {
      const r = await fetch(DATA_PATHS.storeCsv(ym), { cache: 'no-store' });
      if (!r.ok) return;
      const txt = await r.text();
      const parsed = parseStoreTable(txt, ym);
      if (parsed.ok && parsed.grouped[ym]) {
        storesByMonth[ym] = parsed.grouped[ym];
      }
    })
  );

  let monthly = [];
  const monthlyRes = await fetch(DATA_PATHS.monthly, { cache: 'no-store' });
  if (monthlyRes.ok) {
    const parsedM = parseMonthlyTable(await monthlyRes.text());
    if (parsedM.ok) monthly = parsedM.monthly;
  }
  if (!monthly.length) {
    monthly = Object.keys(storesByMonth)
      .sort()
      .map((ym) => summarizeMonthFromStores(ym, storesByMonth[ym]));
  }

  let notes = null;
  try {
    const notesRes = await fetch(DATA_PATHS.notes, { cache: 'no-store' });
    if (notesRes.ok) notes = await notesRes.json();
  } catch (_) {}

  if (!monthly.length && !Object.keys(storesByMonth).length) {
    throw new Error('有効なデータファイルが見つかりませんでした。');
  }

  return {
    data: {
      source: 'github-pages',
      updatedAt: manifest.updatedAt || '',
      storesByMonth,
      monthly,
    },
    notes,
  };
}

function buildApiHeaders(token, raw = false) {
  const headers = {
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function formatApiError(status, detail) {
  if (status === 401) return '認証に失敗しました（PATの有効期限や入力ミスを確認してください）。';
  if (status === 403) return 'アクセス権限が不足しています（Fine-grained PATで Contents の権限を確認してください）。';
  if (status === 404) return 'リポジトリまたは対象ファイルが見つかりません（オーナー名・リポジトリ名・ブランチ名・Private権限を確認してください）。';
  if (status === 409) return '他の更新と競合しました。最新データを再読み込みしてから再実行してください。';
  return `GitHub APIエラー (HTTP ${status}): ${detail || ''}`;
}

async function fetchRepoFileText({ owner, repo, branch, path, token }) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: buildApiHeaders(token, false), cache: 'no-store' });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(formatApiError(res.status, errText.slice(0, 120)));
  }
  const json = await res.json();
  return decodeBase64Utf8(json.content);
}

async function getRepoFileSha({ owner, repo, branch, path, token }) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: buildApiHeaders(token, false), cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(formatApiError(res.status, errText.slice(0, 120)));
  }
  const json = await res.json();
  return json.sha || null;
}

async function putRepoFileText({ owner, repo, branch, path, content, message, token }) {
  const sha = await getRepoFileSha({ owner, repo, branch, path, token });
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
  const body = {
    message,
    branch,
    content: encodeUtf8Base64(content),
  };
  if (sha) body.sha = sha;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      ...buildApiHeaders(token, false),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(formatApiError(res.status, errText.slice(0, 140)));
  }
  return res.json();
}

/**
 * 任意のGitHubリポジトリから最新データを取得（Private対応）
 */
export async function loadFromGitHubRepo({ owner, repo, branch = 'main', basePath = 'data', token = '' }) {
  if (!owner || !repo) throw new Error('オーナー名とリポジトリ名を入力してください。');
  const root = cleanRepoPath(basePath);
  const manifestText = await fetchRepoFileText({ owner, repo, branch, path: `${root}/manifest.json`, token });
  const manifest = JSON.parse(manifestText);
  const months = Array.isArray(manifest.months)
    ? manifest.months.map(normalizeYearMonth).filter(Boolean).sort()
    : [];

  const storesByMonth = {};
  for (const ym of months) {
    try {
      const txt = await fetchRepoFileText({ owner, repo, branch, path: `${root}/stores/${ym}.csv`, token });
      const parsed = parseStoreTable(txt, ym);
      if (parsed.ok && parsed.grouped[ym]) {
        storesByMonth[ym] = parsed.grouped[ym];
      }
    } catch (_) {}
  }

  let monthly = [];
  try {
    const monthlyText = await fetchRepoFileText({ owner, repo, branch, path: `${root}/monthly.csv`, token });
    const parsedM = parseMonthlyTable(monthlyText);
    if (parsedM.ok) monthly = parsedM.monthly;
  } catch (_) {}
  if (!monthly.length) {
    monthly = Object.keys(storesByMonth)
      .sort()
      .map((ym) => summarizeMonthFromStores(ym, storesByMonth[ym]));
  }

  let notes = null;
  try {
    const notesText = await fetchRepoFileText({ owner, repo, branch, path: `${root}/notes.json`, token });
    notes = JSON.parse(notesText);
  } catch (_) {}

  return {
    data: {
      source: 'github-api',
      repoLabel: `${owner}/${repo}`,
      updatedAt: manifest.updatedAt || '',
      storesByMonth,
      monthly,
    },
    notes,
  };
}

/**
 * 現在の月次店舗データ・月次サマリ・考察メモ・manifest.json をGitHubリポジトリへ保存
 */
export async function commitMonthToGitHub({
  owner,
  repo,
  branch = 'main',
  basePath = 'data',
  token,
  ym,
  stores,
  monthly,
  allMonths,
  notes,
}) {
  if (!owner || !repo) throw new Error('オーナー名とリポジトリ名を入力してください。');
  if (!token) throw new Error('GitHub保存には Fine-grained PAT（Contents: Read and write）が必要です。');
  const root = cleanRepoPath(basePath);
  const normYm = normalizeYearMonth(ym);
  const sortedMonths = Array.from(new Set([...allMonths, normYm])).sort();

  const committedFiles = [];
  if (stores && stores.length > 0) {
    const storePath = `${root}/stores/${normYm}.csv`;
    await putRepoFileText({
      owner,
      repo,
      branch,
      path: storePath,
      content: serializeStoreCsv(stores, { includeBom: true }),
      message: `data: ${normYm} 店舗別集計を更新 (${stores.length}店舗)`,
      token,
    });
    committedFiles.push(storePath);
  }

  const monthlyPath = `${root}/monthly.csv`;
  await putRepoFileText({
    owner,
    repo,
    branch,
    path: monthlyPath,
    content: serializeMonthlyCsv(monthly, { includeBom: true }),
    message: `data: 月別推移サマリを更新 (${normYm})`,
    token,
  });
  committedFiles.push(monthlyPath);

  const notesPath = `${root}/notes.json`;
  await putRepoFileText({
    owner,
    repo,
    branch,
    path: notesPath,
    content: JSON.stringify(notes, null, 2) + '\n',
    message: `data: 考察・次月アクションを更新 (${normYm})`,
    token,
  });
  committedFiles.push(notesPath);

  const manifestPath = `${root}/manifest.json`;
  const manifest = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString().slice(0, 10),
    latestMonth: sortedMonths[sortedMonths.length - 1] || normYm,
    months: sortedMonths,
  };
  await putRepoFileText({
    owner,
    repo,
    branch,
    path: manifestPath,
    content: JSON.stringify(manifest, null, 2) + '\n',
    message: `data: manifest.json を更新 (${normYm})`,
    token,
  });
  committedFiles.push(manifestPath);

  return { committedFiles, manifest };
}

export function buildGitHubUploadUrl({ owner, repo, branch = 'main', basePath = 'data' }) {
  if (!owner || !repo) return '';
  const root = cleanRepoPath(basePath);
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/upload/${encodeURIComponent(branch)}/${root}/stores`;
}
