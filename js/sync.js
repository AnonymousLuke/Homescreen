// Sync the site list through a private GitHub repo, so it is the same on
// every device. Only someone with your access key can read or change it.
// The key stays in this browser's localStorage and is only sent to
// api.github.com.

const KEY = 'homescreen.sync.v1';
const API = 'https://api.github.com';
const PATH = 'sites.json';

/** @returns {{ repo: string, token: string, lastSync?: number } | null} */
export function getSyncConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c?.repo && c?.token ? c : null;
  } catch {
    return null;
  }
}

function saveConfig(c) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c));
  else localStorage.removeItem(KEY);
}

export function disconnect() {
  saveConfig(null);
}

async function api(config, method, body, sha, path = PATH) {
  const res = await fetch(`${API}/repos/${config.repo}/contents/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body ? JSON.stringify({ ...body, ...(sha ? { sha } : {}) }) : undefined,
  });
  if (res.status === 401) throw new Error('The access key was refused. It may have expired.');
  if (res.status === 403) throw new Error('The access key isn’t allowed to change this repo. Give it “Contents: Read and write”.');
  return res;
}

// UTF-8 safe base64 (site names can have accents or emoji).
const toB64 = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const fromB64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

let lastSha = null;

/**
 * Fetch the synced data. Returns null if the repo has no sites.json yet.
 * @returns {Promise<{ sites: unknown[], prefs?: object } | null>}
 */
export async function pull(config = getSyncConfig()) {
  if (!config) return null;
  const res = await api(config, 'GET');
  if (res.status === 404) {
    lastSha = null;
    // 404 also means "repo not found or no access"; tell those apart.
    const repo = await fetch(`${API}/repos/${config.repo}`, { headers: { Authorization: `Bearer ${config.token}` } });
    if (!repo.ok) throw new Error(`Can’t find ${config.repo}. Check the name and that the key covers this repo.`);
    return null;
  }
  if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
  const file = await res.json();
  lastSha = file.sha;
  saveConfig({ ...config, lastSync: Date.now() });
  return JSON.parse(fromB64(file.content));
}

/** Write the data. On a conflict (changed elsewhere) the newest write wins. */
export async function push(data, config = getSyncConfig()) {
  if (!config) return;
  const body = { message: 'Update sites from HomeScreen', content: toB64(JSON.stringify(data, null, 2) + '\n') };
  let res = await api(config, 'PUT', body, lastSha);
  if (res.status === 409 || res.status === 422) {
    // Our copy was out of date: get the current version id and write again.
    const head = await api(config, 'GET');
    lastSha = head.ok ? (await head.json()).sha : null;
    res = await api(config, 'PUT', body, lastSha);
  }
  if (!res.ok) throw new Error(`Saving to GitHub failed (${res.status}).`);
  lastSha = (await res.json()).content.sha;
  saveConfig({ ...config, lastSync: Date.now() });
}

/** Check a repo + key and save them. Returns the remote data (or null if empty). */
export async function connect(repo, token) {
  const config = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token: token.trim() };
  if (!/^[\w.-]+\/[\w.-]+$/.test(config.repo)) throw new Error('Enter the repo as owner/name.');
  if (!config.token) throw new Error('Paste your access key.');
  const data = await pull(config);
  saveConfig({ ...config, lastSync: Date.now() });
  return data;
}

// ---- Debounced saving ---------------------------------------------------------
let timer;
let onStatus = () => {};

/** @param {(state: 'saving' | 'saved' | 'error', message?: string) => void} fn */
export function onSyncStatus(fn) {
  onStatus = fn;
}

/** Save shortly after the last change, so a burst of edits is one commit. */
export function schedulePush(getData) {
  if (!getSyncConfig()) return;
  clearTimeout(timer);
  onStatus('saving');
  timer = setTimeout(async () => {
    try {
      await push(getData());
      onStatus('saved');
    } catch (err) {
      onStatus('error', err.message);
    }
  }, 1200);
}

/** Upload a binary file (base64) to the repo, replacing any existing copy. */
export async function putFile(path, base64, message, config = getSyncConfig()) {
  if (!config) throw new Error('Unlock editing on this device first.');
  const head = await api(config, 'GET', undefined, undefined, path);
  const sha = head.ok ? (await head.json()).sha : undefined;
  const res = await api(config, 'PUT', { message, content: base64 }, sha, path);
  if (!res.ok) throw new Error(`Uploading to GitHub failed (${res.status}).`);
}
