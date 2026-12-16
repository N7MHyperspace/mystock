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
    PALETTE_KEYS.forEach((key, i) => {
      const color = this.palette[key];
      root.setProperty(`--c${i + 1}`, color);
      root.setProperty(`--on-c${i + 1}`, isLight(color) ? '#1b1b1b' : '#ffffff');
    });
    const { durations, easings } = CONFIG.animation;
    root.setProperty('--t-fast', `${durations.fast}ms`);
    root.setProperty('--t-normal', `${durations.normal}ms`);
    root.setProperty('--t-slow', `${durations.slow}ms`);
    root.setProperty('--ease', easings.standard);
    root.setProperty('--ease-spring', easings.spring);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', this.palette.primary);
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

function isLight(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
}
