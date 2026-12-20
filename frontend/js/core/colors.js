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

/** "r, g, b" for CSS `rgba(var(--x-rgb), alpha)` (works where color-mix() does not). */
export function toRgbList(rgb) {
  return rgb.map((v) => Math.round(Math.min(255, Math.max(0, v)))).join(', ');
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

/** True when a color is light: black contrasts with it more than white does. */
export function isLight(rgb) {
  return contrast(rgb, BLACK) > contrast(rgb, WHITE);
}

/**
 * Hover version of a color, relative to its brightness: a light color is darkened, a dark one is
 * lightened (by `amount`), then pushed further if needed so the change is always visible
 * (at least `minContrast` between the color and its hover).
 */
export function hoverOf(rgb, { amount = 0.14, minContrast = 1.18 } = {}) {
  const toward = isLight(rgb) ? BLACK : WHITE;
  let out = mix(toward, rgb, amount);
  for (let i = 0; i < 12 && contrast(out, rgb) < minContrast; i += 1) out = mix(toward, out, 0.06);
  return out;
}

/**
 * A light tint of `tint` over the background `bg` (like `--c2-soft`), made visible against `bg`
 * whatever the colors: pushed in the direction that contrasts with the background.
 */
export function visibleTint(tint, bg, { weight = 0.18, minContrast = 1.14 } = {}) {
  let out = mix(tint, bg, weight);
  const toward = isLight(bg) ? BLACK : WHITE;
  for (let i = 0; i < 12 && contrast(out, bg) < minContrast; i += 1) out = mix(toward, out, 0.05);
  return out;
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

/** [r, g, b] (0-255) -> [hue 0-360, saturation 0-1, value 0-1]. */
export function rgbToHsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hue = 0;
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return [hue, max ? d / max : 0, max];
}

/** [hue 0-360, saturation 0-1, value 0-1] -> [r, g, b] (0-255). */
export function hsvToRgb([hue, s, v]) {
  const f = (n) => {
    const k = (n + hue / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [f(5), f(3), f(1)];
}
