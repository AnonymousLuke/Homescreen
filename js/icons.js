// Tile icons. Tries a chain of sources and remembers which one worked,
// so later launches don't re-request icons that 404.
//
// Order: custom "icon" from sites.json, the site's apple-touch-icon (usually
// 180px, sharp on big tiles), Google's favicon service at 256px, the site's
// /favicon.ico (often only 16-32px), then a letter monogram.

const CACHE_KEY = 'homescreen.icon-choice.v1';
const choices = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');

/** @param {{ id: string, url: string, icon?: string }} site */
function candidates(site) {
  const { origin, hostname } = new URL(site.url);
  const list = [];
  if (site.icon) list.push(new URL(site.icon, document.baseURI).href);
  list.push(`${origin}/apple-touch-icon.png`);
  list.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=256`);
  list.push(`${origin}/favicon.ico`);
  return list;
}

/**
 * Fill `box` with the best icon for `site`, falling back to a monogram.
 * @param {HTMLElement} box
 */
export function renderIcon(box, site) {
  const urls = candidates(site);
  const saved = choices[site.id];
  // Start at the remembered source if it is still in the list.
  let i = saved && urls.includes(saved) ? urls.indexOf(saved) : 0;

  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';

  img.onload = () => {
    // Tiny images (16px placeholders, Google's generic globe) look bad on a TV tile.
    if (img.naturalWidth < 48 && i < urls.length - 1) return next();
    if (img.naturalWidth < 16) return next();
    remember(site.id, urls[i]);
    box.replaceChildren(img);
    box.classList.toggle('small-icon', img.naturalWidth < 96);
  };
  img.onerror = next;

  function next() {
    i += 1;
    if (i < urls.length) img.src = urls[i];
    else {
      remember(site.id, null);
      box.replaceChildren(monogram(site.name));
    }
  }

  box.replaceChildren(monogram(site.name)); // placeholder while loading
  img.src = urls[i];
}

function monogram(name) {
  const span = document.createElement('span');
  span.className = 'monogram';
  span.textContent = (name.trim()[0] || '?').toUpperCase();
  return span;
}

function remember(id, url) {
  if (choices[id] === url) return;
  choices[id] = url;
  localStorage.setItem(CACHE_KEY, JSON.stringify(choices));
}
