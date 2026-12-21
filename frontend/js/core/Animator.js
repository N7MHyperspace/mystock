import { CONFIG } from '../config.js';

/**
 * Global animation system.
 * Every component animates through this single object so timing, easing and
 * reduced-motion handling stay consistent across the whole UI.
 */
const PRESETS = {
  fadeIn:   { kf: [{ opacity: 0 }, { opacity: 1 }], d: 'fast' },
  fadeOut:  { kf: [{ opacity: 1 }, { opacity: 0 }], d: 'fast', e: 'exit' },
  // A list unrolling from the element it opens over (ChoicePopover).
  popoverIn: { kf: [{ opacity: 0, transform: 'scaleY(.85)' }, { opacity: 1, transform: 'none' }], d: 'fast', e: 'standard' },
  popIn: {
    kf: [
      { opacity: 0, transform: 'scale(.6)' },
      { opacity: 1, transform: 'scale(1.04)', offset: 0.7 },
      { opacity: 1, transform: 'scale(1)' },
    ],
    d: 'normal', e: 'standard',
  },
  popOut:   { kf: [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.6)' }], d: 'fast', e: 'exit' },
  slideUp:  { kf: [{ opacity: 0, transform: 'translateY(32px)' }, { opacity: 1, transform: 'none' }], d: 'normal', e: 'spring' },
  slideDown:{ kf: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(32px)' }], d: 'fast', e: 'exit' },
  slideInRight:  { kf: [{ transform: 'translateX(100%)' }, { transform: 'none' }], d: 'normal', e: 'standard' },
  slideOutRight: { kf: [{ transform: 'none' }, { transform: 'translateX(100%)' }], d: 'fast', e: 'exit' },
  slideInBottom: { kf: [{ transform: 'translateY(100%)' }, { transform: 'none' }], d: 'normal', e: 'standard' },
  slideOutBottom:{ kf: [{ transform: 'none' }, { transform: 'translateY(100%)' }], d: 'fast', e: 'exit' },
  press:    { kf: [{ transform: 'scale(1)' }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], d: 'fast' },
  pulse:    { kf: [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], d: 'normal', e: 'spring' },
  bounce:   { kf: [{ transform: 'translateY(0)' }, { transform: 'translateY(-10px)' }, { transform: 'translateY(0)' }], d: 'normal', e: 'spring' },
  wiggle:   { kf: [0, -8, 8, -5, 5, 0].map((r) => ({ transform: `rotate(${r}deg)` })), d: 'slow' },
  shake:    { kf: [0, -14, 14, -10, 10, -5, 5, 0].map((x) => ({ transform: `translateX(${x}px)` })), d: 'slow' },
  success:  {
    kf: [
      { transform: 'scale(.4) rotate(-20deg)', opacity: 0 },
      { transform: 'scale(1.15) rotate(5deg)', opacity: 1, offset: 0.6 },
      { transform: 'scale(1) rotate(0)', opacity: 1 },
    ],
    d: 'slow', e: 'standard',
  },
};

export class Animator {
  constructor(config) {
    this.configure(config);
    this._motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  }

  configure(config) {
    this.config = JSON.parse(JSON.stringify(config));
  }

  setEnabled(enabled) {
    this.config.enabled = enabled;
    document.documentElement.classList.toggle('no-motion', !enabled);
  }

  get reduced() {
    return !this.config.enabled || this._motionQuery.matches;
  }

  duration(name) {
    return this.reduced ? 0 : (this.config.durations[name] ?? name);
  }

  easing(name) {
    return this.config.easings[name] ?? name;
  }

  /** Play a preset (or raw keyframes) on an element. Resolves when finished. */
  play(el, preset, { duration, easing, delay = 0, fill = 'none' } = {}) {
    if (!el || !el.animate) return Promise.resolve();
    const p = typeof preset === 'string' ? PRESETS[preset] : { kf: preset };
    if (!p) { console.warn('Unknown animation', preset); return Promise.resolve(); }
    // A finished animation with fill 'forwards' keeps overriding the element's style
    // forever. Drop those before starting a new one, otherwise the old end state
    // (e.g. "slid out of view") comes back as soon as the new animation ends.
    for (const old of el.getAnimations()) {
      if (old.playState === 'finished') old.cancel();
    }
    const anim = el.animate(p.kf, {
      duration: this.reduced ? 0 : (typeof duration === 'number' ? duration : this.duration(duration ?? p.d ?? 'normal')),
      easing: this.easing(easing ?? p.e ?? 'standard'),
      delay: this.reduced ? 0 : delay,
      fill,
    });
    return anim.finished.catch(() => {});
  }

  enter(el, preset = 'popIn', opts) { return this.play(el, preset, opts); }

  async exit(el, preset = 'popOut', opts) {
    await this.play(el, preset, { fill: 'forwards', ...opts });
    el.remove();
  }

  stagger(elements, preset = 'popIn', step = this.config.stagger) {
    return Promise.all([...elements].map((el, i) => this.play(el, preset, { delay: i * step })));
  }

  /**
   * FLIP layout animation: records element positions, runs `mutate`,
   * then animates every element from its old position to the new one.
   */
  flip(elements, mutate) {
    const els = [...elements];
    const first = new Map(els.map((el) => [el, el.getBoundingClientRect()]));
    mutate();
    if (this.reduced) return;
    for (const el of els) {
      if (!el.isConnected) continue;
      const a = first.get(el);
      const b = el.getBoundingClientRect();
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: this.duration('normal'),
        easing: this.easing('standard'),
      });
    }
  }

  /** Move a (fixed-position) element onto another element's rectangle, shrinking it. */
  flyTo(el, target, { shrink = true } = {}) {
    const a = el.getBoundingClientRect();
    const b = target instanceof DOMRect ? target : target.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const scale = shrink ? 0.2 : Math.min(b.width / a.width, b.height / a.height);
    const current = getComputedStyle(el).transform;
    const base = current === 'none' ? '' : current;
    return this.play(el, [
      { transform: `${base}`, opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) ${base} scale(${scale})`, opacity: shrink ? 0 : 1 },
    ], { duration: 'normal', easing: 'standard', fill: 'forwards' });
  }
}

export const animator = new Animator(CONFIG.animation);
