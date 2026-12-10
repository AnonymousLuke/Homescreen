// "Add site" and "Settings" dialogs. Both use native <dialog>, so Escape
// closes them and focus is trapped inside while open.

import { PRESETS, getWallpaperPrefs, setWallpaperPrefs, listPhotos, addPhoto, deletePhoto, applyWallpaper } from './wallpaper.js';
import { getSyncConfig } from './sync.js';
import { titleLinks, suggestSearchUrl } from './titles.js';
import { makeSite, validate, loadDefaults, clearSaved, parsePasted, getPrefs, setPrefs, isSearchUrl } from './store.js';

/**
 * @param {{ getSites: () => import('./store.js').Site[],
 *           setSites: (sites: import('./store.js').Site[], focusId?: string) => void }} app
 */
export function setupDialogs(app) {
  const addDialog = /** @type {HTMLDialogElement} */ (document.getElementById('add-dialog'));
  const addForm = /** @type {HTMLFormElement} */ (document.getElementById('add-form'));
  const addError = document.getElementById('add-error');
  const settings = /** @type {HTMLDialogElement} */ (document.getElementById('settings-dialog'));
  const siteList = document.getElementById('site-list');
  const settingsError = document.getElementById('settings-error');
  const importFile = /** @type {HTMLInputElement} */ (document.getElementById('import-file'));
  const pasteDialog = /** @type {HTMLDialogElement} */ (document.getElementById('paste-dialog'));
  const pasteForm = /** @type {HTMLFormElement} */ (document.getElementById('paste-form'));
  const pasteError = document.getElementById('paste-error');
  const sortControl = document.getElementById('sort-control');

  const titleDialog = /** @type {HTMLDialogElement} */ (document.getElementById('title-dialog'));

  for (const d of [addDialog, settings, pasteDialog, titleDialog]) {
    d.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('[data-close]')) d.close();
      if (e.target === d) d.close(); // click on backdrop
    });
    d.addEventListener('keydown', dpadInDialog);
  }

  // ---- Add site -----------------------------------------------------------
  function fillCategories() {
    const cats = [...new Set(app.getSites().map((s) => s.category).filter(Boolean))];
    document.getElementById('category-list').replaceChildren(
      ...cats.map((c) => Object.assign(document.createElement('option'), { value: c })),
    );
  }

  function openAdd() {
    addForm.reset();
    addError.hidden = true;
    fillCategories();
    addDialog.showModal();
  }

  // ---- Paste sites (bulk add) ----------------------------------------------
  document.getElementById('paste-btn').addEventListener('click', () => {
    pasteForm.reset();
    pasteError.hidden = true;
    fillCategories();
    pasteDialog.showModal();
  });

  pasteForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(pasteForm);
    const sites = app.getSites();
    const { added, skipped } = parsePasted(sites, String(data.get('text') ?? ''),
      String(data.get('category') ?? '').trim() || undefined);
    if (added.length === 0) {
      pasteError.textContent = skipped.length
        ? `Couldn’t read: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '…' : ''}`
        : 'Those sites are already on your home screen.';
      pasteError.hidden = false;
      return;
    }
    pasteDialog.close();
    app.setSites([...sites, ...added]);
    renderSiteList();
    if (skipped.length) {
      settingsError.textContent = `Added ${added.length}. Couldn’t read ${skipped.length} line${skipped.length > 1 ? 's' : ''}.`;
      settingsError.hidden = false;
    }
  });

  // ---- Movie / show sheet ---------------------------------------------------------
  function openTitle(t) {
    document.getElementById('title-name').textContent = t.title;
    document.getElementById('title-meta').textContent = [t.type, t.year, t.cast].filter(Boolean).join(' · ');
    const poster = /** @type {HTMLImageElement} */ (document.getElementById('title-poster'));
    poster.hidden = !t.poster;
    if (t.poster) poster.src = t.poster;
    const links = titleLinks(t, app.getSites(), getPrefs().searchSite);
    const box = document.getElementById('title-links');
    box.replaceChildren(...links.map((l) => {
      const a = document.createElement('a');
      a.className = `row action${l.primary ? ' primary-action' : ''}`;
      a.href = l.href;
      a.rel = 'noreferrer';
      a.textContent = l.label;
      return a;
    }));
    titleDialog.showModal();
    box.querySelector('a')?.focus(); // Enter on the remote opens the first choice
  }

  // ---- Title search settings ------------------------------------------------------
  const searchSite = /** @type {HTMLSelectElement} */ (document.getElementById('search-site'));
  const searchUrl = /** @type {HTMLInputElement} */ (document.getElementById('search-url'));
  const searchUrlRow = document.getElementById('search-url-row');
  const searchError = document.getElementById('search-error');

  function renderSearchSettings() {
    const sites = app.getSites();
    const { searchSite: current } = getPrefs();
    searchSite.replaceChildren(
      Object.assign(document.createElement('option'), { value: '', textContent: 'Where to Watch (JustWatch)' }),
      ...sites.map((s) => Object.assign(document.createElement('option'), { value: s.id, textContent: s.name })),
    );
    searchSite.value = sites.some((s) => s.id === current) ? current : '';
    const site = sites.find((s) => s.id === searchSite.value);
    searchUrlRow.hidden = !site;
    searchUrl.value = site ? site.searchUrl ?? suggestSearchUrl(site.url) : '';
    searchError.hidden = true;
  }

  function saveSearchUrl() {
    const site = app.getSites().find((s) => s.id === searchSite.value);
    if (!site) return;
    const value = searchUrl.value.trim();
    if (value && !isSearchUrl(value)) {
      searchError.textContent = 'The address must start with https:// and contain {query}.';
      searchError.hidden = false;
      return;
    }
    searchError.hidden = true;
    if ((site.searchUrl ?? '') === value) return;
    app.setSites(app.getSites().map((s) => (s.id === site.id ? { ...s, searchUrl: value || undefined } : s)));
  }

  searchSite.addEventListener('change', () => {
    setPrefs({ searchSite: searchSite.value });
    renderSearchSettings();
    saveSearchUrl(); // keeps a suggested address so it works right away
    app.refresh();
  });
  searchUrl.addEventListener('change', saveSearchUrl);

  // ---- Sync ---------------------------------------------------------------------
  const syncForm = /** @type {HTMLFormElement} */ (document.getElementById('sync-form'));
  const syncConnected = document.getElementById('sync-connected');
  const syncStatus = document.getElementById('sync-status');
  const syncError = document.getElementById('sync-error');
  let syncState = '';

  function renderSync() {
    const c = getSyncConfig();
    syncConnected.hidden = !c;
    syncForm.hidden = !!c;
    if (!c) {
      // On GitHub Pages the repo can be read from the address: owner.github.io/repo/
      const repoInput = syncForm.elements.namedItem('repo');
      const m = location.hostname.match(/^([\w-]+)\.github\.io$/);
      const repoName = location.pathname.split('/')[1];
      if (m && repoName && !repoInput.value) repoInput.value = `${m[1]}/${repoName}`;
      return;
    }
    document.getElementById('sync-repo').textContent = c.repo;
    syncStatus.textContent = syncState === 'saving' ? 'Saving…'
      : c.lastSync ? `Synced ${ago(c.lastSync)}` : 'Connected';
  }

  app.onSyncStatus((state, message) => {
    syncState = state;
    if (state === 'error') showSyncError(message);
    else if (state === 'saved') syncError.hidden = true;
    if (settings.open) renderSync();
  });

  function showSyncError(message) {
    syncError.textContent = message;
    syncError.hidden = false;
  }

  async function runSync(button, label, task) {
    syncError.hidden = true;
    button.disabled = true;
    const original = button.textContent;
    button.textContent = label;
    try {
      await task();
      renderSiteList();
      renderSort();
    } catch (err) {
      showSyncError(err.message);
    } finally {
      button.disabled = false;
      button.textContent = original;
      renderSync();
    }
  }

  syncForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(syncForm);
    const button = syncForm.querySelector('button[type=submit]');
    runSync(button, 'Connecting…', async () => {
      await app.connectSync(String(data.get('repo') ?? ''), String(data.get('token') ?? ''));
      syncForm.reset();
      renderSiteList();
      renderSort();
      showCats.checked = getPrefs().showCategories;
    });
  });

  const syncNowBtn = document.getElementById('sync-now');
  syncNowBtn.addEventListener('click', () => runSync(syncNowBtn, 'Syncing…', () => app.syncNow()));

  wireConfirm(document.getElementById('sync-disconnect'), () => {
    app.disconnectSync();
    renderSync();
  });

  // ---- Wallpaper --------------------------------------------------------------
  const picker = document.getElementById('wall-picker');
  const blur = /** @type {HTMLInputElement} */ (document.getElementById('wall-blur'));
  const dim = /** @type {HTMLInputElement} */ (document.getElementById('wall-dim'));
  const wallFile = /** @type {HTMLInputElement} */ (document.getElementById('wall-file'));
  const wallDelete = document.getElementById('wall-delete-btn');
  const wallError = document.getElementById('wall-error');
  const thumbUrls = [];

  async function renderWallpapers() {
    const prefs = getWallpaperPrefs();
    blur.value = String(prefs.blur);
    dim.value = String(prefs.dim);
    thumbUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const photos = await listPhotos().catch(() => []);
    const options = [
      ...photos.map((p) => {
        const url = URL.createObjectURL(p.blob);
        thumbUrls.push(url);
        return { id: p.id, label: 'Your photo', bg: `center / cover url("${url}")` };
      }),
      ...Object.entries(PRESETS).map(([key, bg]) => ({ id: `preset:${key}`, label: key[0].toUpperCase() + key.slice(1), bg })),
    ];
    picker.replaceChildren(...options.map((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'wall-thumb';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(o.id === prefs.id));
      b.setAttribute('aria-label', o.label);
      b.title = o.label;
      b.style.background = o.bg;
      b.addEventListener('click', () => {
        setWallpaperPrefs({ id: o.id });
        applyWallpaper();
        renderWallpapers();
      });
      return b;
    }));
    wallDelete.hidden = !prefs.id.startsWith('photo:');
  }

  for (const input of [blur, dim]) {
    input.addEventListener('input', () => {
      setWallpaperPrefs({ blur: Number(blur.value), dim: Number(dim.value) });
      applyWallpaper();
    });
  }

  document.getElementById('wall-upload-btn').addEventListener('click', () => wallFile.click());
  wallFile.addEventListener('change', async () => {
    const file = wallFile.files?.[0];
    wallFile.value = '';
    if (!file) return;
    wallError.hidden = true;
    try {
      const id = await addPhoto(file);
      setWallpaperPrefs({ id });
      await applyWallpaper();
      renderWallpapers();
    } catch (err) {
      wallError.textContent = err.message;
      wallError.hidden = false;
    }
  });

  wireConfirm(wallDelete, async () => {
    const { id } = getWallpaperPrefs();
    if (!id.startsWith('photo:')) return;
    await deletePhoto(id);
    const photos = await listPhotos().catch(() => []);
    setWallpaperPrefs({ id: photos[0]?.id ?? 'preset:dusk' });
    await applyWallpaper();
    renderWallpapers();
  });

  // ---- Show categories --------------------------------------------------------
  const showCats = /** @type {HTMLInputElement} */ (document.getElementById('show-categories'));
  showCats.addEventListener('change', () => {
    setPrefs({ showCategories: showCats.checked });
    app.refresh();
  });

  // ---- Sort -----------------------------------------------------------------
  function renderSort() {
    const { sort } = getPrefs();
    for (const b of sortControl.querySelectorAll('button')) {
      b.setAttribute('aria-checked', String(b.dataset.sort === sort));
    }
  }
  sortControl.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-sort]') : null;
    if (!b) return;
    setPrefs({ sort: b.dataset.sort });
    renderSort();
    app.refresh();
  });

  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(addForm);
    try {
      const sites = app.getSites();
      const site = makeSite(sites, {
        name: String(data.get('name') ?? ''),
        url: String(data.get('url') ?? ''),
        category: String(data.get('category') ?? ''),
      });
      addDialog.close(); // close first, so focus can move to the new tile
      app.setSites([...sites, site], site.id);
    } catch (err) {
      addError.textContent = err.message;
      addError.hidden = false;
    }
  });

  // ---- Settings -----------------------------------------------------------
  function openSettings() {
    settingsError.hidden = true;
    renderSort();
    renderSearchSettings();
    renderSync();
    syncError.hidden = true;
    showCats.checked = getPrefs().showCategories;
    renderWallpapers();
    renderSiteList();
    settings.showModal();
  }

  function renderSiteList() {
    const sites = app.getSites();
    siteList.replaceChildren(...sites.map((site, i) => {
      const li = document.createElement('li');
      li.className = 'row';
      const label = document.createElement('div');
      label.className = 'site-label';
      label.innerHTML = '<strong></strong><small></small>';
      label.querySelector('strong').textContent = site.name;
      label.querySelector('small').textContent = `${site.category ? site.category + ' · ' : ''}${new URL(site.url).hostname}`;
      const star = button(site.favorite ? STAR_FILLED : STAR,
        site.favorite ? `Remove ${site.name} from Favourites` : `Add ${site.name} to Favourites`, false, () => {
          app.toggleFavourite(site.id);
          renderSiteList();
          siteList.children[i]?.querySelector('button')?.focus();
        });
      star.classList.add('star');
      star.setAttribute('aria-pressed', String(!!site.favorite));
      li.append(star, label,
        button(CHEVRON_UP, `Move ${site.name} Up`, i === 0, () => move(i, -1)),
        button(CHEVRON_DOWN, `Move ${site.name} Down`, i === sites.length - 1, () => move(i, 1)),
        confirmButton('Remove', `Remove ${site.name}`, () => {
          app.setSites(sites.filter((s) => s.id !== site.id));
          renderSiteList();
        }),
      );
      return li;
    }));
  }

  function move(i, delta) {
    const sites = [...app.getSites()];
    const [site] = sites.splice(i, 1);
    sites.splice(i + delta, 0, site);
    app.setSites(sites);
    renderSiteList();
    // Keep focus on the same arrow so repeated presses keep moving the site.
    const row = siteList.children[i + delta];
    row?.querySelectorAll('button')[delta < 0 ? 0 : 1]?.focus();
  }

  document.getElementById('export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ sites: app.getSites() }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'sites.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  document.getElementById('import-btn').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', async () => {
    const file = importFile.files?.[0];
    importFile.value = '';
    if (!file) return;
    try {
      const sites = validate(JSON.parse(await file.text()));
      if (sites.length === 0) throw new Error('No usable sites in that file.');
      app.setSites(sites);
      renderSiteList();
    } catch (err) {
      settingsError.textContent = `Import failed: ${err.message}`;
      settingsError.hidden = false;
    }
  });

  wireConfirm(document.getElementById('reset-btn'), async () => {
    clearSaved();
    app.setSites(await loadDefaults());
    clearSaved(); // stay on "defaults" until the user changes something
    renderSiteList();
  });

  return { openAdd, openSettings, openTitle, isOpen: () => addDialog.open || settings.open || pasteDialog.open || titleDialog.open };
}

const sym = (d) => `<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const CHEVRON_UP = sym('m6 15 6-6 6 6');
const CHEVRON_DOWN = sym('m6 9 6 6 6-6');
const STAR_PATH = 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z';
const STAR = sym(STAR_PATH);
const STAR_FILLED = `<svg class="sym filled" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`;

function button(svg, label, disabled, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-btn small';
  b.innerHTML = svg;
  b.setAttribute('aria-label', label);
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function confirmButton(text, label, onConfirm) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'text-btn destructive';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  b.dataset.confirm = 'Confirm';
  wireConfirm(b, onConfirm);
  return b;
}

/** Two-step button: first press asks, second press within 3s acts. */
function wireConfirm(b, onConfirm) {
  const original = b.textContent;
  let timer;
  b.addEventListener('click', () => {
    if (b.classList.contains('confirming')) {
      clearTimeout(timer);
      b.classList.remove('confirming');
      b.textContent = original;
      onConfirm();
      return;
    }
    b.classList.add('confirming');
    b.textContent = b.dataset.confirm || 'Sure?';
    timer = setTimeout(() => {
      b.classList.remove('confirming');
      b.textContent = original;
    }, 3000);
  });
}

/** Up/Down move between controls inside a dialog, so a remote can reach everything. */
function dpadInDialog(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const t = e.target;
  if (t instanceof HTMLTextAreaElement) return; // arrows move the caret there
  if (t instanceof HTMLInputElement && t.list && t.value) return; // let datalist suggestions work
  const dialog = e.currentTarget;
  const items = [...dialog.querySelectorAll('input:not([type=file]), select, button:not(:disabled), a.row')]
    .filter((el) => el.offsetParent !== null);
  const i = items.indexOf(document.activeElement);
  const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

function ago(time) {
  const s = Math.round((Date.now() - time) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(time).toLocaleDateString();
}
