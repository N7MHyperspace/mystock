import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { hsvToRgb, paint, parseHex, rgbToHsv, toHex } from '../core/colors.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, TextField } from './controls.js';
import { Modal } from './Modal.js';

const RECENT_KEY = 'mystock.recentColors';
const RECENT_MAX = 8;

function recentColors() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((c) => parseHex(c)).slice(0, RECENT_MAX) : [];
  } catch { return []; }
}

function rememberColor(hex) {
  const list = [hex, ...recentColors().filter((c) => c !== hex)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

/**
 * The app's own color chooser (the system one is poor on tablets): a saturation / brightness
 * square, a hue bar, preset and recent colors, the hex code, and the old color next to the new.
 * ColorDialog.ask({ value, title, onInput }) resolves with '#RRGGBB', or null when cancelled.
 * onInput(hex) is called while choosing (live preview); on cancel it is called with the old color.
 * Drawn with CSS gradients only (cheap on slow tablets); updates are grouped per frame.
 */
export class ColorDialog extends Modal {
  static ask(props) {
    return new ColorDialog({ ...props, className: 'color-sheet' }).open();
  }

  buildContent() {
    const { title, value } = this.props;
    this.original = (parseHex(value) ? value : CONFIG.entityColors[0]).toUpperCase();
    this.hsv = rgbToHsv(parseHex(this.original));

    this.areaThumb = h('span', { class: 'cd-thumb' });
    this.area = h('div', { class: 'cd-area', tabindex: '0', role: 'slider', 'aria-label': t('colorShade') }, this.areaThumb);
    this.hueThumb = h('span', { class: 'cd-thumb' });
    this.hue = h('div', { class: 'cd-hue', tabindex: '0', role: 'slider', 'aria-label': t('colorHue'), 'aria-valuemin': '0', 'aria-valuemax': '360' }, this.hueThumb);
    this.drag(this.area, (x, y) => { this.hsv[1] = x; this.hsv[2] = 1 - y; });
    this.drag(this.hue, (x) => { this.hsv[0] = Math.min(359.9, x * 360); });
    this.keys(this.area, (dx, dy) => { this.hsv[1] = clamp(this.hsv[1] + dx * 0.02); this.hsv[2] = clamp(this.hsv[2] - dy * 0.02); });
    this.keys(this.hue, (dx) => { this.hsv[0] = (this.hsv[0] + dx * 3 + 360) % 360; });

    this.before = paint(h('button', { type: 'button', class: 'cd-before', 'aria-label': t('colorBefore'), 'data-tip': t('colorBefore') }, icon('undo')), this.original);
    this.listen(this.before, 'click', () => this.setHex(this.original));
    this.after = h('span', { class: 'cd-after' }, icon('check'));
    this.hex = this.adopt(new TextField({
      icon: 'tag', label: '#RRGGBB', maxLength: 7, className: 'cd-hex',
      onInput: (v) => { const x = v.startsWith('#') ? v : `#${v}`; if (parseHex(x) && x.length === 7) this.setHex(x.toUpperCase(), false); },
      onEnter: () => this.confirm(),
    }));

    const swatch = (hex) => {
      const b = paint(h('button', { type: 'button', class: 'cd-swatch', 'aria-label': hex, 'data-tip': hex }), hex);
      this.listen(b, 'click', () => { this.setHex(hex); animator.play(b, 'pulse', { duration: 'fast' }); });
      return b;
    };
    const presets = [...new Set(CONFIG.entityColors.map((c) => c.toUpperCase()))];
    const recent = recentColors().filter((c) => !presets.includes(c));

    this.paint();
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, title ?? t('customColor')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('cancel'), onClick: () => this.cancel() }))),
      this.area,
      this.hue,
      h('div', { class: 'cd-row' }, h('div', { class: 'cd-compare' }, this.before, this.after), this.hex),
      h('div', { class: 'cd-swatches' }, presets.map(swatch)),
      recent.length ? h('div', { class: 'cd-swatches cd-recent' }, icon('history', 'cd-recent-icon'), recent.map(swatch)) : null,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.cancel() })),
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('validate'), onClick: () => this.confirm() }))),
    ];
  }

  /** Touch / mouse dragging on a square or bar: set(x, y) with 0-1 coordinates. */
  drag(el, set) {
    const at = (e) => {
      const r = el.getBoundingClientRect();
      set(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
      this.changed();
    };
    this.listen(el, 'pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      el.focus({ preventScroll: true });
      this.dragging = el;
      at(e);
    });
    this.listen(el, 'pointermove', (e) => { if (this.dragging === el) at(e); });
    const end = () => { if (this.dragging === el) { this.dragging = null; this.emit(); } };
    this.listen(el, 'pointerup', end);
    this.listen(el, 'pointercancel', end);
  }

  keys(el, move) {
    this.listen(el, 'keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      move(...d.map((v) => v * (e.shiftKey ? 5 : 1)));
      this.changed();
      this.emit();
    });
  }

  get value() { return toHex(hsvToRgb(this.hsv)).toUpperCase(); }

  setHex(hex, updateField = true) {
    const [hue] = this.hsv;
    this.hsv = rgbToHsv(parseHex(hex));
    if (this.hsv[1] === 0 || this.hsv[2] === 0) this.hsv[0] = hue;   // grey / black: keep the hue bar where it was
    this.paint(updateField);
    this.emit();
  }

  /** Redraw on the next frame (pointermove can fire much faster than the screen). */
  changed() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); this.emitSoon(); });
  }

  paint(updateField = true) {
    const [hue, s, v] = this.hsv;
    const hex = this.value;
    this.area.style.backgroundColor = toHex(hsvToRgb([hue, 1, 1]));
    this.areaThumb.style.left = `${s * 100}%`;
    this.areaThumb.style.top = `${(1 - v) * 100}%`;
    this.areaThumb.style.background = hex;
    this.hueThumb.style.left = `${(hue / 360) * 100}%`;
    this.hueThumb.style.background = toHex(hsvToRgb([hue, 1, 1]));
    this.area.setAttribute('aria-valuetext', hex);
    this.hue.setAttribute('aria-valuenow', String(Math.round(hue)));
    paint(this.after, hex);
    if (updateField && this.hex) {
      void this.hex.element;   // components render lazily
      this.hex.value = hex;
    }
  }

  /** Live preview for the caller, at most every 120 ms while dragging. */
  emitSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit(); }, 120);
  }

  emit() {
    const hex = this.value;
    if (hex === this.lastEmitted) return;
    this.lastEmitted = hex;
    this.props.onInput?.(hex);
  }

  confirm() {
    const hex = this.value;
    rememberColor(hex);
    this.close(hex);
  }

  cancel() {
    this.close(null);
  }

  async close(value = null) {
    clearTimeout(this.emitTimer);
    if (this.frame) cancelAnimationFrame(this.frame);
    // Cancelled (button, Escape, backdrop): the live preview goes back to the old color.
    if (value === null && !this._closing && this.lastEmitted && this.lastEmitted !== this.original) {
      this.props.onInput?.(this.original);
    }
    return super.close(value);
  }
}

const clamp = (n) => Math.max(0, Math.min(1, n));
