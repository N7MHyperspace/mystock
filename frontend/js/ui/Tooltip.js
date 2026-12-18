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
 * Sources add lines computed when the tooltip shows (e.g. what a click does in the current mode):
 *   Tooltip.install({ sources: [{ selector: '[data-gestures]', lines: (el) => ['…'] }] })
 * The tooltip shows the element's `data-tip` first, then the sources' lines.
 */
export class Tooltip {
  static install({ root = document, sources = [] } = {}) {
    if (Tooltip.instance) return Tooltip.instance;
    Tooltip.instance = new Tooltip(root, sources);
    return Tooltip.instance;
  }

  constructor(root, sources = []) {
    this.root = root;
    this.sources = sources;
    this.selector = ['[data-tip]', '[title]', ...sources.map((s) => s.selector)].join(', ');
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

  /**
   * The tooltip text of `el`: its own description (left out when the same words are already
   * visible on it, unless cut off), then the lines of the sources that match it.
   */
  textOf(el) {
    const own = el.dataset.tip?.trim();
    const lines = [own && !Tooltip.visibleOn(el, own) ? own : ''];
    for (const s of this.sources) if (el.matches(s.selector)) lines.push(...s.lines(el));
    return lines.filter(Boolean).join('\n');
  }

  /** The nearest element under `node` that may have a tooltip, if it has one now. */
  find(node) {
    const el = node?.closest?.(this.selector);
    if (!el || el === document.body || el === document.documentElement) return null;
    if (el.hasAttribute('title')) {           // a native title: becomes ours (no browser tooltip)
      if (!el.dataset.tip) el.dataset.tip = el.getAttribute('title');
      el.removeAttribute('title');
    }
    return this.textOf(el) ? el : null;
  }

  onOver(e) {
    if (e.pointerType === 'touch' || document.body.classList.contains('is-dragging')) return;
    const el = this.find(e.target);
    if (el === this.target) return;
    this.hide();
    if (!el) return;
    this.target = el;
    // Moving from one tooltip to the next: no waiting again.
    const delay = Date.now() - this.lastHide < 500 ? 60 : (CONFIG.tooltipDelay ?? 450);
    this.timer = setTimeout(() => this.show(el), delay);
  }

  onFocus(e) {
    if (!e.target.matches?.(':focus-visible')) return;   // keyboard only, not mouse clicks
    const el = this.find(e.target);
    if (!el) return;
    this.hide();
    this.target = el;
    this.show(el);
  }

  /** True when `text` is already readable on `el` (a shown caption with the same words, not cut off). */
  static visibleOn(el, text) {
    const caption = el.querySelector?.('.btn-caption, .segment-caption, .ui-label, .room-name, .card-name, .row-name, .person-name');
    if (!caption || getComputedStyle(caption).display === 'none') return false;
    if (caption.textContent.trim().toLowerCase() !== text.toLowerCase()) return false;
    return caption.scrollWidth <= caption.clientWidth + 1;   // cut off ("…"): not readable
  }

  show(el) {
    if (!el.isConnected || this.target !== el) return;
    this.text.textContent = this.textOf(el);
    this.el.hidden = false;
    this.el.classList.remove('tooltip-in');
    this.place(el);
    void this.el.offsetWidth;            // restart the appear transition
    this.el.classList.add('tooltip-in');
    // Screen readers: describe, unless the tip only repeats the element's label.
    if (el.getAttribute('aria-label') !== this.text.textContent) el.setAttribute('aria-describedby', this.el.id);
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
