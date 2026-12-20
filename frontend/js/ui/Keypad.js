import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton } from './controls.js';
import { Modal } from './Modal.js';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const PIN_LIMITS = { numeric: { min: 4, max: 12 }, alnum: { min: 4, max: 32 } };

/**
 * Custom PIN keypad. mode 'numeric' = big 0-9 pad; mode 'alnum' = letters A-Z and digits
 * (switch with the ABC / 123 key) for stronger codes. The physical keyboard works too.
 * The code is shown as dots (eye key to reveal). onSubmit(value) is called by the ✓ key / Enter.
 */
export class Keypad extends Component {
  render() {
    const { mode = 'numeric' } = this.props;
    this.mode = mode;
    this.value = '';
    this.page = 'digits';
    this.reveal = false;
    this.limits = PIN_LIMITS[mode];

    this.dots = h('div', { class: 'pin-dots', 'aria-live': 'polite' });
    this.eye = h('button', { type: 'button', class: 'pin-eye', 'aria-label': t('showCode'), 'data-tip': t('showCode') }, icon('visibility'));
    this.listen(this.eye, 'click', () => { this.reveal = !this.reveal; this.eye.firstChild.textContent = this.reveal ? 'visibility_off' : 'visibility'; this.paint(); });
    this.keys = h('div', { class: ['keypad-keys', `keypad-${mode}`] });
    const el = h('div', { class: 'keypad' }, h('div', { class: 'pin-display' }, this.dots, this.eye), this.keys);
    this.listen(window, 'keydown', (e) => this.onKey(e));
    this.el = el;
    this.buildKeys();
    this.paint();
    return el;
  }

  key(label, { cls = '', aria, onPress, iconName } = {}) {
    // Icon keys (erase, confirm…) get a tooltip; letter and digit keys don't need one.
    const b = h('button', { type: 'button', class: ['key', cls], 'aria-label': aria ?? label, 'data-tip': iconName ? (aria ?? label) : null }, iconName ? icon(iconName) : label);
    // pointerdown: instant response on tablets (no 300 ms click delay, no focus steal)
    this.listen(b, 'pointerdown', (e) => { e.preventDefault(); animator.play(b, 'press', { duration: 'fast' }); onPress(); });
    this.listen(b, 'click', (e) => { if (e.detail === 0) onPress(); }); // keyboard activation (Enter/Space on the key)
    return b;
  }

  buildKeys() {
    const back = this.key('⌫', { cls: 'key-fn', aria: t('erase'), iconName: 'backspace', onPress: () => this.erase() });
    this.okKey = this.key('OK', { cls: 'key-ok', aria: t('validate'), iconName: 'check', onPress: () => this.submit() });
    const type = (c) => this.key(c, { onPress: () => this.type(c) });
    if (this.mode === 'alnum' && this.page === 'letters') {
      const toDigits = this.key('123', { cls: 'key-fn key-switch', aria: t('digits'), onPress: () => this.switchPage('digits') });
      this.keys.className = 'keypad-keys keypad-letters';
      fill(this.keys, ...LETTERS.map(type), toDigits, back, this.okKey);
    } else {
      const left = this.mode === 'alnum'
        ? this.key('ABC', { cls: 'key-fn key-switch', aria: t('letters'), onPress: () => this.switchPage('letters') })
        : back;
      const right = this.mode === 'alnum' ? back : this.okKey;
      this.keys.className = `keypad-keys keypad-digits ${this.mode === 'alnum' ? 'with-ok' : ''}`;
      fill(this.keys, ...DIGITS.map(type), left, type('0'), right, ...(this.mode === 'alnum' ? [this.okKey] : []));
    }
    this.paint();
  }

  switchPage(page) {
    this.page = page;
    this.buildKeys();
    animator.play(this.keys, 'fadeIn', { duration: 'fast' });
  }

  onKey(e) {
    if (this.props.isActive && !this.props.isActive()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') { e.preventDefault(); this.erase(); return; }
    if (e.key === 'Enter') { e.preventDefault(); this.submit(); return; }
    const c = e.key.length === 1 ? e.key.toUpperCase() : '';
    if (/[0-9]/.test(c) || (this.mode === 'alnum' && /[A-Z]/.test(c))) { e.preventDefault(); this.type(c); }
  }

  type(c) {
    if (this.busy || this.value.length >= this.limits.max) return;
    this.value += c;
    this.props.onChange?.(this.value);
    this.paint(true);
  }

  erase() {
    if (this.busy || !this.value) return;
    this.value = this.value.slice(0, -1);
    this.props.onChange?.(this.value);
    this.paint();
  }

  clear() {
    this.value = '';
    this.paint();
  }

  submit() {
    if (this.busy) return;
    if (this.value.length < this.limits.min) { this.shake(); return; }
    this.props.onSubmit?.(this.value);
  }

  setBusy(busy) {
    this.busy = busy;
    this.el.classList.toggle('busy', busy);
  }

  shake() {
    animator.play(this.dots, 'shake');
  }

  paint(added = false) {
    const n = this.value.length;
    const slots = Math.max(this.limits.min, n + (n < this.limits.max ? 1 : 0));
    fill(this.dots, ...Array.from({ length: slots }, (_, i) => h('span', {
      class: ['pin-dot', i < n && 'filled', i === n && 'current'],
    }, i < n && this.reveal ? this.value[i] : '')));
    if (added) animator.play(this.dots.children[n - 1], 'pulse', { duration: 'fast' });
    this.okKey?.classList.toggle('ready', n >= this.limits.min);
    this.dots.setAttribute('aria-label', t('nChars', { n }));
  }
}

/**
 * Keypad in a sheet. PinDialog.ask({ title, subtitle, mode, person, check }) resolves with the code,
 * or null if cancelled. check(code) may return an error text (shown, keypad cleared) or nothing (accepted).
 */
export class PinDialog extends Modal {
  static ask(props) {
    return new PinDialog({ ...props, className: 'pin-sheet' }).open();
  }

  buildContent() {
    const { title, subtitle, mode = 'numeric', head } = this.props;
    this.msg = h('div', { class: 'pin-msg ui-label' }, subtitle ?? '');
    this.pad = this.adopt(new Keypad({
      mode,
      isActive: () => Modal.stack[Modal.stack.length - 1] === this,
      onSubmit: (v) => this.submit(v),
      onChange: () => this.msg.classList.remove('error'),
    }));
    return [
      h('div', { class: 'pin-head' },
        head ?? null,
        h('div', { class: 'pin-title' }, title),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('cancel'), onClick: () => this.close(null) }))),
      this.msg,
      this.pad,
    ];
  }

  async submit(value) {
    const { check } = this.props;
    if (!check) { this.close(value); return; }
    this.pad.setBusy(true);
    let error;
    try { error = await check(value); } finally { this.pad.setBusy(false); }
    if (!error) { this.close(value); return; }
    this.msg.textContent = error;
    this.msg.classList.add('error');
    this.pad.shake();
    this.pad.clear();
  }
}

/** Choose a new PIN: pick the kind (digits / letters + digits), type it, then confirm it. Resolves { pin, mode } or null. */
export async function chooseNewPin({ mode: preset = null } = {}) {
  const mode = preset ?? await PinModeDialog.ask();
  if (!mode) return null;
  const first = await PinDialog.ask({ title: t('newPin'), subtitle: t('pinRule', PIN_LIMITS[mode]), mode });
  if (!first) return null;
  const again = await PinDialog.ask({
    title: t('confirmPin'), subtitle: t('typeAgain'), mode,
    check: (v) => (v === first ? null : t('pinMismatch')),
  });
  return again ? { pin: first, mode } : null;
}

/** Two big choices: digits only, or letters and digits. */
class PinModeDialog extends Modal {
  static ask() { return new PinModeDialog({ className: 'pin-mode-sheet' }).open(); }

  buildContent() {
    const choice = (mode, ic, title, sub) => {
      const b = h('button', { type: 'button', class: 'pin-mode-choice' }, icon(ic), h('span', { class: 'pin-mode-title' }, title), h('span', { class: 'pin-mode-sub' }, sub));
      this.listen(b, 'click', () => this.close(mode));
      return b;
    };
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, t('pinKind')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('cancel'), onClick: () => this.close(null) }))),
      h('div', { class: 'pin-mode-grid' },
        choice('numeric', 'dialpad', t('pinNumeric'), '1 2 3 4'),
        choice('alnum', 'keyboard', t('pinAlnum'), 'A 7 K 2 …')),
    ];
  }
}
