// Wallpapers: built-in gradients plus photos you upload. Photos are resized
// and kept in this browser's IndexedDB (localStorage is too small for images).

const DB_NAME = 'homescreen';
const STORE = 'wallpapers';
const PREFS_KEY = 'homescreen.wallpaper.v1';
const MAX_SIZE = 2560; // longest edge after resizing, enough for a 1440p TV

/** Built-in wallpapers: soft mesh gradients, no downloads needed. */
export const PRESETS = {
  dusk: 'radial-gradient(at 20% 15%, #f6b48f 0, transparent 50%), radial-gradient(at 85% 10%, #8f7cf6 0, transparent 45%), radial-gradient(at 70% 85%, #3f6fd8 0, transparent 50%), radial-gradient(at 10% 90%, #d86f8f 0, transparent 50%), #5b5f97',
  meadow: 'radial-gradient(at 15% 20%, #b9e6c9 0, transparent 50%), radial-gradient(at 80% 15%, #8cc7e8 0, transparent 50%), radial-gradient(at 75% 80%, #e8d58c 0, transparent 50%), radial-gradient(at 15% 85%, #6fbf9a 0, transparent 50%), #7fae9c',
  ocean: 'radial-gradient(at 20% 10%, #4cc3d9 0, transparent 50%), radial-gradient(at 90% 30%, #2b59c3 0, transparent 50%), radial-gradient(at 40% 90%, #123a6b 0, transparent 55%), #1c4a7a',
  graphite: 'radial-gradient(at 25% 15%, #5b6170 0, transparent 55%), radial-gradient(at 80% 80%, #2a2e38 0, transparent 55%), #3a3f4b',
};

import { getPrefs } from './store.js?v=16';

/** The owner's published wallpaper, if any (from the shared sites.json). */
export function published() {
  return getPrefs().wallpaper;
}

function saved() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; }
}

/**
 * This device's choice, falling back to the owner's wallpaper for everyone,
 * then to the built-in Dusk.
 * @returns {{ id: string, blur: number, dim: number }}
 */
export function getWallpaperPrefs() {
  const pub = published();
  const base = pub ? { id: 'published', blur: pub.blur, dim: pub.dim } : { id: 'preset:dusk', blur: 40, dim: 25 };
  const mine = saved();
  if (mine.id === 'published' && !pub) delete mine.id;
  return { ...base, ...mine };
}

export function setWallpaperPrefs(patch) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ...saved(), ...patch }));
  return getWallpaperPrefs();
}

/** Base64 of a stored photo, for uploading it as everyone's wallpaper. */
export async function photoBase64(id) {
  const photo = (await listPhotos()).find((p) => p.id === id);
  if (!photo) throw new Error('That photo is no longer on this device.');
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(photo.blob);
  });
}

/** CSS background for the published wallpaper. */
export function publishedBackground() {
  const pub = published();
  if (!pub) return null;
  return pub.src ? `center / cover no-repeat url("${pub.src}")` : PRESETS[pub.preset] ?? null;
}

// ---- IndexedDB ---------------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result?.result ?? result);
    t.onerror = () => reject(t.error);
  });
}

/** @returns {Promise<{ id: string, blob: Blob }[]>} */
export function listPhotos() {
  return tx('readonly', (s) => s.getAll());
}

export function deletePhoto(id) {
  return tx('readwrite', (s) => s.delete(id));
}

/** Resize an uploaded image and store it. Returns its wallpaper id. */
export async function addPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This image format isn’t supported here. Try a JPEG or PNG.');
  });
  const scale = Math.min(1, MAX_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  const id = `photo:${Date.now().toString(36)}`;
  await tx('readwrite', (s) => s.put({ id, blob }));
  return id;
}

// ---- Applying -----------------------------------------------------------------

let currentUrl = null;

/** Set the page background from the saved preferences. */
export async function applyWallpaper() {
  const prefs = getWallpaperPrefs();
  const root = document.documentElement;
  let background = prefs.id === 'published' ? publishedBackground() : PRESETS[prefs.id.replace('preset:', '')] ?? null;

  if (prefs.id.startsWith('photo:')) {
    const photos = await listPhotos().catch(() => []);
    const photo = photos.find((p) => p.id === prefs.id);
    if (photo) {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = URL.createObjectURL(photo.blob);
      background = `center / cover no-repeat url("${currentUrl}")`;
    }
  }
  root.style.setProperty('--wallpaper', background ?? PRESETS.dusk);
  root.style.setProperty('--wall-blur', `${prefs.blur}px`);
  root.style.setProperty('--wall-dim', String(prefs.dim / 100));
}
