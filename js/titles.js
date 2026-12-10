// Movie & show lookup for the search box. Results come from IMDb's public
// search-suggestion feed (no key needed). Picking a title opens a sheet with
// links to IMDb, Rotten Tomatoes, JustWatch and any of your sites that has a
// search address.

const SUGGEST = 'https://v3.sg.media-imdb.com/suggestion/x/';
const TYPES = new Set(['feature', 'TV series', 'TV mini-series', 'TV movie', 'TV special', 'short', 'video']);

let controller = null;
const cache = new Map();

/**
 * @typedef {{ id: string, title: string, year?: number, type: string, cast?: string, poster?: string }} Title
 * @returns {Promise<Title[] | null>}  null if the lookup failed (offline, blocked)
 */
export async function searchTitles(query) {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  if (cache.has(q)) return cache.get(q);
  controller?.abort();
  controller = new AbortController();
  try {
    const res = await fetch(`${SUGGEST}${encodeURIComponent(q)}.json`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const titles = (data.d ?? [])
      .filter((r) => r.id?.startsWith('tt') && TYPES.has(r.q))
      .slice(0, 8)
      .map((r) => ({
        id: r.id,
        title: r.l,
        year: r.y,
        type: r.q === 'feature' ? 'Movie' : r.q,
        cast: r.s,
        // Ask IMDb's image CDN for a small poster instead of the full-size one.
        poster: r.i?.imageUrl?.replace(/\._V1_.*\.jpg$/, '._V1_QL75_UY360_.jpg'),
      }));
    cache.set(q, titles);
    return titles;
  } catch (err) {
    if (err.name === 'AbortError') return undefined;
    return null;
  }
}

/** Render the "Movies & Shows" row under the tile results. */
export function renderTitles(container, titles, query) {
  container.replaceChildren();
  if (!query || query.trim().length < 2) return;

  const h = document.createElement('h2');
  h.textContent = 'Movies & Shows';
  const row = document.createElement('div');
  row.className = 'title-row';

  if (titles === null) {
    // Lookup failed: still offer a plain IMDb search.
    row.append(linkCard(`Search IMDb for “${query.trim()}”`, `https://www.imdb.com/find/?q=${encodeURIComponent(query.trim())}`));
  } else if (titles.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'No movies or shows found.';
    row.append(p);
  } else {
    for (const t of titles) row.append(titleCard(t));
  }
  container.append(h, row);
}

function titleCard(t) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tile title-card';
  b.dataset.title = JSON.stringify(t);
  const poster = document.createElement('span');
  poster.className = 'poster';
  if (t.poster) {
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = t.poster;
    poster.append(img);
  } else {
    poster.textContent = t.title[0] ?? '?';
  }
  const name = document.createElement('span');
  name.className = 'tile-name';
  name.textContent = t.year ? `${t.title} (${t.year})` : t.title;
  b.append(poster, name);
  return b;
}

function linkCard(text, href) {
  const a = document.createElement('a');
  a.className = 'tile title-card link-only';
  a.href = href;
  a.rel = 'noreferrer';
  a.innerHTML = '<span class="poster">?</span><span class="tile-name"></span>';
  a.querySelector('.tile-name').textContent = text;
  return a;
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
    { label: 'Open IMDb', href: `https://www.imdb.com/title/${t.id}/` },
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
