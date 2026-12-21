import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { fill, h, icon } from '../core/dom.js';
import { LANG, t } from '../core/i18n.js';

const STORAGE_KEY = 'mystock.keyboard';   // 'on' / 'off' per device; absent = CONFIG.onScreenKeyboard
const LAYOUT_KEY = 'mystock.kbLayout';   // 'azerty' / 'qwerty' per device; absent = from the language
const HOLD_MS = 550;                      // long press on the space bar: change the letters layout
const FIELD = 'input:not([type]), input[type="text"], input[type="search"], textarea';

/*
 * Layouts. A row is a list of: a string (one key per character), { gap: w } (empty space),
 * or a special key { k: 'back' | 'enter' | 'shift' | 'switch' | 'space' | 'hide' | 'left' | 'right', w }.
 * w = width in keys. Every row of a layout adds up to the same width, so the keys line up
 * and each row starts a little further right, in a diagonal, like a real keyboard.
 */
const LAYOUTS = {
  azerty: [   // 11.5 keys wide
    ['azertyuiop', { k: 'back', w: 1.5 }],
    [{ gap: 0.5 }, 'qsdfghjklm', { k: 'enter', w: 1 }],
    [{ k: 'shift', w: 1.5 }, 'wxcvbn', "',.-"],
    [{ k: 'switch', w: 1.5 }, { k: 'left', w: 1 }, { k: 'space', w: 5.5 }, { k: 'right', w: 1 }, '?', { k: 'hide', w: 1.5 }],
  ],
  qwerty: [   // 11 keys wide
    ['qwertyuiop', { k: 'back', w: 1 }],
    [{ gap: 0.5 }, 'asdfghjkl', { k: 'enter', w: 1.5 }],
    [{ k: 'shift', w: 1 }, 'zxcvbnm', ",.'"],
    [{ k: 'switch', w: 1.5 }, { k: 'left', w: 1 }, { k: 'space', w: 5 }, { k: 'right', w: 1 }, '?', { k: 'hide', w: 1.5 }],
  ],
  symbols: [   // 11 keys wide
    ['1234567890', { k: 'back', w: 1 }],
    [{ gap: 0.5 }, '-/()&@?!+', { k: 'enter', w: 1.5 }],
    [{ gap: 1.5 }, 'éèêàçùô%#', { gap: 0.5 }],
    [{ k: 'switch', w: 1.5 }, { k: 'left', w: 1 }, ',', { k: 'space', w: 4 }, '.', { k: 'right', w: 1 }, { k: 'hide', w: 1.5 }],
  ],
};
const DECIMAL = LANG === 'fr' ? ',' : '.';

/**
 * The app's own keyboard, used instead of the phone/tablet keyboard (big keys, always the same).
 * Fields get inputmode="none", so the system keyboard stays hidden while the caret, selection
 * and a physical keyboard keep working. It slides up when a text field gets the focus and
 * goes away when the focus leaves; the page is shortened by its height so the field stays visible.
 * Fields with inputmode="decimal"/"numeric" get a number pad. A field (or any of its parents)
 * with data-no-osk keeps the system keyboard.
 */
class OnScreenKeyboard {
  install() {
    if (this.el) return;
    this.target = null;
    this.page = 'letters';
    this.shift = 'off';            // 'off' | 'once' (next letter) | 'lock'
    this.el = h('div', { class: 'osk', 'aria-hidden': 'true' });
    // Keep the focus in the field whatever is touched on the keyboard.
    this.el.addEventListener('pointerdown', (e) => e.preventDefault());
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    document.body.appendChild(this.el);

    document.addEventListener('pointerdown', (e) => this.prepare(e.target), true);
    document.addEventListener('focusin', (e) => {
      this.prepare(e.target);
      if (this.enabled && this.isField(e.target)) this.show(e.target);
    });
    document.addEventListener('focusout', () => setTimeout(() => {
      if (!this.isField(document.activeElement) || !this.enabled) this.hide();
    }, 0));
    // A field removed while focused (dialog closed) does not always send focusout.
    setInterval(() => {
      if (this.target && (!this.target.isConnected || document.activeElement !== this.target)) this.hide();
    }, 300);
  }

  /** On for this device? Saved choice, else config: 'auto' = touch screens without a mouse. */
  get enabled() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return saved === 'on';
    const mode = CONFIG.onScreenKeyboard ?? 'auto';
    if (mode !== 'auto') return Boolean(mode);
    return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  }

  setEnabled(on) {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    const field = document.activeElement;
    if (this.isField(field)) {
      this.prepare(field);
      if (on) this.show(field); else { this.hide(); field.blur(); }
    }
  }

  isField(el) {
    return Boolean(el && el.matches && el.matches(FIELD) && !el.readOnly && !el.disabled && !el.closest('[data-no-osk]'));
  }

  /** Before the field gets the focus: hide (or give back) the system keyboard. */
  prepare(el) {
    if (!this.isField(el)) return;
    if (this.enabled) {
      if (el.dataset.oskMode === undefined) {
        el.dataset.oskMode = el.getAttribute('inputmode') || 'text';
        el.setAttribute('inputmode', 'none');
      }
    } else if (el.dataset.oskMode !== undefined) {
      if (el.dataset.oskMode === 'text') el.removeAttribute('inputmode'); else el.setAttribute('inputmode', el.dataset.oskMode);
      delete el.dataset.oskMode;
    }
  }

  show(el) {
    const numeric = /^(decimal|numeric)$/.test(el.dataset.oskMode);
    const changed = el !== this.target;
    this.target = el;
    this.multiline = el.tagName === 'TEXTAREA';
    if (changed) {
      this.layout = numeric ? 'numbers' : 'text';
      this.page = 'letters';
      this.shift = 'off';
      this.autoShift();
      this.build();
    }
    if (!this.el.classList.contains('open')) {
      this.el.classList.add('open');
      this.el.setAttribute('aria-hidden', 'false');
    }
    this.reserveSpace();
  }

  hide() {
    if (!this.target) return;
    this.target = null;
    clearTimeout(this.repeat);
    this.el.classList.remove('open');
    this.el.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('osk-open');
  }

  /** Shorten the page by the keyboard's height, then bring the field into view. */
  reserveSpace() {
    const root = document.documentElement;
    root.style.setProperty('--osk-h', `${this.el.offsetHeight}px`);
    root.classList.add('osk-open');
    requestAnimationFrame(() => this.target?.scrollIntoView({ block: 'nearest' }));
  }

  // ---------------------------------------------------------------- keys

  /** Letters layout of this device: saved choice, else AZERTY in French, QWERTY otherwise. */
  get letters() {
    const saved = localStorage.getItem(LAYOUT_KEY);
    return LAYOUTS[saved] && saved !== 'symbols' ? saved : (LANG === 'fr' ? 'azerty' : 'qwerty');
  }

  /** Long press on the space bar: AZERTY <-> QWERTY. */
  switchLetters() {
    localStorage.setItem(LAYOUT_KEY, this.letters === 'azerty' ? 'qwerty' : 'azerty');
    this.page = 'letters';
    this.build();
    animator.play(this.el.querySelector('.osk-space'), 'pulse');
  }

  /**
   * hold (optional): a long press does hold() instead; press() then runs on release only if
   * the key was not held.
   */
  key(content, { cls = '', label, press, repeat = false, wide, hold = null } = {}) {
    const b = h('button', { type: 'button', tabindex: '-1', class: ['osk-key', cls], 'aria-label': label ?? content },
      typeof content === 'string' ? content : content);
    if (wide) b.style.flexGrow = String(wide);
    if (hold) {
      let timer = null;
      let held = false;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        animator.play(b, 'press', { duration: 'fast' });
        held = false;
        clearTimeout(timer);
        timer = setTimeout(() => { held = true; timer = null; hold(); }, HOLD_MS);
      });
      b.addEventListener('pointerup', () => { if (timer) { clearTimeout(timer); timer = null; if (!held) press(); } });
      for (const evt of ['pointerleave', 'pointercancel']) b.addEventListener(evt, () => { clearTimeout(timer); timer = null; });
      return b;
    }
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      animator.play(b, 'press', { duration: 'fast' });
      press();
      if (repeat) {
        const again = (delay) => { this.repeat = setTimeout(() => { press(); again(60); }, delay); };
        again(450);
      }
    });
    const stop = () => clearTimeout(this.repeat);
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointerleave', stop);
    b.addEventListener('pointercancel', stop);
    return b;
  }

  build() {
    const back = () => this.key(icon('backspace'), { cls: 'osk-fn', label: t('erase'), press: () => this.erase(), repeat: true, wide: 1.5 });
    const enter = () => this.key(icon(this.multiline ? 'keyboard_return' : 'check'), {
      cls: 'osk-enter', label: this.multiline ? t('kbNewLine') : t('validate'), press: () => this.enter(), wide: 1.5,
    });
    const hide = () => this.key(icon('keyboard_hide'), { cls: 'osk-fn', label: t('kbHide'), press: () => this.target?.blur() });
    const char = (c) => this.key(c, { press: () => this.type(c) });

    if (this.layout === 'numbers') {
      this.el.className = `osk osk-numbers${this.el.classList.contains('open') ? ' open' : ''}`;
      fill(this.el, h('div', { class: 'osk-pad' },
        ...'789'.split('').map(char), back(),
        ...'456'.split('').map(char), char('-'),
        ...'123'.split('').map(char), enter(),
        hide(), char('0'), char(DECIMAL)));
      return;
    }

    this.el.className = `osk osk-text${this.el.classList.contains('open') ? ' open' : ''}`;
    const letters = this.page === 'letters';
    const upper = letters && this.shift !== 'off';
    const special = {
      back: (w) => this.key(icon('backspace'), { cls: 'osk-fn', label: t('erase'), press: () => this.erase(), repeat: true, wide: w }),
      enter: (w) => this.key(icon(this.multiline ? 'keyboard_return' : 'check'), {
        cls: 'osk-enter', label: this.multiline ? t('kbNewLine') : t('validate'), press: () => this.enter(), wide: w,
      }),
      hide: (w) => this.key(icon('keyboard_hide'), { cls: 'osk-fn', label: t('kbHide'), press: () => this.target?.blur(), wide: w }),
      shift: (w) => this.key(icon(this.shift === 'lock' ? 'keyboard_capslock' : 'shift'), {
        cls: ['osk-fn', 'osk-shift', this.shift !== 'off' && 'on'].filter(Boolean).join(' '),
        label: t('kbShift'), press: () => this.toggleShift(), wide: w,
      }),
      switch: (w) => this.key(letters ? '123' : 'ABC', {
        cls: 'osk-fn osk-switch', label: t(letters ? 'digits' : 'letters'),
        press: () => { this.page = letters ? 'symbols' : 'letters'; this.build(); }, wide: w,
      }),
      left: (w) => this.key(icon('chevron_left'), { cls: 'osk-fn', label: t('kbLeft'), press: () => this.moveCaret(-1), repeat: true, wide: w }),
      right: (w) => this.key(icon('chevron_right'), { cls: 'osk-fn', label: t('kbRight'), press: () => this.moveCaret(1), repeat: true, wide: w }),
      // Tap: a space. Hold: AZERTY / QWERTY (the name of the layout is written on it).
      space: (w) => this.key(h('span', { class: 'osk-space-in' }, icon('space_bar'), h('span', { class: 'osk-layout' }, this.letters.toUpperCase())), {
        cls: 'osk-space', label: `${t('kbSpace')} · ${t('kbHoldLayout')}`, press: () => this.type(' '), hold: () => this.switchLetters(), wide: w,
      }),
    };
    const layout = letters ? LAYOUTS[this.letters] : LAYOUTS.symbols;
    const rows = layout.map((row) => h('div', { class: 'osk-row' }, row.map((part) => {
      if (typeof part === 'string') {
        return part.split('').map((c) => {
          const b = this.key(upper && /\p{L}/u.test(c) ? c.toUpperCase() : c, { press: () => this.type(c) });
          return b;
        });
      }
      if (part.gap) return h('span', { class: 'osk-gap', style: { flexGrow: String(part.gap) } });
      return special[part.k](part.w);
    })));
    fill(this.el, ...rows);
  }

  toggleShift() {
    const now = Date.now();
    // Tap: next letter in capitals. Double tap: caps lock. Tap again: off.
    if (this.shift === 'once' && now - (this.shiftAt ?? 0) < 400) this.shift = 'lock';
    else this.shift = this.shift === 'off' ? 'once' : 'off';
    this.shiftAt = now;
    this.build();
  }

  /** Capital letter at the start of the field and of a sentence. */
  autoShift() {
    const el = this.target;
    if (!el || this.layout !== 'text' || this.shift === 'lock') return;
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const want = before.trim() === '' || /[.!?]\s+$/.test(before) || /\n$/.test(before) ? 'once' : 'off';
    if (want !== this.shift) { this.shift = want; this.build(); }
  }

  // ---------------------------------------------------------------- editing

  type(c) {
    if (!this.target) return;
    const text = this.page === 'letters' && this.shift !== 'off' ? c.toUpperCase() : c;
    this.insert(text);
    if (this.shift === 'once') { this.shift = 'off'; this.build(); }
    this.autoShift();
  }

  /** Cursor one character left (-1) or right (+1); a selection collapses to its side first. */
  moveCaret(dir) {
    const el = this.target;
    if (!el || el.selectionStart == null) return;
    const { selectionStart: a, selectionEnd: b } = el;
    let pos;
    if (a !== b) pos = dir < 0 ? a : b;
    else pos = Math.max(0, Math.min(el.value.length, a + dir));
    el.setSelectionRange(pos, pos);
    this.keepCaretVisible();
    this.autoShift();
  }

  /** In a multi-line field, keep the line being typed above the keyboard. */
  keepCaretVisible() {
    const el = this.target;
    if (!el || !this.multiline) return;
    requestAnimationFrame(() => {
      if (!this.target) return;
      // The browser scrolls the text box to the cursor; the box itself must be above the keyboard.
      const r = el.getBoundingClientRect();
      const limit = window.innerHeight - this.el.offsetHeight;
      if (r.bottom > limit || r.top < 0) el.scrollIntoView({ block: 'nearest' });
      if (el.selectionStart === el.value.length) el.scrollTop = el.scrollHeight;
    });
  }

  insert(text) {
    const el = this.target;
    this.keepCaretVisible();
    // execCommand edits like a real keystroke: input + change events, undo, maxlength.
    if (document.execCommand && document.execCommand('insertText', false, text)) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const max = el.maxLength > 0 ? el.maxLength : Infinity;
    if (el.value.length - (end - start) + text.length > max) return;
    el.setRangeText(text, start, end, 'end');
    this.changed(el);
  }

  erase() {
    const el = this.target;
    if (!el) return;
    this.keepCaretVisible();
    if (!(document.execCommand && document.execCommand('delete', false))) {
      let start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      if (start === end) start = Math.max(0, start - 1);
      if (start === end) return;
      el.setRangeText('', start, end, 'end');
      this.changed(el);
    }
    this.autoShift();
  }

  /** Fallback path: tell the app the value changed, now and when the field is left. */
  changed(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    if (!el.dataset.oskDirty) {
      el.dataset.oskDirty = '1';
      el.addEventListener('blur', () => {
        delete el.dataset.oskDirty;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, { once: true });
    }
  }

  enter() {
    const el = this.target;
    if (!el) return;
    if (this.multiline) { this.insert('\n'); this.autoShift(); return; }
    // Same as the Enter key: fields react to it (validate, search…); then the keyboard goes away.
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    if (document.activeElement === el) el.blur();
  }
}

export const osk = new OnScreenKeyboard();
