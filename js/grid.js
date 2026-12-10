// Renders the home screen: one section per category, a tile per site,
// and an "Add site" tile at the end.

import { renderIcon } from './icons.js?v=18';
import { appleLogo } from './applelogo.js?v=18';

const FAVOURITES = 'Top Shelf';

/**
 * Layout, like a TV home screen: favourites in a glass dock along the top,
 * everything else in a grid below. Categories become headed sections only
 * when "Show Categories" is on.
 * @param {HTMLElement} root
 * @param {import('./store.js?v=18').Site[]} sites
 * @param {string} query  current search text
 * @param {{ sort: import('./store.js?v=18').SortMode, showCategories: boolean,
 *           usage: Record<string, { count: number, last: number }> }} opts
 */
export function renderGrid(root, sites, query, { sort, showCategories, usage, readOnly, mine = [], linkFor = (s) => s.url, shelf }) {
  const q = query.trim().toLowerCase();
  // Top shelf: the ids this device chose, or the owner's favourites.
  const shelfIds = shelf ?? sites.filter((s) => s.favorite).map((s) => s.id);
  const onShelf = new Set(shelfIds);
  const byId = new Map([...sites.map((s) => [s.id, s]), ...mine.map((m) => [m.id, m])]);
  const match = (s) => !q || s.name.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q);
  const myVisible = mine.filter((m) => !onShelf.has(m.id) && match(m));
  const visible = sortSites(
    q ? sites.filter((s) => s.name.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q)) : sites,
    sort,
    usage,
  );
  const favourites = shelfIds.map((id) => byId.get(id)).filter((s) => s && match(s));
  const rest = visible.filter((s) => !onShelf.has(s.id));

  const frag = document.createDocumentFragment();

  if (favourites.length) {
    const dock = document.createElement('section');
    dock.className = 'dock';
    dock.setAttribute('aria-label', FAVOURITES);
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const s of favourites) {
      const isMine = s.id.startsWith('my-');
      grid.append(tile(isMine && s.kind === 'title' ? { ...s, url: linkFor(s) } : s, isMine));
    }
    dock.append(grid);
    frag.append(dock);
  }

  let mySection = null;
  let myFirst = false;
  // My Content: this visitor's own sites and shows, kept on their device.
  if (!q || myVisible.length) {
    const section = document.createElement('section');
    section.className = 'section mine';
    const h = document.createElement('h2');
    h.textContent = 'My Content';
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const item of myVisible) grid.append(tile(item.kind === 'title' ? { ...item, url: linkFor(item) } : item, true));
    if (!q) grid.append(addTile('add-mine', 'My Content'));
    section.append(h, grid);
    myFirst = myVisible.length > 0;
    mySection = section;
    if (myFirst) frag.append(section); // with content it leads; empty, it goes last
  }

  if (visible.length === 0 && myVisible.length === 0 && q && q.length < 2) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = `No sites match “${query.trim()}”.`;
    frag.append(empty);
  }

  // Sections: one unnamed section, or one per category. Section order follows
  // the custom order and never changes with sorting; only tiles inside move.
  const groups = new Map();
  if (showCategories) {
    for (const site of sites) {
      const key = site.category ?? '';
      if (rest.includes(site) && !groups.has(key)) groups.set(key, []);
    }
    for (const site of rest) groups.get(site.category ?? '').push(site);
    if (groups.has('') && groups.size > 1) {
      const none = groups.get('');
      groups.delete('');
      groups.set('More', none);
    }
  }
  if (groups.size === 0) groups.set('', rest);

  const entries = [...groups.entries()];
  entries.forEach(([category, list], index) => {
    const withAdd = index === entries.length - 1 && !readOnly && !q;
    if (!list.length && !withAdd) return;
    const section = document.createElement('section');
    section.className = 'section';
    if (category || (index === 0 && mySection)) {
      const h = document.createElement('h2');
      h.textContent = category || 'Sites';
      section.append(h);
    }
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const site of list) grid.append(tile(site));
    if (withAdd) grid.append(addTile('add', 'Add Site')); // Add tile goes last
    section.append(grid);
    frag.append(section);
  });

  if (mySection && !myFirst) frag.append(mySection);
  root.replaceChildren(frag);
}

/** Order within each section. "custom" keeps the order from Settings. */
function sortSites(list, sort, usage) {
  const out = [...list];
  const u = (id) => usage[id] ?? { count: 0, last: 0 };
  if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  if (sort === 'recent') out.sort((a, b) => u(b.id).last - u(a.id).last);
  if (sort === 'most') out.sort((a, b) => u(b.id).count - u(a.id).count || u(b.id).last - u(a.id).last);
  return out; // Array.prototype.sort is stable, so ties keep the custom order
}

function tile(site, mine = false) {
  // A real link, so middle-click / long-press / "open in new tab" still work.
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = site.url;
  a.dataset.id = site.id;
  if (mine) a.dataset.mine = '1';
  a.rel = 'noreferrer';
  a.title = new URL(site.url).hostname;

  const card = document.createElement('span');
  card.className = 'tile-card';
  card.style.setProperty('--tile-hue', String(hue(site.name)));
  if (site.picture) {
    card.append(pictureLogo(site.picture, () => { card.replaceChildren(textLogo({ text: site.name, font: 'system', size: 100, bg: '#1c1c1e', color: '#ffffff' })); }));
  } else if (site.logo) {
    card.append(textLogo(site.logo));
  } else if (site.kind === 'title') {
    artwork(card, site);
  } else {
    const icon = document.createElement('span');
    icon.className = 'tile-icon';
    card.append(icon);
    renderIcon(icon, site);
  }

  const name = document.createElement('span');
  name.className = 'tile-name';
  name.textContent = site.name;
  if (site.favorite) a.setAttribute('aria-label', `${site.name}, favourite`);

  a.append(card, name);
  return a;
}

/** An uploaded picture, filling the tile or centred on a colour. */
export function pictureLogo(picture, onError) {
  const span = document.createElement('span');
  span.className = `picture-logo ${picture.fit}`;
  span.style.setProperty('--logo-bg', picture.bg);
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  // A just-uploaded logo isn't on the site until GitHub Pages republishes
  // (a few minutes). Use this device's copy, then GitHub's raw file meanwhile.
  const sources = [recentUpload(picture.src), picture.src, rawUrl(picture.src)].filter(Boolean);
  let i = 0;
  img.onerror = () => {
    i += 1;
    if (i < sources.length) img.src = sources[i];
    else onError?.();
  };
  img.src = sources[0];
  span.append(img);
  return span;
}

/** A text logo with its own font, size and colours. Also used for the editor preview. */
export function textLogo(logo) {
  const span = document.createElement('span');
  span.className = `text-logo font-${logo.font}${logo.style === 'apple' ? ' apple' : ''}`;
  const word = document.createElement('span');
  word.className = 'logo-word';
  word.textContent = logo.text;
  span.append(word);
  if (logo.sub) {
    const sub = document.createElement('small');
    sub.textContent = logo.sub;
    span.append(sub);
  }
  span.style.setProperty('--logo-size', String(logo.size / 100));
  span.style.setProperty('--logo-bg', logo.bg);
  span.style.setProperty('--logo-color', logo.color);
  return span;
}

/**
 * Show/movie tile, landscape like the rest: the backdrop with the title, or
 * the poster beside the title on a blurred copy of itself, or a generated
 * Apple-style title card when there is no artwork.
 */
function artwork(card, item) {
  const { poster, backdrop } = item.art ?? {};
  const caption = item.year ? String(item.year) : undefined;
  const generated = () => card.replaceChildren(textLogo(appleLogo(item.name, { sub: caption })));
  const img = (src, cls, onError) => {
    const el = new Image();
    el.alt = '';
    el.className = cls;
    el.referrerPolicy = 'no-referrer';
    el.decoding = 'async';
    el.onerror = onError;
    el.src = src;
    return el;
  };
  const title = () => {
    const t = document.createElement('span');
    t.className = 'art-title';
    const strong = document.createElement('strong');
    strong.textContent = item.name;
    t.append(strong);
    if (item.year) {
      const small = document.createElement('small');
      small.textContent = String(item.year);
      t.append(small);
    }
    return t;
  };
  card.classList.add('art-card');
  if (backdrop) {
    card.classList.add('backdrop');
    card.append(img(backdrop, 'art-bg', () => { card.classList.remove('backdrop'); card.replaceChildren(); poster ? posterCard() : generated(); }), title());
    return;
  }
  if (poster) return posterCard();
  return generated();

  function posterCard() {
    card.classList.add('with-poster');
    card.append(img(poster, 'art-blur', () => {}), img(poster, 'art-poster', generated), title());
  }
}

function addTile(action, label) {
  const b = document.createElement('button');
  b.className = 'tile add-tile';
  b.type = 'button';
  b.dataset.action = action;
  b.innerHTML = '<span class="tile-card"><svg class="sym plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><span class="tile-name"></span>';
  b.querySelector('.tile-name').textContent = label;
  return b;
}

/** A stable hue per site, used for letter tiles when no icon loads. */
function hue(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

// ---- Recently uploaded pictures -----------------------------------------------------
const UPLOADS_KEY = 'homescreen.uploads.v1';

/** Remember an upload's image on this device for an hour, keyed by its site path. */
export function rememberUpload(src, dataUrl) {
  const now = Date.now();
  let map = {};
  try { map = JSON.parse(localStorage.getItem(UPLOADS_KEY) || '{}'); } catch { /* start fresh */ }
  for (const [k, v] of Object.entries(map)) if (now - v.t > 3_600_000) delete map[k];
  map[src] = { t: now, d: dataUrl };
  try { localStorage.setItem(UPLOADS_KEY, JSON.stringify(map)); } catch { /* storage full: skip */ }
}

function recentUpload(src) {
  try {
    const hit = JSON.parse(localStorage.getItem(UPLOADS_KEY) || '{}')[src];
    return hit && Date.now() - hit.t < 3_600_000 ? hit.d : null;
  } catch {
    return null;
  }
}

/** The same file straight from the public repo (owner.github.io/repo -> raw.githubusercontent.com). */
function rawUrl(src) {
  if (src.startsWith('data:')) return null;
  const owner = location.hostname.match(/^([\w-]+)\.github\.io$/)?.[1];
  const repo = location.pathname.split('/')[1];
  if (!owner || !repo) return null;
  return `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${src.split('?')[0]}`;
}
