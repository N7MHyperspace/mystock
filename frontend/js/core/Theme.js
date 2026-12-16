import { CONFIG } from '../config.js';

const STORAGE_KEY = 'mystock.palette';
const MOTION_KEY = 'mystock.motion';
export const PALETTE_KEYS = ['primary', 'secondary', 'accent'];

/**
 * Applies the 3-color palette (from config.js, optionally overridden in the
 * browser) and the animation timings as CSS custom properties.
 */
export class Theme {
  constructor(animator) {
    this.animator = animator;
    this.palette = { ...CONFIG.palette };
  }

  load() {
    if (CONFIG.allowPaletteEditing) {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
        if (saved) this.palette = { ...this.palette, ...saved };
      } catch { /* ignore broken storage */ }
    }
    const motion = localStorage.getItem(MOTION_KEY);
    if (motion !== null) this.animator.setEnabled(motion === '1');
    this.apply();
  }

  apply() {
    const root = document.documentElement.style;
    const colors = PALETTE_KEYS.map((key) => parseHex(this.palette[key]) ?? parseHex(CONFIG.palette[key]));
    const [c1, c2] = colors;
    // The lightest colored surface icons sit on (same mix as --surface-2 in base.css).
    const surface2 = mix(c2, WHITE, 0.16);

    colors.forEach((rgb, i) => {
      const n = i + 1;
      root.setProperty(`--c${n}`, toHex(rgb));
      // Icon/text color ON the palette color: whichever of white/near-black contrasts more.
      root.setProperty(`--on-c${n}`, toHex(onColor(rgb)));
      // The palette color used AS icon/text color on light surfaces, darkened just enough
      // to reach 4.5:1 (WCAG AA) so it stays readable with any palette.
      root.setProperty(`--c${n}-ink`, toHex(ensureContrast(rgb, surface2, 4.5)));
    });
    root.setProperty('--ink', toHex(ensureContrast(mix(c1, BLACK, 0.8), WHITE, 9)));
    root.setProperty('--ink-soft', toHex(ensureContrast(mix(c1, WHITE, 0.55), surface2, 4.5)));

    const { durations, easings } = CONFIG.animation;
    root.setProperty('--t-fast', `${durations.fast}ms`);
    root.setProperty('--t-normal', `${durations.normal}ms`);
    root.setProperty('--t-slow', `${durations.slow}ms`);
    root.setProperty('--ease', easings.standard);
    root.setProperty('--ease-spring', easings.spring);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', toHex(c1));
  }

  set(key, color) {
    this.palette[key] = color;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.palette));
    this.apply();
  }

  reset() {
    localStorage.removeItem(STORAGE_KEY);
    this.palette = { ...CONFIG.palette };
    this.apply();
  }

  setMotion(enabled) {
    localStorage.setItem(MOTION_KEY, enabled ? '1' : '0');
    this.animator.setEnabled(enabled);
  }
}

// ---------------------------------------------------------------- color math

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const DARK = [20, 20, 20];

function parseHex(hex) {
  let m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) {
    const s = /^#?([0-9a-f]{3})$/i.exec(hex ?? '');
    if (!s) return null;
    m = [null, s[1].split('').map((c) => c + c).join('')];
  }
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}

function toHex(rgb) {
  return `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Mix `a` with `b`; `weightA` = share of `a` (like CSS color-mix in srgb). */
function mix(a, b, weightA) {
  return a.map((v, i) => v * weightA + b[i] * (1 - weightA));
}

function luminance(rgb) {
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

function onColor(bg) {
  return contrast(bg, WHITE) >= contrast(bg, DARK) ? WHITE : DARK;
}

/** Darken (on light backgrounds) or lighten `fg` step by step until it reaches `ratio` against `bg`. */
function ensureContrast(fg, bg, ratio) {
  const target = luminance(bg) > 0.18 ? BLACK : WHITE;
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mix(target, fg, step / 20);
    if (contrast(candidate, bg) >= ratio) return candidate;
  }
  return target;
}
