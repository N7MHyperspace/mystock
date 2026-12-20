import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { formatQty, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';

/**
 * Big flat button: an icon plus a word under it (or beside it with captionSide).
 * `caption: false` keeps it icon-only (the label is then only for accessibility).
 */
export class IconButton extends Component {
  render() {
    const { icon: name, variant = 'primary', size = 'm', label = '', className = '', onClick, caption = true, captionSide = false } = this.props;
    this._icon = icon(name);
    const showCaption = caption && Boolean(label);
    this._caption = showCaption ? h('span', { class: 'btn-caption' }, label) : null;
    const btn = h('button', {
      type: 'button',
      class: ['btn', `btn-${variant}`, `btn-${size}`, showCaption && 'has-caption', captionSide && 'caption-side', className],
      'aria-label': label,
      'data-tip': label,
    }, this._icon, this._caption);
    this.listen(btn, 'click', (e) => {
      animator.play(btn, 'press');
      onClick?.(e, this);
    });
    return btn;
  }

  setIcon(name) { this._icon.textContent = name; }
  setCaption(text) { if (this._caption) this._caption.textContent = text; this.element.setAttribute('aria-label', text); this.element.dataset.tip = text; }
  /** Tooltip different from the caption (e.g. what a click will do). */
  setTip(text) { this.element.dataset.tip = text; }
  setDisabled(disabled) { this.element.disabled = disabled; }
  setActive(active) { this.element.classList.toggle('active', active); }
}

/** Text input or textarea with a leading icon instead of a text label. */
export class TextField extends Component {
  render() {
    const { icon: name, value = '', multiline = false, maxLength = 200, label = '', inputmode, className = '' } = this.props;
    this.input = h(multiline ? 'textarea' : 'input', {
      class: 'field-input',
      'aria-label': label,
      placeholder: label,
      maxlength: maxLength,
      ...(multiline ? { rows: 3 } : { type: 'text' }),
      ...(inputmode ? { inputmode } : {}),
      autocomplete: 'off',
      spellcheck: multiline ? 'true' : 'false',
    });
    this.input.value = value ?? '';
    this.listen(this.input, 'input', () => this.props.onInput?.(this.value));
    this.listen(this.input, 'change', () => this.props.onCommit?.(this.value));
    if (multiline && this.props.grow === false) {
      // Sized by its container (full text editor): no auto-grow, it scrolls inside.
    } else if (multiline) {
      // Enter adds a new line; the box grows with its text (then scrolls).
      this.listen(this.input, 'input', () => this.autoGrow());
      requestAnimationFrame(() => this.autoGrow());
    } else {
      this.listen(this.input, 'keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); this.input.blur(); this.props.onEnter?.(this.value); }
      });
    }
    return h('label', { class: ['field', multiline && 'field-multiline', className] },
      name ? icon(name, 'field-icon') : null, this.input);
  }

  /** Trimmed text; multi-line text keeps its inner line breaks (\r\n normalised, trailing spaces removed). */
  get value() {
    const v = this.input.value;
    return this.props.multiline ? v.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim() : v.trim();
  }
  set value(v) {
    if (document.activeElement === this.input) return;
    this.input.value = v ?? '';
    if (this.props.multiline) this.autoGrow();
  }

  autoGrow() {
    const el = this.input;
    if (!el.isConnected) return;
    // Measuring needs height:auto for a moment, which makes the sheet around jump: keep the
    // scroll positions of the parents. Max height from the CSS (smaller when the keyboard is open).
    const scrollers = [];
    for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop) scrollers.push([p, p.scrollTop]);
    const max = parseFloat(getComputedStyle(el).maxHeight) || 360;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
    for (const [p, top] of scrollers) p.scrollTop = top;
  }
  focus() { this.input.focus(); }

  invalid() {
    this.element.classList.add('invalid');
    animator.play(this.element, 'shake');
    this.input.focus();
    setTimeout(() => this.element.classList.remove('invalid'), 1200);
  }
}

/** Row of big icon toggles, one of which is selected. */
export class SegmentedControl extends Component {
  render() {
    this.buttons = new Map();
    const el = h('div', { class: ['segmented', this.props.className], role: 'radiogroup' });
    for (const opt of this.props.options) {
      const btn = h('button', {
        type: 'button', class: 'segment', role: 'radio', 'aria-label': opt.label ?? opt.value, 'data-tip': opt.label ?? '',
      }, opt.icon ? icon(opt.icon) : h('span', { class: 'segment-text' }, opt.text ?? opt.value),
      opt.caption ? h('span', { class: 'segment-caption' }, opt.caption) : null);
      this.listen(btn, 'click', () => {
        if (this.value === opt.value) return;
        this.select(opt.value);
        animator.play(btn, 'pulse');
        this.props.onChange?.(opt.value);
      });
      this.buttons.set(opt.value, btn);
      el.appendChild(btn);
    }
    this.select(this.props.value);
    return el;
  }

  select(value) {
    this.value = value;
    for (const [v, btn] of this.buttons) {
      btn.classList.toggle('active', v === value);
      btn.setAttribute('aria-checked', String(v === value));
    }
  }
}

const STEPS = { pcs: 1, g: 10, kg: 0.1, lb: 0.1, oz: 1, mm: 10, cm: 1, m: 0.1, in: 1, ft: 0.5,
  ml: 10, cl: 1, l: 0.1, 'fl oz': 1, gal: 0.1, 'cm²': 10, 'm²': 0.1, 'ft²': 1 };

/** − value unit + control. Hold a button to repeat. */
export class Stepper extends Component {
  render() {
    const { compact = false } = this.props;
    this.value = Number(this.props.value) || 0;
    this.input = h('input', { class: 'stepper-value', type: 'text', inputmode: 'decimal', 'aria-label': t('quantity') });
    this.unitEl = h('span', { class: 'stepper-unit' });
    const minus = this._repeatButton('remove', -1);
    const plus = this._repeatButton('add', +1);
    this.listen(this.input, 'change', () => {
      const parsed = parseFloat(this.input.value.replace(',', '.'));
      this.setValue(Number.isFinite(parsed) ? parsed : this.value, false);
    });
    this.listen(this.input, 'focus', () => this.input.select());
    this.listen(this.input, 'keydown', (e) => { if (e.key === 'Enter') this.input.blur(); });
    const el = h('div', { class: ['stepper', compact && 'stepper-compact'], 'data-no-drag': '' },
      minus, h('div', { class: 'stepper-display' }, this.input, this.unitEl), plus);
    this.setUnit(this.props.type ?? 'count', this.props.unit ?? 'pcs');
    return el;
  }

  _repeatButton(name, dir) {
    const btn = h('button', { type: 'button', class: 'btn btn-secondary stepper-btn', 'aria-label': t(dir > 0 ? 'more' : 'less'), 'data-tip': t(dir > 0 ? 'more' : 'less') }, icon(name));
    let timer = null;
    let count = 0;
    const stop = () => { clearTimeout(timer); timer = null; };
    const tick = () => {
      count += 1;
      this.setValue(this.value + dir * this.step * (count > 10 ? 10 : 1), false);
      timer = setTimeout(tick, count > 3 ? 70 : 160);
    };
    this.listen(btn, 'pointerdown', (e) => {
      e.preventDefault();
      count = 0;
      this.setValue(this.value + dir * this.step, false);
      animator.play(btn, 'press');
      animator.play(this.input, 'pulse', { duration: 'fast' });
      timer = setTimeout(tick, 420);
    });
    for (const evt of ['pointerup', 'pointerleave', 'pointercancel']) this.listen(btn, evt, stop);
    this.addCleanup(stop);
    return btn;
  }

  setUnit(type, unit) {
    this.type = type;
    this.unit = unit;
    this.step = STEPS[unit] ?? 1;
    this.unitEl.textContent = unit === 'pcs' ? '' : unit;
    this.unitEl.hidden = unit === 'pcs';
    this.setValue(this.value, true);
  }

  setValue(v, silent = true) {
    let next = Math.max(0, Number(v) || 0);
    next = this.type === 'count' ? Math.round(next) : Math.round(next * 1000) / 1000;
    const changed = next !== this.value;
    this.value = next;
    if (document.activeElement !== this.input || !silent) this.input.value = formatQty(next, this.type);
    if (!silent && changed) this.props.onChange?.(next);
  }
}

/** Inline toast bubble (icon first). */
export class Toast extends Component {
  static show(iconName, { variant = 'primary', text = '', duration = 2200 } = {}) {
    let host = document.querySelector('.toast-host');
    if (!host) host = document.body.appendChild(h('div', { class: 'toast-host', 'aria-live': 'polite' }));
    const toast = new Toast({ icon: iconName, variant, text });
    toast.mount(host, { animate: 'slideUp' });
    setTimeout(() => toast.unmount({ animate: 'fadeOut' }), duration);
    return toast;
  }

  render() {
    return h('div', { class: ['toast', `toast-${this.props.variant}`], role: 'status' },
      icon(this.props.icon), this.props.text ? h('span', { class: 'toast-text' }, this.props.text) : null);
  }
}
