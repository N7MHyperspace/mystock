/**
 * Color math shared by the theme (UI palette) and by the free colors of
 * items, containers and rooms.
 */

export const WHITE = [255, 255, 255];
export const BLACK = [0, 0, 0];
const DARK = [20, 20, 20];

export function parseHex(hex) {
  let m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) {
    const s = /^#?([0-9a-f]{3})$/i.exec(hex ?? '');
    if (!s) return null;
    m = [null, s[1].split('').map((c) => c + c).join('')];
  }
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}

export function toHex(rgb) {
  return `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Mix `a` with `b`; `weightA` = share of `a` (like CSS color-mix in srgb). */
export function mix(a, b, weightA) {
  return a.map((v, i) => v * weightA + b[i] * (1 - weightA));
}

export function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function onColor(bg) {
  return contrast(bg, WHITE) >= contrast(bg, DARK) ? WHITE : DARK;
}

/** Darken (on light backgrounds) or lighten `fg` step by step until it reaches `ratio` against `bg`. */
export function ensureContrast(fg, bg, ratio) {
  const target = luminance(bg) > 0.18 ? BLACK : WHITE;
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mix(target, fg, step / 20);
    if (contrast(candidate, bg) >= ratio) return candidate;
  }
  return target;
}

/** Readable text color (white or near-black) on a hex background. */
export function textOn(hex) {
  const rgb = parseHex(hex);
  return rgb ? toHex(onColor(rgb)) : '#141414';
}

/** Paint an element with a free (entity) color: background + readable icon/text color. */
export function paint(el, hex) {
  if (!el) return el;
  if (parseHex(hex)) {
    el.style.background = hex;
    el.style.color = textOn(hex);
  } else {
    el.style.removeProperty('background');
    el.style.removeProperty('color');
  }
  return el;
}
