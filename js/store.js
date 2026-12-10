// Site list storage. The bundled sites.json is only the first-run default;
// after that the list lives in this browser's localStorage.

const KEY = 'homescreen.sites.v1';

/** @typedef {{ id: string, name: string, url: string, category?: string, icon?: string, favorite?: boolean }} Site */
/** @typedef {'custom' | 'name' | 'recent' | 'most'} SortMode */

const USAGE_KEY = 'homescreen.usage.v1';
const PREFS_KEY = 'homescreen.prefs.v1';

/** Load sites: saved copy first, bundled defaults otherwise. */
export async function loadSites() {
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try {
      return validate(JSON.parse(saved));
    } catch (err) {
      console.warn('Saved site list is unreadable, falling back to defaults', err);
    }
  }
  return loadDefaults();
}

export async function loadDefaults() {
  const res = await fetch('sites.json', { cache: 'no-cache' });
  return validate(await res.json());
}

/** @param {Site[]} sites */
export function saveSites(sites) {
  localStorage.setItem(KEY, JSON.stringify({ sites }));
}

export function clearSaved() {
  localStorage.removeItem(KEY);
}

/**
 * Build a new Site from form input. Throws an Error with a readable message.
 * @param {Site[]} existing
 * @param {{ name: string, url: string, category?: string }} input
 */
export function makeSite(existing, input) {
  const name = input.name.trim();
  if (!name) throw new Error('Please enter a name.');
  const url = normalizeUrl(input.url);
  const category = input.category?.trim() || undefined;

  // Readable, unique id derived from the name.
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
  let id = base;
  for (let n = 2; existing.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return { id, name, url, category };
}

/** Accept "example.com" as well as full URLs; only http(s) is allowed. */
export function normalizeUrl(raw) {
  let text = String(raw ?? '').trim();
  if (!text) throw new Error('Please enter an address.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('That address doesn\'t look right.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http and https addresses are supported.');
  }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') {
    throw new Error('That address doesn\'t look right.');
  }
  return url.href;
}

/** Check the shape of a parsed sites.json and drop anything unusable. */
export function validate(data) {
  if (!data || !Array.isArray(data.sites)) throw new Error('Expected { "sites": [ ... ] }');
  const seen = new Set();
  const sites = [];
  for (const raw of data.sites) {
    if (!raw || typeof raw.name !== 'string' || typeof raw.url !== 'string') continue;
    let url;
    try { url = normalizeUrl(raw.url); } catch { continue; }
    let id = typeof raw.id === 'string' && raw.id ? raw.id : raw.name.toLowerCase().replace(/\W+/g, '-');
    while (seen.has(id)) id += '-x';
    seen.add(id);
    sites.push({
      id,
      name: raw.name,
      url,
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : undefined,
      icon: typeof raw.icon === 'string' && raw.icon ? raw.icon : undefined,
      favorite: raw.favorite === true || undefined,
      searchUrl: isSearchUrl(raw.searchUrl) ? raw.searchUrl : undefined,
      logo: cleanLogo(raw.logo),
      picture: cleanPicture(raw.picture),
    });
  }
  return sites;
}

// ---- Usage and preferences (for sorting) -----------------------------------

/** @returns {Record<string, { count: number, last: number }>} */
export function getUsage() {
  try { return JSON.parse(localStorage.getItem(USAGE_KEY) || '{}'); } catch { return {}; }
}

export function recordOpen(id) {
  const usage = getUsage();
  const u = usage[id] ?? { count: 0, last: 0 };
  usage[id] = { count: u.count + 1, last: Date.now() };
  localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
}

/** A search address: http(s) with {query} where the search text goes. */
export function isSearchUrl(value) {
  return typeof value === 'string' && /^https?:\/\//.test(value) && value.includes('{query}');
}

/** @returns {{ sort: SortMode, showCategories: boolean, searchSite: string }} */
export function getPrefs() {
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { /* defaults */ }
  return {
    sort: ['custom', 'name', 'recent', 'most'].includes(prefs.sort) ? prefs.sort : 'custom',
    showCategories: prefs.showCategories === true,
    searchSite: typeof prefs.searchSite === 'string' ? prefs.searchSite : '',
    wallpaper: cleanWallpaper(prefs.wallpaper),
    shelf: Array.isArray(prefs.shelf) ? prefs.shelf.filter((x) => typeof x === 'string').slice(0, 6) : undefined,
  };
}

export function setPrefs(prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ...getPrefs(), ...prefs }));
}

/**
 * Turn pasted text into sites. One site per line, any of:
 *   https://example.com
 *   Example | https://example.com | Category
 *   [Example](https://example.com)
 * Returns the new sites and the lines that couldn't be read.
 * @param {Site[]} existing
 * @param {string} text
 * @param {string} [category]  used when a line doesn't give one
 */
export function parsePasted(existing, text, category) {
  const added = [];
  const skipped = [];
  const known = new Set(existing.map((s) => s.url));
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*•]\s*/, '');
    if (!line) continue;
    let name = '';
    let url = '';
    let cat = category;
    const md = line.match(/^\[([^\]]+)\]\((\S+?)\)/);
    if (md) {
      [, name, url] = md;
    } else if (line.includes('|')) {
      [name, url, cat = category] = line.split('|').map((p) => p.trim());
    } else {
      url = line.split(/\s+/)[0];
    }
    try {
      const href = normalizeUrl(url);
      if (known.has(href)) continue; // already on the home screen
      if (!name) name = nameFromUrl(href);
      const site = makeSite([...existing, ...added], { name, url: href, category: cat });
      added.push(site);
      known.add(href);
    } catch {
      skipped.push(line);
    }
  }
  return { added, skipped };
}

/** "www.example-site.com" -> "Example-site" */
function nameFromUrl(href) {
  const host = new URL(href).hostname.replace(/^www\./, '');
  const label = host.split('.')[0] || host;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// ---- Custom text logos -----------------------------------------------------------

export const FONTS = {
  system: 'Bold',
  rounded: 'Rounded',
  serif: 'Serif',
  elegant: 'Elegant',
  condensed: 'Condensed',
  display: 'Poster',
  script: 'Script',
  mono: 'Typewriter',
};
const COLOR = /^#[0-9a-f]{6}$/i;

/** @typedef {{ text: string, font: string, size: number, bg: string, color: string }} Logo */
export function cleanLogo(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string' || !raw.text.trim()) return undefined;
  const size = Number(raw.size);
  return {
    text: raw.text.trim().slice(0, 40),
    font: raw.font in FONTS ? raw.font : 'system',
    size: Number.isFinite(size) ? Math.min(200, Math.max(40, Math.round(size))) : 100,
    bg: COLOR.test(raw.bg) ? raw.bg : '#1c1c1e',
    color: COLOR.test(raw.color) ? raw.color : '#ffffff',
    style: raw.style === 'apple' ? 'apple' : undefined,
    sub: typeof raw.sub === 'string' && raw.sub.trim() ? raw.sub.trim().slice(0, 30) : undefined,
  };
}

// ---- My Content: each visitor's own sites and shows (this device only) -----------

const MINE_KEY = 'homescreen.mine.v1';
const httpsUrl = (v) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : undefined);

/** @typedef {Site & { kind: 'site' | 'title', imdb?: string, tvmaze?: number, year?: number,
 *   art?: { logo?: string, backdrop?: string, poster?: string } }} MyItem */
export function loadMine() {
  try {
    const raw = JSON.parse(localStorage.getItem(MINE_KEY) || '[]');
    const base = validate({ sites: raw });
    return base.map((item, i) => {
      const r = raw.find((x) => x.id === item.id) ?? raw[i] ?? {};
      const art = r.art && typeof r.art === 'object'
        ? { logo: httpsUrl(r.art.logo), backdrop: httpsUrl(r.art.backdrop), poster: httpsUrl(r.art.poster) } : undefined;
      return {
        ...item,
        kind: r.kind === 'title' ? 'title' : 'site',
        imdb: typeof r.imdb === 'string' && /^tt\d+$/.test(r.imdb) ? r.imdb : undefined,
        tvmaze: Number.isInteger(r.tvmaze) ? r.tvmaze : undefined,
        year: Number.isInteger(r.year) ? r.year : undefined,
        auto: r.auto === true || undefined,
        art,
      };
    });
  } catch {
    return [];
  }
}

export function saveMine(list) {
  localStorage.setItem(MINE_KEY, JSON.stringify(list));
}

// ---- Top shelf: which tiles sit in the glass bar, chosen per device ----------------
const SHELF_KEY = 'homescreen.shelf.v1';

/** @returns {string[] | undefined}  undefined = use the owner's favourites */
export function getShelf() {
  try {
    const v = JSON.parse(localStorage.getItem(SHELF_KEY) || 'null');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined;
  } catch {
    return undefined;
  }
}

export function setShelf(ids) {
  if (ids) localStorage.setItem(SHELF_KEY, JSON.stringify(ids));
  else localStorage.removeItem(SHELF_KEY);
}

/** The owner's wallpaper for everyone: a photo in the repo, or a built-in one. */
function cleanWallpaper(w) {
  if (!w || typeof w !== 'object') return undefined;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Math.min(80, Math.max(0, Number(v))) : d);
  const src = typeof w.src === 'string' && /^wallpaper\.jpg(\?v=\w+)?$/.test(w.src) ? w.src : undefined;
  const preset = typeof w.preset === 'string' && /^\w+$/.test(w.preset) ? w.preset : undefined;
  if (!src && !preset) return undefined;
  return { src, preset, blur: num(w.blur, 40), dim: num(w.dim, 25) };
}

/** An uploaded picture logo: a file in the repo (shared) or a data URL (My Content). */
export function cleanPicture(p) {
  if (!p || typeof p !== 'object' || typeof p.src !== 'string') return undefined;
  const ok = /^logos\/[\w-]+\.(png|jpg)(\?v=\w+)?$/.test(p.src) || /^data:image\/(png|jpeg|webp);base64,/.test(p.src);
  if (!ok) return undefined;
  return {
    src: p.src,
    fit: p.fit === 'contain' ? 'contain' : 'cover',
    bg: /^#[0-9a-f]{6}$/i.test(p.bg) ? p.bg : '#ffffff',
  };
}
