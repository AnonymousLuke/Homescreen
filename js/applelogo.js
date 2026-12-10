// Generated tiles in the style of Apple's guidelines: one bold system-font
// wordmark, centred with generous margins, white on a single deep system
// colour (every colour here passes 4.5:1 contrast with white), a soft
// top-light gradient, and an optional small caption.

const PALETTE = ['#0040DD', '#3634A3', '#8944AB', '#D30F45', '#D70015', '#C93400', '#0071A4', '#1E7A34', '#1C1C1E'];

function hash(text) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

/**
 * @param {string} name
 * @param {{ seed?: number, sub?: string }} [opts]  seed > 0 picks the next colours
 * @returns {import('./store.js?v=14').Logo}
 */
export function appleLogo(name, { seed = 0, sub } = {}) {
  const text = name.trim().replace(/\s+/g, ' ').slice(0, 40) || '?';
  const n = text.length;
  return {
    text,
    font: 'system',
    size: n <= 6 ? 150 : n <= 12 ? 115 : n <= 20 ? 85 : n <= 32 ? 65 : 55,
    bg: PALETTE[(hash(text) + seed) % PALETTE.length],
    color: '#ffffff',
    style: 'apple',
    sub: sub ? String(sub).slice(0, 30) : undefined,
  };
}
