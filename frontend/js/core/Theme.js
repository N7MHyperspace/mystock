import { CONFIG } from '../config.js';
import { BLACK, ensureContrast, hoverOf, mix, onColor, parseHex, toHex, toRgbList, visibleTint } from './colors.js';
import { cursorVars, SYSTEM_CURSORS } from './cursors.js';

const OLD_DEVICE_PALETTE = 'mystock.palette';   // before 1.35 the palette was per device
const MOTION_KEY = 'mystock.motion';
const BLUR_KEY = 'mystock.blur';
/** The 4 UI colors. Items, containers and rooms have their own free colors (see colors.js). */
export const PALETTE_KEYS = ['primary', 'secondary', 'accent', 'surface'];

/**
 * Applies the 4-color palette (from config.js, optionally overridden by the current person:
 * usePalette()) and the animation timings as CSS custom properties. Changes made in the
 * settings panel are reported to onChange(colors that differ from config.js, or null).
 */
export class Theme {
  constructor(animator) {
    this.animator = animator;
    this.palette = { ...CONFIG.palette };
  }

  load() {
    localStorage.removeItem(OLD_DEVICE_PALETTE);
    const motion = localStorage.getItem(MOTION_KEY);
    if (motion !== null) this.animator.setEnabled(motion === '1');
    this.setBlur(localStorage.getItem(BLUR_KEY) !== '0', false);
    this.apply();
  }

  apply() {
    const root = document.documentElement.style;
    const colors = PALETTE_KEYS.map((key) => parseHex(this.palette[key]) ?? parseHex(CONFIG.palette[key]));
    // Edit (Setup) mode: the strong color is inverted, so the mode can't be missed.
    if (this.inverted) colors[0] = colors[0].map((v) => 255 - v);
    const [c1, c2, , c4] = colors;
    // c4 = background of cards/panels; --surface-2 (fields, tiles) = c2 16% on c4, as in base.css.
    const surface2 = mix(c2, c4, 0.16);

    colors.forEach((rgb, i) => {
      const n = i + 1;
      root.setProperty(`--c${n}`, toHex(rgb));
      // Icon/text color ON the palette color: whichever of white/near-black contrasts more.
      root.setProperty(`--on-c${n}`, toHex(onColor(rgb)));
      // The palette color used AS icon/text color on light surfaces, darkened just enough
      // to reach 4.5:1 (WCAG AA) so it stays readable with any palette.
      const ink = ensureContrast(rgb, surface2, 4.5);
      root.setProperty(`--c${n}-ink`, toHex(ink));
      // "r, g, b" versions, for translucent colors: rgba(var(--c1-rgb), .5).
      root.setProperty(`--c${n}-rgb`, toRgbList(rgb));
      root.setProperty(`--on-c${n}-rgb`, toRgbList(onColor(rgb)));
      root.setProperty(`--c${n}-ink-rgb`, toRgbList(ink));
    });
    // The tints of base.css, computed here too: old browsers (Android 5 tablets, Chrome < 111)
    // have no CSS color-mix(), so without this the page background and panels lose their colors.
    const c3 = colors[2];
    root.setProperty('--bg', toHex(mix(c2, c4, 0.14)));
    root.setProperty('--surface-2', toHex(surface2));
    root.setProperty('--line', toHex(mix(c2, c4, 0.30)));
    root.setProperty('--c1-soft', toHex(mix(c1, c4, 0.12)));
    root.setProperty('--c2-soft', toHex(mix(c2, c4, 0.18)));
    root.setProperty('--c3-soft', toHex(mix(c3, c4, 0.18)));
    // Hover colors, relative to each color's brightness (light -> darker, dark -> lighter).
    colors.forEach((rgb, i) => root.setProperty(`--c${i + 1}-hover`, toHex(hoverOf(rgb))));
    // Hover backgrounds on panels: a tint of the palette color, always visible on the panel.
    root.setProperty('--c1-soft-hover', toHex(visibleTint(c1, c4, { weight: 0.14 })));
    root.setProperty('--c2-soft-hover', toHex(visibleTint(c2, c4, { weight: 0.22 })));
    root.setProperty('--surface-2-hover', toHex(hoverOf(surface2, { amount: 0.08, minContrast: 1.1 })));
    // Main text: dark on light panels, light on dark panels (dark themes work too).
    root.setProperty('--ink', toHex(ensureContrast(mix(c1, BLACK, 0.8), c4, 9)));
    root.setProperty('--ink-soft', toHex(ensureContrast(mix(c1, c4, 0.55), surface2, 4.5)));

    // Mouse cursors in the palette colors (or the system ones when turned off in config.js).
    const cursors = CONFIG.customCursors === false ? SYSTEM_CURSORS
      : cursorVars({ c1: toHex(colors[0]), c2: toHex(colors[1]), c3: toHex(colors[2]) });
    for (const [name, value] of Object.entries(cursors)) root.setProperty(name, value);

    const { durations, easings } = CONFIG.animation;
    root.setProperty('--t-fast', `${durations.fast}ms`);
    root.setProperty('--t-normal', `${durations.normal}ms`);
    root.setProperty('--t-slow', `${durations.slow}ms`);
    root.setProperty('--ease', easings.standard);
    root.setProperty('--ease-spring', easings.spring);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', toHex(c1));
  }

  /** The colors of a person (null = config.js colors), e.g. when someone is chosen on the device. */
  usePalette(palette) {
    this.palette = { ...CONFIG.palette, ...(CONFIG.allowPaletteEditing && palette ? palette : {}) };
    this.apply();
  }

  /** The colors that differ from config.js, or null when none does. */
  overrides() {
    const out = {};
    for (const key of PALETTE_KEYS) {
      if (String(this.palette[key]).toLowerCase() !== String(CONFIG.palette[key]).toLowerCase()) out[key] = this.palette[key];
    }
    return Object.keys(out).length ? out : null;
  }

  set(key, color) {
    this.palette[key] = color;
    this.apply();
    this.onChange?.(this.overrides());
  }

  reset() {
    this.palette = { ...CONFIG.palette };
    this.apply();
    this.onChange?.(null);
  }

  /** Blurred page behind popups (per device; off = plain darker tint, lighter for slow tablets). */
  setBlur(enabled, store = true) {
    this.blur = enabled;
    if (store) localStorage.setItem(BLUR_KEY, enabled ? '1' : '0');
    document.documentElement.classList.toggle('no-blur', !enabled);
  }

  /** Invert the strong color (Setup mode); everything derived from it follows. */
  setInverted(on) {
    if (Boolean(on) === Boolean(this.inverted)) return;
    this.inverted = Boolean(on);
    this.apply();
  }

  setMotion(enabled) {
    localStorage.setItem(MOTION_KEY, enabled ? '1' : '0');
    this.animator.setEnabled(enabled);
  }
}

