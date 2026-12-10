// HomeScreen entry point: wires up the grid, search, keyboard/D-pad,
// dialogs and the clock.

import { loadSites, saveSites, recordOpen, getUsage, getPrefs, loadMine, saveMine, getShelf, setShelf } from './store.js?v=18';
import { renderGrid } from './grid.js?v=18';
import { moveFocus, directionFor } from './nav.js?v=18';
import { setupDialogs } from './dialogs.js?v=18';
import { applyWallpaper } from './wallpaper.js?v=18';
import { searchTitles, renderSuggestions, titleLinks } from './titles.js?v=18';
import { getSyncConfig, pull, push, connect, disconnect, schedulePush, onSyncStatus } from './sync.js?v=18';
import { validate, setPrefs } from './store.js?v=18';

const root = document.getElementById('grid-root');
const search = /** @type {HTMLInputElement} */ (document.getElementById('search'));
const LAST_FOCUS = 'homescreen.last-focus';

/** @type {import('./store.js?v=18').Site[]} */
let sites = [];
/** This visitor's own tiles (My Content), on this device only. */
let mine = loadMine();

const app = {
  getSites: () => sites,
  getMine: () => mine,
  setMine(next, focusId) {
    mine = next;
    saveMine(mine);
    render(focusId);
  },
  toggleFavourite: (id) => toggleFavourite(id),
  shelfIds,
  setShelf(ids) {
    setShelf(ids);
    render();
  },
  /** Owner: the top shelf everyone gets until they choose their own. */
  publishShelf(ids) {
    setPrefs({ shelf: ids });
    setShelf(null); // this device follows the published one
    app.refresh();
  },
  hasOwnShelf: () => !!getShelf(),
  setSites(next, focusId) {
    if (!isOwner()) return; // visitors can't change the published list
    sites = next;
    saveSites(sites);
    render(focusId);
    schedulePush(syncData);
  },
  refresh() {
    render();
    schedulePush(syncData); // sort / category settings are synced too
  },
  async syncNow() {
    const data = await pull();
    if (data) applyRemote(data);
    else await push(syncData()); // empty repo: this device's list becomes the shared one
  },
  async connectSync(repo, token) {
    const data = await connect(repo, token);
    if (data) applyRemote(data);
    else await push(syncData());
    updateMode();
    render();
  },
  disconnectSync() {
    disconnect();
    location.reload(); // back to the read-only published list
  },
  isOwner: () => isOwner(),
  onSyncStatus,
};

function syncData() {
  return { sites, prefs: getPrefs() };
}

/** Replace the local list with the synced one. */
function applyRemote(data) {
  try {
    sites = validate(data);
  } catch (err) {
    console.warn('Synced sites.json is unreadable; keeping the local list', err);
    return;
  }
  if (data.prefs) setPrefs(data.prefs);
  applyWallpaper();
  saveSites(sites);
  render();
}

/** Owner = this device has the access key. Everyone else gets a read-only view. */
function isOwner() {
  return !!getSyncConfig();
}

function updateMode() {
  document.body.classList.toggle('viewer', !isOwner());
}

/** Visitors: load the list as published on the site (read-only). */
async function loadPublished() {
  try {
    const res = await fetch('sites.json', { cache: 'no-cache' });
    const data = await res.json();
    sites = validate(data);
    if (data.prefs) { setPrefs(data.prefs); applyWallpaper(); }
  } catch (err) {
    console.warn('Could not load the published list', err);
  }
}

async function pullQuietly() {
  if (!isOwner()) {
    await loadPublished();
    render();
    return;
  }
  try {
    const data = await pull();
    if (data) applyRemote(data);
  } catch (err) {
    console.warn('Sync failed; using the copy on this device', err);
  }
}
const dialogs = setupDialogs(app);

function tiles() {
  return /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.tile')]);
}

const suggest = document.getElementById('suggest');
let titleTimer;

function render(focusId) {
  const activeId = focusId ?? document.activeElement?.dataset?.id;
  renderGrid(root, sites, search.value, { ...getPrefs(), usage: getUsage(), readOnly: !isOwner(), mine, linkFor, shelf: shelfIds() });
  placeShelf();
  document.body.classList.toggle('searching', search.value.trim().length > 0);
  updateVeil();
  if (activeId) root.querySelector(`.tile[data-id="${CSS.escape(activeId)}"]`)?.focus();
}

// ---- Opening a site ---------------------------------------------------------
// Sites open in the same tab. In Brave kiosk/app mode there is no browser UI,
// so the site fills the screen; Alt+Left (or the phone's back gesture)
// returns here.
root.addEventListener('click', (e) => {
  const el = e.target instanceof Element ? e.target.closest('.tile') : null;
  if (!el) return;
  if (el.dataset.action === 'add') {
    dialogs.openAdd({ target: 'shared' });
    return;
  }
  if (el.dataset.action === 'add-mine') {
    dialogs.openMine();
    return;
  }
  if (el.dataset.title) {
    dialogs.openTitle(JSON.parse(el.dataset.title));
    return;
  }
  if (el.dataset.id) {
    sessionStorage.setItem(LAST_FOCUS, el.dataset.id);
    recordOpen(el.dataset.id);
  }
});

// ---- Favourites ---------------------------------------------------------------
// Right-click, the remote's Menu key (ContextMenu) or Shift+F10 toggles a
// favourite. On phones, use the star in Settings (iOS has no long-press event).
root.addEventListener('contextmenu', (e) => {
  const el = e.target instanceof Element ? e.target.closest('.tile[data-id]') : null;
  if (!el) return;
  e.preventDefault();
  toggleShelf(el.dataset.id);
});

/** The top shelf on this device: its own choice, or the owner's favourites. */
function shelfIds() {
  return getShelf() ?? getPrefs().shelf ?? sites.filter((s) => s.favorite).map((s) => s.id);
}

function toggleShelf(id) {
  const ids = shelfIds();
  const name = [...sites, ...mine].find((s) => s.id === id)?.name ?? 'Tile';
  const on = ids.includes(id);
  setShelf(on ? ids.filter((x) => x !== id) : [...ids, id]);
  render(id);
  toast(on ? `Removed ${name} from the Top Shelf` : `Added ${name} to the Top Shelf`);
}

// ---- Top shelf placement ---------------------------------------------------------
// As on a TV, the shelf sits at the bottom of the first screen over a sharp
// wallpaper, with the next row just peeking in below it.
function placeShelf() {
  const dock = root.querySelector('.dock');
  const searching = search.value.trim().length > 0;
  if (!dock || searching) {
    root.style.removeProperty('padding-top');
    return;
  }
  const peek = Math.min(window.innerHeight * 0.1, 110);
  const top = window.innerHeight - dock.offsetHeight - peek;
  root.style.paddingTop = `${Math.max(120, Math.round(top))}px`;
}
window.addEventListener('resize', () => { placeShelf(); updateVeil(); });

export function toggleFavourite(id) {
  const site = sites.find((s) => s.id === id);
  if (!site) return;
  app.setSites(sites.map((s) => (s.id === id ? { ...s, favorite: !s.favorite || undefined } : s)), id);
  toast(site.favorite ? `Removed ${site.name} from Favourites` : `Added ${site.name} to Favourites`);
}

const toastEl = document.getElementById('toast');
let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2200);
}

// ---- Search ------------------------------------------------------------------
search.addEventListener('input', () => {
  render();
  // Look up movies & shows shortly after typing stops.
  clearTimeout(titleTimer);
  const q = search.value;
  if (q.trim().length < 2) { renderSuggestions(suggest, [], q); return; }
  titleTimer = setTimeout(async () => {
    const titles = await searchTitles(q);
    if (titles !== undefined && search.value === q) renderSuggestions(suggest, titles, q);
  }, 300);
});

// ---- Movie & show dropdown -----------------------------------------------------
// Picking a title opens it right away on your "Open With" site (Settings →
// Title Search), or on JustWatch if none is set. The ⋯ button shows all options.
/** Where a My Content show opens: its own link, or the Open With site. */
function linkFor(item) {
  if (!item.auto) return item.url;
  return titleLinks({ title: item.name, id: item.imdb }, sites, getPrefs().searchSite)[0].href;
}

function openTitle(t) {
  const [first] = titleLinks(t, sites, getPrefs().searchSite);
  location.href = first.href;
}

suggest.addEventListener('click', (e) => {
  const el = e.target instanceof Element ? e.target.closest('button') : null;
  if (!el) return;
  if (el.dataset.query) openTitle({ title: el.dataset.query });
  else if (el.dataset.more) dialogs.openTitle(JSON.parse(el.dataset.more));
  else if (el.dataset.title) openTitle(JSON.parse(el.dataset.title));
});

suggest.addEventListener('keydown', (e) => {
  const items = [...suggest.querySelectorAll('.suggest-item')];
  const current = /** @type {HTMLElement} */ (document.activeElement);
  const row = items.indexOf(current.closest('.suggest-row')?.querySelector('.suggest-item') ?? current);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = row + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) search.focus();
    else items[Math.min(next, items.length - 1)]?.focus();
  } else if (e.key === 'ArrowRight' && current.classList.contains('suggest-item')) {
    e.preventDefault();
    current.parentElement.querySelector('.suggest-more')?.focus();
  } else if (e.key === 'ArrowLeft' && current.classList.contains('suggest-more')) {
    e.preventDefault();
    current.parentElement.querySelector('.suggest-item')?.focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    suggest.hidden = true;
    search.focus();
  }
  e.stopPropagation(); // keep the grid's D-pad handling out of the dropdown
});

// Close the dropdown when focus or a tap goes elsewhere.
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest?.('.search-wrap')) suggest.hidden = true;
});
search.addEventListener('focus', () => {
  if (suggest.childElementCount && search.value.trim().length >= 2) suggest.hidden = false;
});
search.addEventListener('focus', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    if (search.value) {
      search.value = '';
      renderSuggestions(suggest, [], '');
      render();
    } else {
      tiles()[0]?.focus();
    }
  } else if (e.key === 'ArrowDown' && !suggest.hidden && suggest.querySelector('.suggest-item')) {
    e.preventDefault();
    suggest.querySelector('.suggest-item').focus();
  } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
    e.preventDefault();
    suggest.hidden = true;
    const first = tiles()[0];
    const q = search.value.trim();
    if (e.key === 'Enter' && first && !first.dataset.action && q) first.click();
    // No tile matched: search for exactly what was typed on the Open With site.
    else if (e.key === 'Enter' && q.length >= 2) openTitle({ title: q });
    else first?.focus();
  }
});

// ---- Keyboard / D-pad --------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (dialogs.isOpen() || e.target === search) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const dir = directionFor(e.key);
  if (dir) {
    e.preventDefault();
    const items = tiles();
    const current = /** @type {HTMLElement} */ (document.activeElement);
    const moved = moveFocus(items, items.includes(current) ? current : null, dir);
    // Up from the top row goes to the search box.
    if (!moved && dir === 'up') search.focus();
    return;
  }

  if (e.key === ' ' && document.activeElement?.matches('a.tile')) {
    e.preventDefault(); // Space selects, like Enter (links don't do this natively)
    /** @type {HTMLElement} */ (document.activeElement).click();
    return;
  }

  if (e.key === 'Escape' && search.value) {
    search.value = '';
    render();
    return;
  }

  // Typing anywhere starts a search.
  if (e.key.length === 1 && e.key !== ' ') {
    search.focus(); // the character lands in the search box
  }
});

document.getElementById('settings-btn').addEventListener('click', () => dialogs.openSettings());

// ---- Parallax ---------------------------------------------------------------
// The focused tile tilts toward the pointer, like a TV home screen. Only for
// mouse/trackpad; remotes and touch get the plain lift.
if (matchMedia('(hover: hover) and (pointer: fine)').matches
    && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  root.addEventListener('pointermove', (e) => {
    const tile = e.target instanceof Element ? e.target.closest('.tile') : null;
    if (!tile) return;
    const r = tile.getBoundingClientRect();
    tile.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    tile.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  });
  root.addEventListener('pointerout', (e) => {
    const tile = e.target instanceof Element ? e.target.closest('.tile') : null;
    if (tile && !tile.contains(/** @type {Node} */ (e.relatedTarget))) {
      tile.style.removeProperty('--px');
      tile.style.removeProperty('--py');
    }
  });
}

// ---- Clock --------------------------------------------------------------------
const clock = document.getElementById('clock');
const fmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
function tick() {
  const now = new Date();
  clock.textContent = fmt.format(now);
  clock.dateTime = now.toISOString();
  setTimeout(tick, 60_000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
}
tick();

// ---- Wallpaper veil ----------------------------------------------------------
// The wallpaper is sharp behind the top row and blurs as you move down into
// the grid. --veil goes from 0 to 1 over the first 40% of a screen of scrolling.
// Moving focus below the top row blurs it fully, as on a TV.
function updateVeil() {
  const inGrid = root.contains(document.activeElement) && !document.activeElement.closest('.dock');
  const dock = root.querySelector('.dock');
  const range = dock ? Math.max(120, dock.offsetTop * 0.6) : window.innerHeight * 0.4;
  const scrolled = Math.min(1, window.scrollY / range);
  const searching = document.body.classList.contains('searching');
  const t = searching || (inGrid && root.querySelector('.dock')) ? 1 : scrolled;
  document.documentElement.style.setProperty('--veil', t.toFixed(3));
}
window.addEventListener('scroll', updateVeil, { passive: true });
document.addEventListener('focusin', (e) => {
  // On the shelf the page stays at the top, so the wallpaper shows in full.
  if (e.target instanceof Element && e.target.closest('.dock') && window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  updateVeil();
});
updateVeil();
applyWallpaper();

// ---- Updates -------------------------------------------------------------------
// GitHub Pages lets browsers keep files for 10 minutes, and Brave on iPhone has
// no service worker to refresh them. So ask for the current version (never
// cached) and, if this page is older, reload it from a fresh address.
const VERSION = 18;
async function checkForUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    const { v } = await res.json();
    const url = new URL(location.href);
    if (v > VERSION && url.searchParams.get('v') !== String(v)) {
      url.searchParams.set('v', String(v));
      location.replace(url.href);
    }
  } catch { /* offline: keep this version */ }
}
checkForUpdate();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });

// ---- Start -------------------------------------------------------------------
async function start() {
  updateMode();
  if (isOwner()) {
    try {
      sites = await loadSites(); // this device's copy shows instantly
    } catch (err) {
      console.error(err);
      sites = [];
    }
  } else {
    await loadPublished();
  }
  // On touch screens a focus ring on load just looks like a stuck selection.
  const remote = matchMedia('(hover: hover)').matches;
  render(remote ? sessionStorage.getItem(LAST_FOCUS) ?? undefined : undefined);
  if (remote && !root.contains(document.activeElement)) tiles()[0]?.focus();
  // Owner: then fetch the latest from GitHub.
  if (isOwner()) await pullQuietly();
}
start();

// Coming back to the tab after a while: pick up edits made on other devices.
document.addEventListener('visibilitychange', () => {
  const c = getSyncConfig();
  if (document.visibilityState === 'visible' && (!c || Date.now() - (c.lastSync ?? 0) > 30_000)) pullQuietly();
});

// Coming back with the Back button can restore a cached page: refocus the last tile.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) render(sessionStorage.getItem(LAST_FOCUS) ?? undefined);
});

// Offline support + installability. Needs https or localhost.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker not registered', err));
}
