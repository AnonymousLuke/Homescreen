// Renders the home screen: one section per category, a tile per site,
// and an "Add site" tile at the end.

import { renderIcon } from './icons.js';

const FAVOURITES = 'Favourites';

/**
 * Layout, like a TV home screen: favourites in a glass dock along the top,
 * everything else in a grid below. Categories become headed sections only
 * when "Show Categories" is on.
 * @param {HTMLElement} root
 * @param {import('./store.js').Site[]} sites
 * @param {string} query  current search text
 * @param {{ sort: import('./store.js').SortMode, showCategories: boolean,
 *           usage: Record<string, { count: number, last: number }> }} opts
 */
export function renderGrid(root, sites, query, { sort, showCategories, usage, readOnly, mine = [] }) {
  const q = query.trim().toLowerCase();
  const myVisible = q ? mine.filter((s) => s.name.toLowerCase().includes(q)) : mine;
  const visible = sortSites(
    q ? sites.filter((s) => s.name.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q)) : sites,
    sort,
    usage,
  );
  const favourites = visible.filter((s) => s.favorite);
  const rest = visible.filter((s) => !s.favorite);

  const frag = document.createDocumentFragment();

  if (favourites.length) {
    const dock = document.createElement('section');
    dock.className = 'dock';
    dock.setAttribute('aria-label', FAVOURITES);
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const site of favourites) grid.append(tile(site));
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
    for (const item of myVisible) grid.append(tile(item, true));
    if (!q) grid.append(addTile('add-mine', 'Add to My Content'));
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
      if (!site.favorite && rest.includes(site) && !groups.has(key)) groups.set(key, []);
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
  if (site.logo) {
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

/** A text logo with its own font, size and colours. Also used for the editor preview. */
export function textLogo(logo) {
  const span = document.createElement('span');
  span.className = `text-logo font-${logo.font}`;
  span.textContent = logo.text;
  span.style.setProperty('--logo-size', String(logo.size / 100));
  span.style.setProperty('--logo-bg', logo.bg);
  span.style.setProperty('--logo-color', logo.color);
  return span;
}

/** Show/movie tile: logo over backdrop, else poster, else the title as text. */
function artwork(card, item) {
  const art = item.art ?? {};
  card.classList.add('art-card');
  const fallback = () => card.replaceChildren(textLogo({ text: item.name, font: 'display', size: 100, bg: '#1c1c1e', color: '#ffffff' }));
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
  const bg = art.backdrop ?? art.poster;
  if (!bg && !art.logo) return fallback();
  if (bg) card.append(img(bg, 'art-bg', () => card.querySelector('.art-bg')?.remove()));
  if (art.logo) {
    card.append(img(art.logo, 'art-logo', () => {
      card.querySelector('.art-logo')?.remove();
      if (!card.querySelector('.art-bg')) fallback();
    }));
  } else if (!art.backdrop) {
    card.classList.add('poster-only');
  } else {
    const t = document.createElement('span');
    t.className = 'art-title';
    t.textContent = item.name;
    card.append(t);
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
