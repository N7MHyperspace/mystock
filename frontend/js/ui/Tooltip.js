import { CONFIG } from '../config.js';
import { h } from '../core/dom.js';

/**
 * Tooltips for the whole page: one bubble, in the palette colors, shown for any element with a
 * `data-tip` attribute (a stray `title` is converted, so the browser's own tooltip never shows).
 *
 * Rules, the same everywhere:
 *  - mouse: after `CONFIG.tooltipDelay` ms of hovering; almost at once when moving from one
 *    tooltip to the next; keyboard: as soon as an element gets keyboard focus;
 *  - never on touch (a long press picks things up), never while dragging;
 *  - not when the same words are already visible (a button showing its caption), unless cut off;
 *  - hidden on click, scroll, Escape, or when the element goes away.
 * Set a tip with `el.dataset.tip = 'text'` (or `'data-tip': text` in h()); '' or none = no tooltip.
 */
export class Tooltip {
  static install(root = document) {
    if (Tooltip.instance) return Tooltip.instance;
    Tooltip.instance = new Tooltip(root);
    return Tooltip.instance;
  }

  constructor(root) {
    this.root = root;
    this.target = null;
    this.timer = null;
    this.lastHide = 0;
    this.text = h('span', { class: 'tooltip-text' });
    this.arrow = h('span', { class: 'tooltip-arrow' });
    this.el = h('div', { class: 'tooltip', role: 'tooltip', id: 'app-tooltip', hidden: true }, this.text, this.arrow);
    document.body.appendChild(this.el);

    const on = (type, fn, opts) => root.addEventListener(type, fn, opts);
    on('pointerover', (e) => this.onOver(e));
    on('pointerout', (e) => { if (this.target && !this.target.contains(e.relatedTarget)) this.hide(); });
    on('pointerdown', () => this.hide(), true);
    on('focusin', (e) => this.onFocus(e));
    on('focusout', () => this.hide());
    on('keydown', (e) => { if (e.key === 'Escape') this.hide(); });
    window.addEventListener('scroll', () => this.hide(), true);
    window.addEventListener('resize', () => this.hide());
  }

  /** The element holding a tip under `node`; a native `title` is turned into a `data-tip`. */
  static find(node) {
    const el = node?.closest?.('[data-tip], [title]');
    if (!el || el === document.documentElement || el === document.body) return null;
    if (el.hasAttribute('title')) {
      if (!el.dataset.tip) el.dataset.tip = el.getAttribute('title');
      el.removeAttribute('title');
    }
    return el.dataset.tip ? el : null;
  }

  onOver(e) {
    if (e.pointerType === 'touch' || document.body.classList.contains('is-dragging')) return;
    const el = Tooltip.find(e.target);
    if (el === this.target) return;
    this.hide();
    if (!el || !Tooltip.useful(el)) return;
    this.target = el;
    // Moving from one tooltip to the next: no waiting again.
    const delay = Date.now() - this.lastHide < 500 ? 60 : (CONFIG.tooltipDelay ?? 450);
    this.timer = setTimeout(() => this.show(el), delay);
  }

  onFocus(e) {
    if (!e.target.matches?.(':focus-visible')) return;   // keyboard only, not mouse clicks
    const el = Tooltip.find(e.target);
    if (!el || !Tooltip.useful(el)) return;
    this.hide();
    this.target = el;
    this.show(el);
  }

  /** False when the words are already visible on the element (and not cut off). */
  static useful(el) {
    const tip = el.dataset.tip.trim().toLowerCase();
    const caption = el.querySelector?.('.btn-caption, .segment-caption, .ui-label, .room-name, .card-name, .row-name, .person-name');
    const shown = caption && getComputedStyle(caption).display !== 'none' ? caption : null;
    if (shown && shown.textContent.trim().toLowerCase() === tip) {
      return shown.scrollWidth > shown.clientWidth + 1;   // only if the caption is cut off ("…")
    }
    return true;
  }

  show(el) {
    if (!el.isConnected || this.target !== el) return;
    this.text.textContent = el.dataset.tip;
    this.el.hidden = false;
    this.el.classList.remove('tooltip-in');
    this.place(el);
    void this.el.offsetWidth;            // restart the appear transition
    this.el.classList.add('tooltip-in');
    // Screen readers: describe, unless the tip only repeats the element's label.
    if (el.getAttribute('aria-label') !== el.dataset.tip) el.setAttribute('aria-describedby', this.el.id);
  }

  place(el) {
    const r = el.getBoundingClientRect();
    const t = this.el.getBoundingClientRect();
    const gap = 10;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    let below = r.top - t.height - gap < 6;            // no room above: below the element
    let top = below ? r.bottom + gap : r.top - t.height - gap;
    if (below && top + t.height > window.innerHeight - 6) { below = false; top = Math.max(6, r.top - t.height - gap); }
    const center = r.left + r.width / 2;
    const left = Math.min(Math.max(6, center - t.width / 2), vw - t.width - 6);
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
    this.el.classList.toggle('tooltip-below', below);
    this.arrow.style.left = `${Math.round(Math.min(Math.max(12, center - left), t.width - 12))}px`;
  }

  hide() {
    clearTimeout(this.timer);
    if (!this.el.hidden) this.lastHide = Date.now();
    this.el.hidden = true;
    this.el.classList.remove('tooltip-in');
    if (this.target?.getAttribute('aria-describedby') === this.el.id) this.target.removeAttribute('aria-describedby');
    this.target = null;
  }
}
