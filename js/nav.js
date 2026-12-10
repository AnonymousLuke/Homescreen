// Spatial (D-pad) navigation: arrow keys move focus to the nearest
// focusable item in that direction, measured on screen. This works across
// category sections without knowing the grid layout.

const DIRS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
};

export function directionFor(key) {
  return DIRS[key];
}

/**
 * Move focus from `current` to the best candidate in `dir`.
 * Returns the newly focused element, or null if nothing is in that direction.
 * @param {HTMLElement[]} items
 * @param {HTMLElement | null} current
 * @param {'left'|'right'|'up'|'down'} dir
 */
export function moveFocus(items, current, dir) {
  if (!current || !items.includes(current)) {
    items[0]?.focus();
    return items[0] ?? null;
  }
  const from = center(current.getBoundingClientRect());
  const horizontal = dir === 'left' || dir === 'right';
  const band = current.offsetHeight / 2;

  // Everything strictly in the chosen direction.
  const candidates = [];
  for (const el of items) {
    if (el === current) continue;
    const to = center(el.getBoundingClientRect());
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const main = { left: -dx, right: dx, up: -dy, down: dy }[dir];
    if (main <= 1) continue;
    const side = horizontal ? Math.abs(dy) : Math.abs(dx);
    // Left/right never jumps to another row.
    if (horizontal && side > band) continue;
    candidates.push({ el, main, side });
  }

  // TV-style: go to the nearest row (or column) first, then pick the item
  // in it that lines up best. So Down always lands on the next row, even if
  // that row is shorter than this one.
  let best = null;
  if (candidates.length) {
    const nearest = Math.min(...candidates.map((c) => c.main));
    const inLine = candidates.filter((c) => c.main - nearest < band);
    inLine.sort((a, b) => a.side - b.side || a.main - b.main);
    best = inLine[0].el;
  }

  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smoothScroll() });
  }
  return best;
}

function center(r) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function smoothScroll() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
