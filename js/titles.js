// Movie & show lookup for the search box. Results come from IMDb's public
// search-suggestion feed (no key needed). Picking a title opens a sheet with
// links to IMDb, Rotten Tomatoes, JustWatch and any of your sites that has a
// search address.

const IMDB = 'https://v3.sg.media-imdb.com/suggestion/x/';
const TVMAZE = 'https://api.tvmaze.com/search/shows?q=';
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const TYPES = new Set(['feature', 'TV series', 'TV mini-series', 'TV movie', 'TV special', 'short', 'video']);

let controller = null;
const cache = new Map();

/**
 * Look up movies and shows. Tries IMDb's suggestion feed first (best data,
 * posters). If a browser or network blocks it, falls back to TVmaze (shows)
 * plus Wikidata (films and series), both of which allow browser requests.
 * @typedef {{ id?: string, title: string, year?: number, type: string, cast?: string, poster?: string }} Title
 * @returns {Promise<Title[] | null | undefined>}  null = every source failed, undefined = superseded
 */
export async function searchTitles(query) {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  if (cache.has(q)) return cache.get(q);
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const errors = {};
  const attempt = (name, fn) => fn(q, signal).catch((err) => {
    if (signal.aborted) throw err;
    errors[name] = err.message || err.name || 'failed';
    return null;
  });
  try {
    // Fall back when IMDb is blocked or returns nothing usable.
    let titles = await attempt('IMDb', fromImdb);
    if (!titles?.length) {
      const [shows, films] = await Promise.all([attempt('TVmaze', fromTvmaze), attempt('Wikidata', fromWikidata)]);
      titles = merge(films ?? [], shows ?? []);
    }
    lastErrors = errors;
    if (titles.length) cache.set(q, titles);
    return titles;
  } catch {
    return undefined; // superseded by newer typing
  }
}

/** Why the last lookup came back empty, per source (shown in the dropdown). */
let lastErrors = {};
export const lookupErrors = () => lastErrors;

/** fetch + JSON with its own timeout (no AbortSignal.any, which older iOS lacks). */
async function getJson(url, signal, ms = 6000) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err.name === 'AbortError') throw new Error('timed out');
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

const QID = { movie: 'feature', tvSeries: 'TV series', tvMiniSeries: 'TV mini-series', tvMovie: 'TV movie', tvSpecial: 'TV special', short: 'short', video: 'video' };

async function fromImdb(q, signal) {
  const data = await getJson(`${IMDB}${encodeURIComponent(q)}.json`, signal);
  return (data.d ?? [])
    .map((r) => ({ ...r, q: r.q ?? QID[r.qid] }))
    .filter((r) => r.id?.startsWith('tt') && (TYPES.has(r.q) || !r.q))
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      title: r.l,
      year: r.y,
      type: r.q === 'feature' || !r.q ? 'Movie' : r.q,
      cast: r.s,
      // Ask IMDb's image CDN for a small poster instead of the full-size one.
      poster: r.i?.imageUrl?.replace(/\._V1_.*\.jpg$/, '._V1_QL75_UY240_.jpg'),
    }));
}

async function fromTvmaze(q, signal) {
  const data = await getJson(`${TVMAZE}${encodeURIComponent(q)}`, signal);
  return data.slice(0, 5).map(({ show }) => ({
    id: show.externals?.imdb || undefined,
    title: show.name,
    year: show.premiered ? Number(show.premiered.slice(0, 4)) : undefined,
    type: 'TV series',
    tvmaze: show.id,
    poster: show.image?.medium?.replace('http:', 'https:'),
  }));
}

async function fromWikidata(q, signal) {
  const params = new URLSearchParams({
    action: 'wbsearchentities', search: q, language: 'en', uselang: 'en',
    type: 'item', limit: '20', format: 'json', origin: '*',
  });
  const data = await getJson(`${WIKIDATA}?${params}`, signal);
  const hits = (data.search ?? [])
    .filter((r) => /\b(film|movie|television series|TV series|miniseries|sitcom|anime)\b/i.test(r.description ?? ''))
    .slice(0, 6);
  if (!hits.length) return [];
  // One more request for the IMDb ids (property P345).
  const ids = new URLSearchParams({ action: 'wbgetentities', ids: hits.map((h) => h.id).join('|'), props: 'claims', format: 'json', origin: '*' });
  const entities = (await getJson(`${WIKIDATA}?${ids}`, signal).catch(() => ({}))).entities ?? {};
  return hits.map((h) => {
    const year = h.description.match(/\b(18|19|20)\d{2}\b/)?.[0];
    return {
      id: entities[h.id]?.claims?.P345?.[0]?.mainsnak?.datavalue?.value,
      title: h.label,
      year: year ? Number(year) : undefined,
      type: /film|movie/i.test(h.description) ? 'Movie' : 'TV series',
      cast: h.description,
    };
  });
}

/** Combine sources, dropping duplicates (same IMDb id or same title + year). */
function merge(...lists) {
  const seen = new Set();
  const out = [];
  for (const t of lists.flat()) {
    const key = t.id || `${t.title.toLowerCase()}|${t.year ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.slice(0, 8);
}

/** Fill the dropdown under the search box. */
export function renderSuggestions(list, titles, query) {
  list.replaceChildren();
  const q = query.trim();
  if (q.length < 2) {
    list.hidden = true;
    return;
  }
  // First row: search for exactly what was typed (same as pressing Enter).
  const row = document.createElement('div');
  row.className = 'suggest-row';
  const exact = document.createElement('button');
  exact.type = 'button';
  exact.className = 'suggest-item search-row';
  exact.dataset.query = q;
  exact.innerHTML = '<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="suggest-text"><strong></strong></span>';
  exact.querySelector('strong').textContent = `Search “${q}”`;
  row.append(exact);
  list.append(row);
  if (titles === null || titles.length === 0) {
    const a = document.createElement('a');
    a.className = 'suggest-item plain';
    a.href = `https://www.imdb.com/find/?q=${encodeURIComponent(q)}`;
    a.rel = 'noreferrer';
    a.textContent = `No titles found. Search IMDb for “${q}”`;
    list.append(a);
    const why = Object.entries(lastErrors).map(([k, v]) => `${k}: ${v}`).join(' · ');
    if (why) {
      const p = document.createElement('p');
      p.className = 'suggest-why';
      p.textContent = `Couldn’t reach ${why}`;
      list.append(p);
    }
  } else {
    for (const t of titles) list.append(suggestion(t));
  }
  list.hidden = false;
}

function suggestion(t) {
  const row = document.createElement('div');
  row.className = 'suggest-row';
  row.setAttribute('role', 'option');

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'suggest-item';
  open.dataset.title = JSON.stringify(t);
  const poster = document.createElement('span');
  poster.className = 'mini-poster';
  if (t.poster) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = t.poster;
    poster.append(img);
  }
  const text = document.createElement('span');
  text.className = 'suggest-text';
  const name = document.createElement('strong');
  name.textContent = t.title;
  const meta = document.createElement('small');
  meta.textContent = [t.type, t.year].filter(Boolean).join(' · ');
  text.append(name, meta);
  open.append(poster, text);

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'suggest-more';
  more.dataset.more = open.dataset.title;
  more.setAttribute('aria-label', `More options for ${t.title}`);
  more.innerHTML = '<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>';

  row.append(open, more);
  return row;
}

/** Links for a picked title, best first. */
export function titleLinks(t, sites, defaultSiteId) {
  const q = encodeURIComponent(t.title);
  const country = (navigator.language.split('-')[1] || navigator.language || 'us').toLowerCase();
  const links = [];
  for (const s of sites) {
    if (!s.searchUrl) continue;
    links.push({ label: `Search on ${s.name}`, href: s.searchUrl.replace('{query}', q), primary: s.id === defaultSiteId });
  }
  links.push(
    { label: 'Where to Watch', href: `https://www.justwatch.com/${country}/search?q=${q}` },
    { label: 'Open IMDb', href: t.id ? `https://www.imdb.com/title/${t.id}/` : `https://www.imdb.com/find/?q=${q}` },
    { label: 'Open Rotten Tomatoes', href: `https://www.rottentomatoes.com/search?search=${q}` },
  );
  // The default site comes first; without one, "Where to Watch" leads.
  links.sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
  if (!links.some((l) => l.primary)) links.find((l) => l.label === 'Where to Watch').primary = true;
  return links;
}

/** Known search addresses, suggested when you pick a site in Settings. */
export function suggestSearchUrl(siteUrl) {
  const host = new URL(siteUrl).hostname.replace(/^www\./, '');
  const known = {
    'youtube.com': 'https://www.youtube.com/results?search_query={query}',
    'archive.org': 'https://archive.org/search?query={query}',
    'arte.tv': 'https://www.arte.tv/de/search/?q={query}',
    'ardmediathek.de': 'https://www.ardmediathek.de/suche/{query}',
    'zdf.de': 'https://www.zdf.de/suche?q={query}',
    'vimeo.com': 'https://vimeo.com/search?q={query}',
    'twitch.tv': 'https://www.twitch.tv/search?term={query}',
    'pbs.org': 'https://www.pbs.org/search/?q={query}',
    'kanopy.com': 'https://www.kanopy.com/search?query={query}',
    'plex.tv': 'https://watch.plex.tv/search?q={query}',
    'netflix.com': 'https://www.netflix.com/search?q={query}',
    'primevideo.com': 'https://www.primevideo.com/search/ref=atv_nb_sug?phrase={query}',
    'disneyplus.com': 'https://www.disneyplus.com/search?q={query}',
  };
  return known[host] ?? '';
}

// ---- Artwork for My Content tiles ------------------------------------------------
// Best: a transparent title logo (TVmaze "typography" for shows, Wikidata's
// logo image P154 for films) over a backdrop. Otherwise the poster.

/** @returns {Promise<{ logo?: string, backdrop?: string, poster?: string }>} */
export async function fetchArtwork(t) {
  const art = { poster: t.poster };
  const jobs = [];
  if (t.id) {
    jobs.push(getJson(`https://api.tvmaze.com/lookup/shows?imdb=${t.id}`).then((show) => tvmazeImages(show.id, art)).catch(() => {}));
    jobs.push(wikidataLogo(t.id).then((logo) => { if (logo) art.logo ??= logo; }).catch(() => {}));
  } else if (t.tvmaze) {
    jobs.push(tvmazeImages(t.tvmaze, art).catch(() => {}));
  }
  await Promise.all(jobs);
  for (const k of Object.keys(art)) if (!art[k]) delete art[k];
  return art;
}

async function tvmazeImages(id, art) {
  const images = await getJson(`https://api.tvmaze.com/shows/${id}/images`);
  const pick = (type) => {
    const list = images.filter((i) => i.type === type);
    const best = list.find((i) => i.main) ?? list[0];
    const r = best?.resolutions;
    return (r?.medium ?? r?.original)?.url?.replace('http:', 'https:');
  };
  art.logo = pick('typography') ?? art.logo;
  art.backdrop = pick('background') ?? pick('banner');
  art.poster ??= pick('poster');
}

async function wikidataLogo(imdbId) {
  const params = new URLSearchParams({ action: 'query', list: 'search', srsearch: `haswbstatement:P345=${imdbId}`, format: 'json', origin: '*' });
  const hit = (await getJson(`${WIKIDATA}?${params}`)).query?.search?.[0]?.title;
  if (!hit) return undefined;
  const ent = new URLSearchParams({ action: 'wbgetentities', ids: hit, props: 'claims', format: 'json', origin: '*' });
  const claims = (await getJson(`${WIKIDATA}?${ent}`)).entities?.[hit]?.claims ?? {};
  const file = claims.P154?.[0]?.mainsnak?.datavalue?.value;
  return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640` : undefined;
}
