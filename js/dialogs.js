// "Add site" and "Settings" dialogs. Both use native <dialog>, so Escape
// closes them and focus is trapped inside while open.

import { PRESETS, getWallpaperPrefs, setWallpaperPrefs, listPhotos, addPhoto, deletePhoto, applyWallpaper, publishedBackground, published, photoBase64 } from './wallpaper.js?v=19';
import { putFile } from './sync.js?v=19';
import { getSyncConfig } from './sync.js?v=19';
import { titleLinks, suggestSearchUrl, searchTitles, fetchArtwork } from './titles.js?v=19';
import { textLogo, pictureLogo, rememberUpload } from './grid.js?v=19';
import { appleLogo } from './applelogo.js?v=19';
import { makeSite, validate, loadDefaults, clearSaved, parsePasted, getPrefs, setPrefs, isSearchUrl, normalizeUrl, cleanLogo, FONTS } from './store.js?v=19';

/**
 * @param {{ getSites: () => import('./store.js?v=19').Site[],
 *           setSites: (sites: import('./store.js?v=19').Site[], focusId?: string) => void }} app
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
  const mineDialog = /** @type {HTMLDialogElement} */ (document.getElementById('mine-dialog'));
  const shelfDialog = /** @type {HTMLDialogElement} */ (document.getElementById('shelf-dialog'));

  for (const d of [addDialog, settings, pasteDialog, titleDialog, mineDialog, shelfDialog]) {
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

  // ---- Add / edit a tile (shared list or My Content) ---------------------------
  const kindControl = document.getElementById('kind-control');
  const logoOn = /** @type {HTMLInputElement} */ (document.getElementById('logo-on'));
  const logoFields = document.getElementById('logo-fields');
  const logoPreview = document.getElementById('logo-preview');
  const field = (name) => /** @type {HTMLInputElement} */ (addForm.elements.namedItem(name));
  document.getElementById('logo-font').replaceChildren(
    ...Object.entries(FONTS).map(([value, textContent]) => Object.assign(document.createElement('option'), { value, textContent })),
  );
  /** @type {{ target: 'shared' | 'mine', id?: string, kind: 'site' | 'title', title?: any }} */
  let editor = { target: 'shared', kind: 'site' };

  function setKind(kind) {
    editor.kind = kind;
    for (const b of kindControl.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
    document.getElementById('kind-note').hidden = editor.target !== 'mine' || kind !== 'title';
    document.getElementById('name-label').textContent = kind === 'title' ? 'Title' : 'Name';
    field('url').placeholder = kind === 'title' ? 'Link to the show' : 'example.com';
  }
  kindControl.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-kind]') : null;
    if (b) setKind(b.dataset.kind);
  });

  let logoExtra = {}; // style + caption of a generated tile
  let seed = 0;
  document.getElementById('logo-generate').addEventListener('click', () => {
    const name = field('name').value.trim() || 'Untitled';
    const item = editor.id ? app.getMine().find((m) => m.id === editor.id) : null;
    const year = item?.year ?? editor.title?.year;
    const logo = appleLogo(name, { seed: seed++, sub: editor.kind === 'title' && year ? String(year) : undefined });
    logoOn.checked = true;
    field('logoText').value = logo.text;
    field('logoFont').value = logo.font;
    field('logoSize').value = String(logo.size);
    field('logoBg').value = logo.bg.toLowerCase();
    field('logoColor').value = logo.color;
    logoExtra = { style: logo.style, sub: logo.sub };
    updatePreview();
  });

  function formLogo() {
    if (!logoOn.checked) return undefined;
    return cleanLogo({
      ...logoExtra,
      text: field('logoText').value || field('name').value || 'Logo',
      font: field('logoFont').value,
      size: Number(field('logoSize').value),
      bg: field('logoBg').value,
      color: field('logoColor').value,
    });
  }

  // ---- Picture logo ----
  /** @type {{ src: string, fit: 'cover' | 'contain', bg: string, fresh?: boolean } | null} */
  let picture = null;
  const pictureFile = /** @type {HTMLInputElement} */ (document.getElementById('picture-file'));
  const pictureFit = document.getElementById('picture-fit');
  document.getElementById('logo-upload').addEventListener('click', () => pictureFile.click());
  pictureFile.addEventListener('change', async () => {
    const file = pictureFile.files?.[0];
    pictureFile.value = '';
    if (!file) return;
    try {
      const src = await resizeImage(file, editor.target === 'mine' ? 480 : 800);
      picture = { src, fit: picture?.fit ?? 'cover', bg: picture?.bg ?? '#ffffff', fresh: true };
      addError.hidden = true;
      updatePreview();
    } catch (err) {
      addError.textContent = err.message;
      addError.hidden = false;
    }
  });
  pictureFit.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-fit]') : null;
    if (b && picture) { picture.fit = b.dataset.fit; updatePreview(); }
  });
  document.getElementById('picture-remove').addEventListener('click', () => { picture = null; updatePreview(); });

  function updatePreview() {
    logoFields.hidden = !logoOn.checked;
    if (picture) picture.bg = field('pictureBg').value;
    document.getElementById('picture-fields').hidden = !picture;
    document.getElementById('logo-upload').textContent = picture ? 'Replace Picture…' : 'Upload Picture…';
    if (picture) {
      for (const b of pictureFit.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.fit === picture.fit));
      document.getElementById('picture-bg-row').hidden = picture.fit !== 'contain';
    }
    const logo = formLogo();
    logoPreview.parentElement.hidden = !logo && !picture;
    logoPreview.replaceChildren(...(picture ? [pictureLogo(picture)] : logo ? [textLogo(logo)] : []));
  }
  addForm.addEventListener('input', updatePreview);
  addForm.addEventListener('change', updatePreview);

  /**
   * @param {{ target?: 'shared' | 'mine', item?: any, title?: any }} [opts]
   */
  function openEditor({ target = 'shared', item, title } = {}) {
    addForm.reset();
    addError.hidden = true;
    fillCategories();
    editor = { target, id: item?.id, kind: item?.kind ?? (title ? 'title' : target === 'mine' ? 'title' : 'site'), title };
    kindControl.hidden = target !== 'mine' || !!item;
    document.getElementById('category-row').hidden = target === 'mine';
    document.getElementById('add-title').textContent = item ? `Edit ${item.name}` : target === 'mine' ? 'Add to My Content' : 'Add Site';
    document.getElementById('add-submit').textContent = item ? 'Save' : 'Add';
    setKind(editor.kind);
    if (item) {
      field('name').value = item.name;
      field('url').value = item.auto ? '' : item.url;
      if (item.auto) field('url').placeholder = 'Automatic (Open With site)';
      field('category').value = item.category ?? '';
    }
    if (title) {
      field('name').value = title.title;
      field('url').value = titleLinks(title, app.getSites(), getPrefs().searchSite)[0].href;
    }
    const logo = item?.logo;
    logoExtra = logo ? { style: logo.style, sub: logo.sub } : {};
    picture = item?.picture ? { ...item.picture } : null;
    field('pictureBg').value = picture?.bg ?? '#ffffff';
    seed = 0;
    logoOn.checked = !!logo;
    if (logo) {
      field('logoText').value = logo.text;
      field('logoFont').value = logo.font;
      field('logoSize').value = String(logo.size);
      field('logoBg').value = logo.bg;
      field('logoColor').value = logo.color;
    }
    updatePreview();
    addDialog.showModal();
  }
  const openAdd = (opts) => openEditor(opts);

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
  let currentTitle = null;
  const titleAddMine = document.getElementById('title-add-mine');
  titleAddMine.addEventListener('click', () => {
    addTitle(currentTitle);
    titleAddMine.textContent = 'Added to My Content';
    titleAddMine.disabled = true;
  });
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
    currentTitle = t;
    const added = hasTitle(t);
    titleAddMine.textContent = added ? 'In My Content' : 'Add to My Content';
    titleAddMine.disabled = added;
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
    const pubBg = publishedBackground();
    const options = [
      ...(pubBg ? [{ id: 'published', label: 'For Everyone', bg: pubBg }] : []),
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
    wallPublish.hidden = prefs.id === 'published';
  }

  // Owner: make the current wallpaper the one everyone sees (unless they pick their own).
  const wallPublish = /** @type {HTMLButtonElement} */ (document.getElementById('wall-publish-btn'));
  wallPublish.addEventListener('click', async () => {
    const prefs = getWallpaperPrefs();
    wallError.hidden = true;
    wallPublish.disabled = true;
    const label = wallPublish.textContent;
    wallPublish.textContent = 'Publishing…';
    try {
      let wallpaper;
      if (prefs.id.startsWith('photo:')) {
        await putFile('wallpaper.jpg', await photoBase64(prefs.id), 'Update wallpaper from HomeScreen');
        wallpaper = { src: `wallpaper.jpg?v=${Date.now().toString(36)}`, blur: prefs.blur, dim: prefs.dim };
      } else {
        wallpaper = { preset: prefs.id.replace('preset:', ''), blur: prefs.blur, dim: prefs.dim };
      }
      setPrefs({ wallpaper });
      app.refresh(); // publishes sites.json with the new wallpaper
      wallPublish.textContent = 'Published. Live in about a minute';
      setTimeout(() => { wallPublish.textContent = label; renderWallpapers(); }, 2500);
    } catch (err) {
      wallError.textContent = err.message;
      wallError.hidden = false;
      wallPublish.textContent = label;
    } finally {
      wallPublish.disabled = false;
    }
  });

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

  const addSubmit = /** @type {HTMLButtonElement} */ (document.getElementById('add-submit'));
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (addSubmit.disabled) return;
    try {
      const name = field('name').value.trim();
      if (!name) throw new Error('Please enter a name.');
      const rawUrl = field('url').value.trim();
      const url = !rawUrl && editor.target === 'mine' && editor.kind === 'title'
        ? titleLinks({ title: name }, app.getSites(), getPrefs().searchSite)[0].href
        : normalizeUrl(rawUrl);
      const logo = formLogo();
      if (editor.target === 'shared') {
        const sites = app.getSites();
        const id = editor.id ?? makeSite(sites, { name, url }).id;
        let pic;
        if (picture) {
          pic = { src: picture.src, fit: picture.fit, bg: picture.bg };
          if (picture.fresh) {
            // Published to the repo, so everyone sees the same logo.
            addSubmit.disabled = true;
            addSubmit.textContent = 'Uploading…';
            const path = `logos/${id}.png`;
            await putFile(path, picture.src.split(',')[1], `Update logo for ${name}`);
            pic.src = `${path}?v=${Date.now().toString(36)}`;
            rememberUpload(pic.src, picture.src);
          }
        }
        if (editor.id) {
          addDialog.close();
          app.setSites(sites.map((s) => (s.id === editor.id
            ? { ...s, name, url, category: field('category').value.trim() || undefined, logo, picture: pic } : s)), editor.id);
        } else {
          const site = { ...makeSite(sites, { name, url, category: field('category').value }), id, logo, picture: pic };
          addDialog.close(); // close first, so focus can move to the new tile
          app.setSites([...sites, site], site.id);
        }
        return;
      }
      const pic = picture ? { src: picture.src, fit: picture.fit, bg: picture.bg } : undefined;
      // My Content
      const mine = app.getMine();
      let item;
      if (editor.id) {
        const old = mine.find((m) => m.id === editor.id);
        item = { ...old, name, url, logo, picture: pic, auto: (old.kind === 'title' && !rawUrl) || undefined };
        if (old.name !== name && old.kind === 'title') { delete item.art; delete item.imdb; delete item.tvmaze; }
        addDialog.close();
        app.setMine(mine.map((m) => (m.id === item.id ? item : m)), item.id);
      } else {
        const base = makeSite([], { name, url });
        let id = `my-${base.id}`;
        for (let n = 2; mine.some((m) => m.id === id) || app.getSites().some((s) => s.id === id); n++) id = `my-${base.id}-${n}`;
        const t = editor.title;
        item = { id, name, url, kind: editor.kind, logo, picture: pic, auto: (editor.kind === 'title' && !rawUrl) || undefined, imdb: t?.id, tvmaze: t?.tvmaze, year: t?.year,
          art: t?.poster ? { poster: t.poster } : undefined };
        addDialog.close();
        app.setMine([...mine, item], id);
      }
      if (item.kind === 'title' && !item.art?.poster) findArtwork(item);
    } catch (err) {
      addError.textContent = err.message;
      addError.hidden = false;
    } finally {
      addSubmit.disabled = false;
      addSubmit.textContent = editor.id ? 'Save' : 'Add';
    }
  });

  /** Find a poster for a show that has none, in the background. */
  async function findArtwork(item) {
    let t = item.imdb || item.tvmaze ? { id: item.imdb, tvmaze: item.tvmaze } : null;
    let poster;
    if (t) poster = (await fetchArtwork(t).catch(() => ({}))).poster;
    if (!poster) {
      const found = await searchTitles(item.name).catch(() => null);
      const same = (f) => (item.imdb ? f.id === item.imdb : f.title.toLowerCase() === item.name.toLowerCase());
      const hit = found?.find((f) => same(f) && f.poster);
      if (hit) { t = hit; poster = hit.poster; }
    }
    if (!poster) return;
    app.setMine(app.getMine().map((m) => (m.id === item.id
      ? { ...m, art: { ...m.art, poster }, imdb: m.imdb ?? t?.id, tvmaze: m.tvmaze ?? t?.tvmaze } : m)));
    if (mineDialog.open) renderMineList();
  }

  const hasTitle = (t) => app.getMine().some((m) => m.kind === 'title'
    && ((t.id && m.imdb === t.id) || m.name.toLowerCase() === t.title.toLowerCase()));

  /** Add a picked title. It opens on the Open With site unless given its own link. */
  function addTitle(t) {
    if (!t || hasTitle(t)) return;
    const mine = app.getMine();
    const base = makeSite([], { name: t.title, url: 'https://www.imdb.com/' }).id;
    let id = `my-${base}`;
    for (let n = 2; mine.some((m) => m.id === id); n++) id = `my-${base}-${n}`;
    const item = {
      id, name: t.title, kind: 'title', auto: true, imdb: t.id, tvmaze: t.tvmaze, year: t.year,
      url: titleLinks(t, app.getSites(), getPrefs().searchSite)[0].href,
      art: t.poster ? { poster: t.poster } : undefined,
    };
    app.setMine([...mine, item]);
    if (!item.art) findArtwork(item);
  }

  // ---- My Content manager ------------------------------------------------------------
  let mineReturn = false; // reopen the manager after editing an item from it
  const mineSearch = /** @type {HTMLInputElement} */ (document.getElementById('mine-search'));
  const mineResults = document.getElementById('mine-results');
  const mineStatus = document.getElementById('mine-status');
  let mineTimer;
  let backfilled = false;

  function openMine() {
    mineSearch.value = '';
    mineResults.hidden = true;
    mineStatus.hidden = true;
    renderMineList();
    mineDialog.showModal();
    mineSearch.focus();
    backfill();
  }

  /** Shows added earlier without a poster: look one up (once per visit). */
  function backfill() {
    if (backfilled) return;
    backfilled = true;
    for (const m of app.getMine()) if (m.kind === 'title' && !m.art?.poster) findArtwork(m);
  }
  setTimeout(backfill, 2000);

  mineSearch.addEventListener('input', () => {
    clearTimeout(mineTimer);
    const q = mineSearch.value;
    if (q.trim().length < 2) { mineResults.hidden = true; mineStatus.hidden = true; return; }
    mineTimer = setTimeout(async () => {
      const titles = await searchTitles(q);
      if (titles === undefined || mineSearch.value !== q) return;
      renderResults(titles ?? []);
    }, 300);
  });
  mineSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.preventDefault();
  });

  function renderResults(titles) {
    mineStatus.hidden = titles.length > 0;
    mineStatus.textContent = 'No shows or movies found.';
    mineResults.hidden = titles.length === 0;
    mineResults.replaceChildren(...titles.map((t) => {
      const li = document.createElement('li');
      li.className = 'row';
      li.append(miniPoster(t.poster), label(t.title, [t.type, t.year].filter(Boolean).join(' · ')));
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'text-btn strong';
      const sync = () => { const has = hasTitle(t); add.textContent = has ? 'Added' : 'Add'; add.disabled = has; };
      sync();
      add.addEventListener('click', () => { addTitle(t); sync(); renderMineList(); });
      li.append(add);
      return li;
    }));
  }

  document.getElementById('mine-add-site').addEventListener('click', () => {
    mineDialog.close();
    mineReturn = true;
    openEditor({ target: 'mine' });
    setKind('site');
  });
  addDialog.addEventListener('close', () => {
    if (mineReturn) { mineReturn = false; openMine(); }
  });
  document.getElementById('mine-open').addEventListener('click', () => { settings.close(); openMine(); });

  // ---- Top shelf chooser ---------------------------------------------------------------
  const SHELF_MAX = 6;
  const shelfList = document.getElementById('shelf-list');
  const shelfAdd = document.getElementById('shelf-add');
  function renderShelf(focus) {
    const all = [...app.getSites(), ...app.getMine()];
    const ids = app.shelfIds().filter((id) => all.some((t) => t.id === id));
    const nameOf = (id) => all.find((t) => t.id === id)?.name ?? id;
    document.getElementById('shelf-empty').hidden = ids.length > 0;
    shelfList.hidden = ids.length === 0;
    const save = (next, focusSel) => { app.setShelf(next); renderShelf(focusSel); };
    shelfList.replaceChildren(...ids.map((id, i) => {
      const li = document.createElement('li');
      li.className = 'row';
      const move = (d) => { const n = [...ids]; n.splice(i, 1); n.splice(i + d, 0, id); save(n, `#shelf-list li:nth-child(${i + d + 1}) button:nth-of-type(${d < 0 ? 1 : 2})`); };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-btn destructive';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => save(ids.filter((x) => x !== id), '#shelf-list button'));
      li.append(label(nameOf(id), id.startsWith('my-') ? 'My Content' : ''),
        button(CHEVRON_UP, `Move ${nameOf(id)} Left`, i === 0, () => move(-1)),
        button(CHEVRON_DOWN, `Move ${nameOf(id)} Right`, i === ids.length - 1, () => move(1)),
        remove);
      return li;
    }));
    const full = ids.length >= SHELF_MAX;
    shelfAdd.replaceChildren(...all.filter((t) => !ids.includes(t.id)).map((t) => {
      const li = document.createElement('li');
      li.className = 'row';
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'text-btn strong';
      add.textContent = 'Add';
      add.disabled = full;
      add.addEventListener('click', () => save([...ids, t.id], '#shelf-add button:not(:disabled)'));
      li.append(label(t.name, t.id.startsWith('my-') ? 'My Content' : t.category ?? ''), add);
      return li;
    }));
    shelfDefault.disabled = !app.hasOwnShelf();
    if (focus) /** @type {HTMLElement} */ (shelfDialog.querySelector(focus))?.focus();
  }
  document.getElementById('shelf-open').addEventListener('click', () => {
    settings.close();
    renderShelf();
    shelfDialog.showModal();
  });
  const shelfDefault = document.getElementById('shelf-default');
  shelfDefault.addEventListener('click', () => { app.setShelf(null); renderShelf(); });
  const shelfPublish = document.getElementById('shelf-publish');
  shelfPublish.addEventListener('click', () => {
    app.publishShelf(app.shelfIds());
    renderShelf();
    shelfPublish.textContent = 'Published. Live in about a minute';
    setTimeout(() => { shelfPublish.textContent = 'Use This Top Shelf for Everyone'; }, 2500);
  });

  // ---- My Content list (Settings) ---------------------------------------------------
  const mineList = document.getElementById('mine-list');
  function renderMineList() {
    const mine = app.getMine();
    mineList.hidden = mine.length === 0;
    document.getElementById('mine-empty').hidden = mine.length > 0;
    mineList.replaceChildren(...mine.map((item, i) => {
      const li = document.createElement('li');
      li.className = 'row';
      const label = document.createElement('div');
      label.className = 'site-label';
      label.innerHTML = '<strong></strong><small></small>';
      label.querySelector('strong').textContent = item.name;
      label.querySelector('small').textContent = item.kind === 'title'
        ? [item.year, item.auto ? 'Opens on your Open With site' : new URL(item.url).hostname].filter(Boolean).join(' · ')
        : new URL(item.url).hostname;
      const shift = (delta) => {
        const list = [...app.getMine()];
        const [x] = list.splice(i, 1);
        list.splice(i + delta, 0, x);
        app.setMine(list);
        renderMineList();
        mineList.children[i + delta]?.querySelectorAll('button')[delta < 0 ? 1 : 2]?.focus();
      };
      li.append(miniPoster(item.kind === 'title' ? item.art?.poster ?? '' : null), label,
        button(PENCIL, `Edit ${item.name}`, false, () => { mineDialog.close(); mineReturn = true; openEditor({ target: 'mine', item }); }),
        button(CHEVRON_UP, `Move ${item.name} Up`, i === 0, () => shift(-1)),
        button(CHEVRON_DOWN, `Move ${item.name} Down`, i === mine.length - 1, () => shift(1)),
        confirmButton('Remove', `Remove ${item.name}`, () => {
          app.setMine(app.getMine().filter((m) => m.id !== item.id));
          renderMineList();
        }),
      );
      return li;
    }));
  }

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
        button(PENCIL, `Edit ${site.name}`, false, () => { settings.close(); openEditor({ target: 'shared', item: site }); }),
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
    row?.querySelectorAll('button')[delta < 0 ? 2 : 3]?.focus();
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

  return { openAdd, openSettings, openTitle, openMine, isOpen: () => addDialog.open || settings.open || pasteDialog.open || titleDialog.open || mineDialog.open || shelfDialog.open };
}

const sym = (d) => `<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const CHEVRON_UP = sym('m6 15 6-6 6 6');
const PENCIL = sym('M4 20h4L19 9l-4-4L4 16zM14 6l4 4');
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

/** Small poster for lists; null = no poster column (websites). */
function miniPoster(src) {
  const span = document.createElement('span');
  span.className = 'mini-poster';
  if (src === null) span.classList.add('none');
  if (src) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = src;
    span.append(img);
  }
  return span;
}

function label(title, sub) {
  const div = document.createElement('div');
  div.className = 'site-label';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const small = document.createElement('small');
  small.textContent = sub;
  div.append(strong, small);
  return div;
}

/** Shrink an image to fit within `max` px and return a PNG data URL (keeps transparency). */
async function resizeImage(file, max) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image format isn’t supported here. Try a PNG or JPEG.');
  });
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/png');
}
