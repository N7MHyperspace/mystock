import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, Toast } from './controls.js';
import { SecretTap } from './DebugPanel.js';

const LENGTH = 8;
const ALLOWED = /[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/;

/**
 * Eight character boxes (XXXX-XXXX). One real (invisible) input sits on top of
 * the boxes, so typing, deleting, pasting, autofill and mobile keyboards all
 * behave natively.
 */
export class CodeInput extends Component {
  render() {
    this.cells = [];
    this.input = h('input', {
      class: 'code-hidden', maxlength: 12, inputmode: 'text', autocapitalize: 'characters',
      autocomplete: 'one-time-code', spellcheck: 'false', 'aria-label': t('enterCode'),
    });
    const el = h('div', { class: 'code-input' });
    for (let i = 0; i < LENGTH; i += 1) {
      if (i === LENGTH / 2) el.appendChild(h('span', { class: 'code-sep' }, icon('remove')));
      const cell = h('div', { class: 'code-box' });
      this.cells.push(cell);
      el.appendChild(cell);
    }
    el.appendChild(this.input);
    this.listen(this.input, 'input', () => this._sync());
    const toEnd = () => { const n = this.input.value.length; this.input.setSelectionRange(n, n); };
    this.listen(this.input, 'focus', () => { el.classList.add('focused'); toEnd(); });
    this.listen(this.input, 'blur', () => el.classList.remove('focused'));
    this.listen(this.input, 'click', toEnd);
    this.listen(this.input, 'keyup', toEnd);
    this.previous = '';
    this.el = el;
    this._sync();
    return el;
  }

  get value() {
    return this.input.value;
  }

  _sync() {
    const clean = this.input.value.toUpperCase().split('').filter((c) => ALLOWED.test(c)).join('').slice(0, LENGTH);
    this.input.value = clean;
    this.cells.forEach((cell, i) => {
      cell.textContent = clean[i] ?? '';
      cell.classList.toggle('filled', i < clean.length);
      cell.classList.toggle('current', i === Math.min(clean.length, LENGTH - 1));
      if (i >= this.previous.length && i < clean.length) {
        animator.play(cell, 'pulse', { duration: 'fast', delay: (i - this.previous.length) * 25 });
      }
    });
    this.previous = clean;
    if (clean.length === LENGTH) this.props.onComplete?.(clean);
  }

  focus() {
    this.input.focus();
  }

  /** Types a whole code at once (from an invitation link). */
  fill(code) {
    this.element;
    this.input.value = code;
    this._sync();
  }

  reset() {
    this.input.value = '';
    this._sync();
    this.focus();
  }

  setBusy(busy) {
    this.input.disabled = busy;
  }
}

/** Full screen login: a key, the code boxes, and icon feedback. */
export class LoginView extends Component {
  render() {
    this.badge = h('div', { class: 'login-badge' }, icon('key'));
    this.statusText = h('div', { class: 'login-text ui-label' }, t('enterCode'));
    this.code = this.adopt(new CodeInput({ onComplete: (v) => this.submit(v) }));
    if (this.props.onDebug) {
      const tap = new SecretTap(this.badge, { onTrigger: this.props.onDebug });
      this.addCleanup(() => tap.destroy());
    }
    this.card = h('div', { class: 'login-card' }, this.badge, this.statusText, this.code);
    this.el = h('main', { class: 'login-view' }, this.card);
    if (this.props.initialCode) this.askBrowser(this.props.initialCode);
    return this.el;
  }

  onMount() {
    animator.play(this.element.firstChild, 'slideUp');
    animator.play(this.badge, 'success');
    if (!this.invite) setTimeout(() => this.code.focus(), 100);
  }

  /**
   * Invitation link (…/#code=ABCD-EFGH). A code works once, for the browser that uses it:
   * ask first, so the person can open the link in another browser instead.
   */
  askBrowser(code) {
    this.invite = code;
    const link = `${location.origin}${location.pathname}#code=${code}`;
    this.code.element.hidden = true;
    this.setBadge('link', null, t('invite.question'));
    const codeChip = h('div', { class: 'invite-code' }, code.replace(/^(.{4})-?(.{4})$/, '$1-$2'));
    const note = h('p', { class: 'invite-note' }, t('invite.note'));
    const actions = h('div', { class: 'invite-actions' });
    const panel = h('div', { class: 'invite-panel' }, codeChip, note, actions);
    this.card.appendChild(panel);

    const useHere = () => {
      panel.remove();
      this.invite = null;
      this.code.element.hidden = false;
      this.setBadge('key');
      this.code.fill(code);                 // logs in (the boxes call submit when full)
    };
    const showLink = () => {
      this.setBadge('content_copy', null, t('invite.copyTitle'));
      const field = h('input', { class: 'invite-link', readonly: true, 'aria-label': t('invite.copyTitle'), props: { value: link } });
      this.listen(field, 'focus', () => field.select());
      const copy = new IconButton({ icon: 'content_copy', variant: 'primary', label: t('invite.copy'), captionSide: true,
        onClick: async () => {
          try { await navigator.clipboard.writeText(link); }
          catch { field.select(); document.execCommand?.('copy'); }
          copy.setIcon('check');
          Toast.show('content_copy', { text: t('invite.copied') });
        } });
      const back = new IconButton({ icon: 'login', variant: 'secondary', label: t('invite.useHereAfterAll'), captionSide: true, onClick: useHere });
      fill(note, t('invite.copyNote'));
      fill(actions, field, copy.element, back.element);
      animator.play(panel, 'fadeIn');
    };
    const yes = new IconButton({ icon: 'check', variant: 'primary', label: t('invite.yes'), captionSide: true, onClick: useHere });
    const no = new IconButton({ icon: 'open_in_new', variant: 'secondary', label: t('invite.no'), captionSide: true, onClick: showLink });
    fill(actions, yes.element, no.element);
  }

  setBadge(name, variant, text = t('enterCode')) {
    this.badge.className = `login-badge ${variant ? `login-${variant}` : ''}`;
    this.badge.firstChild.textContent = name;
    this.statusText.textContent = text;
    this.statusText.classList.toggle('login-text-error', variant === 'error');
  }

  async submit(code) {
    const { api, onSuccess } = this.props;
    this.code.setBusy(true);
    this.setBadge('progress_activity', 'busy', t('checking'));
    try {
      await api.post('/auth/login', { code });
      this.setBadge('lock_open', 'ok', t('welcome'));
      await animator.play(this.badge, 'success');
      onSuccess();
    } catch (err) {
      if (err.status === 429) this.setBadge('hourglass_top', 'error', t('tooMany'));
      else if (err.status === 0) this.setBadge('cloud_off', 'error', t('offline'));
      else this.setBadge('block', 'error', t('badCode'));
      animator.play(this.code.element, 'shake');
      animator.play(this.badge, 'wiggle');
      this.code.setBusy(false);
      this.code.reset();
      setTimeout(() => this.setBadge('key'), 2500);
    }
  }
}
