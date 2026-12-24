import { animator } from '../core/Animator.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { APP_BUILD, APP_VERSION } from '../version.js';
import { IconButton, Toast } from './controls.js';
import { FieldSheet, MenuSheet, SubMenu } from './MenuSheet.js';
import { osk } from './OnScreenKeyboard.js';

export function formatVersion(version, build) {
  return build && build !== 'dev' ? `v${version} · ${build}` : `v${version}`;
}

/** True when the page (browser) and the server run different releases. */
export function isMismatch(server) {
  if (!server) return false;
  if (server.version !== APP_VERSION) return true;
  // The commit is only sent to logged-in devices: without it, compare versions only.
  return APP_BUILD !== 'dev' && server.build != null && server.build !== 'dev' && server.build !== APP_BUILD;
}

const LOADED_AT = new Date();

/**
 * Hidden gesture: `count` taps on an element within `windowMs` runs `onTrigger`.
 * Used on the logo (and the login key) to open the debug panel.
 */
export class SecretTap {
  constructor(el, { count = 5, windowMs = 3000, onTrigger }) {
    this.taps = [];
    this.handler = () => {
      const now = Date.now();
      this.taps = this.taps.filter((t) => now - t < windowMs);
      this.taps.push(now);
      if (this.taps.length >= 3) animator.play(el, 'pulse', { duration: 'fast' }); // hint it's working
      if (this.taps.length >= count) {
        this.taps = [];
        onTrigger();
      }
    };
    this.el = el;
    el.addEventListener('click', this.handler);
  }

  destroy() {
    this.el.removeEventListener('click', this.handler);
  }
}

/**
 * App information, to check a deployment or report a bug. A menu like the settings: the
 * in-sync status at the top, one row per group (version, device, data) opening a small sheet
 * with its details, and Copy / Reload in their own space beside the sheet.
 */
export class DebugPanel extends MenuSheet {
  static open(ctx) {
    return new DebugPanel({ ctx, sideActions: true, className: 'person-menu-sheet debug-sheet' }).open();
  }

  buildContent() {
    this.info = {};
    this.statusEl = h('div', { class: 'debug-status', hidden: true });
    this.loadServerInfo();
    return super.buildContent();
  }

  head() {
    return h('div', { class: 'debug-head' },
      this.standardHead(h('div', { class: 'menu-icon' }, icon('bug_report')), `${t('app')} · ${t('debug')}`, formatVersion(APP_VERSION, APP_BUILD)),
      this.statusEl);
  }

  rows() {
    const { theme } = this.props.ctx;
    const onOff = (on) => t(on ? 'stateOn' : 'stateOff');
    return [
      { icon: 'tune', label: t('deviceSettings'), cls: 'menu-main',
        value: `${t('animations')} ${onOff(animator.config.enabled)} · ${t('blur')} ${onOff(theme.blur)}`,
        onClick: () => this.openDevice() },
      ...this.collect().map((g) => ({ icon: g.icon, label: g.label, value: g.value, onClick: () => this.openGroup(g) })),
    ];
  }

  /**
   * Settings of this device only (saved in this browser, whoever uses it): animations and the
   * blurred background (a slow tablet can turn them off), the on-screen keyboard and its letters.
   */
  async openDevice() {
    const { theme } = this.props.ctx;
    const sub = new SubMenu({
      className: 'person-menu-sheet', title: t('deviceSettings'),
      rows: () => [
        { icon: animator.config.enabled ? 'animation' : 'motion_photos_off', label: t('animations'), toggle: animator.config.enabled,
          onClick: () => { theme.setMotion(!animator.config.enabled); sub.refresh(); } },
        { icon: theme.blur ? 'blur_on' : 'blur_off', label: t('blur'), toggle: theme.blur,
          onClick: () => { theme.setBlur(!theme.blur); sub.refresh(); } },
        { icon: osk.enabled ? 'keyboard' : 'keyboard_off', label: t('keyboard'), toggle: osk.enabled,
          onClick: () => { osk.setEnabled(!osk.enabled); sub.refresh(); } },
        { icon: 'language', label: t('kbLetters'), value: osk.letters.toUpperCase(), hidden: !osk.enabled,
          onClick: () => { osk.switchLetters(); sub.refresh(); } },
      ],
    });
    await sub.open();
    this.refresh();
  }

  actions() {
    return [
      this.action('content_copy', t('copy'), () => this.copy()),
      this.action('refresh', t('reload'), () => hardReload()),
    ];
  }

  /** The information, by group: { icon, label, value (summary), lines: [[icon, label, value]] }. */
  collect() {
    const { store, api, theme } = this.props.ctx;
    const server = this.info.server;
    const onOff = (on) => t(on ? 'stateOn' : 'stateOff');
    const counts = t('dataCounts', { items: store.items.size, rooms: store.rooms.size, containers: store.containers.size, placements: store.placements.size });
    const screen = `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x · touch ${navigator.maxTouchPoints || 0}`;
    return [
      { icon: 'web_asset', label: t('debug.version'),
        value: server ? (isMismatch(server) ? t('stale') : t('inSync')) : formatVersion(APP_VERSION, APP_BUILD),
        lines: [
          ['web_asset', t('debug.app'), formatVersion(APP_VERSION, APP_BUILD)],
          ['dns', t('debug.server'), server ? `${formatVersion(server.version, server.build)} (${this.info.latency} ms)` : (this.info.serverError ?? '…')],
          ['key', t('debug.session'), this.info.session ?? '…'],
          ['schedule', t('debug.loaded'), LOADED_AT.toLocaleString()],
        ] },
      { icon: 'devices', label: t('debug.device'), value: `${window.innerWidth}×${window.innerHeight}`,
        lines: [
          ['devices', t('debug.screen'), screen],
          ['public', t('debug.browser'), navigator.userAgent],
          ['wifi', t('debug.network'), navigator.onLine ? t('online') : t('offline')],
          ['animation', t('debug.motion'), `${onOff(animator.config.enabled)}${window.matchMedia('(prefers-reduced-motion: reduce)').matches ? ` · ${t('reducedMotion')}` : ''}`],
          ['blur_on', t('blur'), onOff(theme.blur)],
        ] },
      { icon: 'inventory_2', label: t('debug.data'), value: `${store.items.size} · ${store.containers.size} · ${store.rooms.size}`,
        lines: [
          ['inventory_2', t('debug.data'), counts],
          ['link', t('debug.api'), new URL(api.base, location.href).href],
          ['palette', t('debug.palette'), Object.values(theme.palette).join('  ')],
        ] },
    ];
  }

  openGroup(group) {
    return FieldSheet.open({
      title: group.label,
      className: 'profile-sheet debug-sheet',
      content: () => [h('div', { class: 'debug-rows selectable' }, group.lines.map(([ic, label, value]) =>
        h('div', { class: 'debug-row' }, icon(ic), h('span', { class: 'debug-label' }, label), h('span', { class: 'debug-value' }, value))))],
    });
  }

  renderStatus() {
    const server = this.info.server;
    if (!server) { this.statusEl.hidden = true; return; }
    this.statusEl.hidden = false;
    if (isMismatch(server)) {
      this.statusEl.className = 'debug-status debug-bad';
      this.staleReload ??= this.adopt(new IconButton({ icon: 'refresh', variant: 'accent', size: 'm', label: t('reload'), onClick: () => hardReload() }));
      fill(this.statusEl, icon('sync_problem'), h('span', {}, t('stale')), this.staleReload.element);
    } else {
      this.statusEl.className = 'debug-status debug-good';
      fill(this.statusEl, icon('verified'), h('span', {}, t('inSync')));
    }
  }

  async loadServerInfo() {
    const { api } = this.props.ctx;
    const t0 = performance.now();
    try {
      this.info.server = await api.get('/version');
      this.info.latency = Math.round(performance.now() - t0);
    } catch (err) {
      this.info.serverError = err.status ? `${t('error')} ${err.status}` : t('unreachable');
    }
    try {
      this.info.session = (await api.get('/auth/me')).code;
    } catch {
      this.info.session = t('notLoggedIn');
    }
    if (this._destroyed || this._closing) return;
    this.renderStatus();
    this.refresh();
  }

  async copy() {
    const text = this.collect().flatMap((g) => g.lines).map(([, label, value]) => `${label}: ${value}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      Toast.show('content_copy', { text: t('copied') });
    } catch {
      // Clipboard API unavailable (e.g. plain http): show the text, selected, for a manual copy.
      FieldSheet.open({
        title: t('copy'), className: 'profile-sheet debug-sheet',
        content: () => {
          const pre = h('pre', { class: 'debug-copy selectable' }, text);
          setTimeout(() => {
            const range = document.createRange();
            range.selectNodeContents(pre);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
          }, 80);
          return [pre];
        },
      });
    }
  }
}

/** Reload, asking the browser not to reuse cached copies of the page. */
export function hardReload() {
  const url = new URL(location.href);
  url.searchParams.set('r', Date.now().toString(36));
  location.replace(url.toString());
}

/**
 * At startup: if the server runs a newer release than the files this browser
 * loaded (stale cache), reload once automatically.
 */
export async function reloadIfStale(api) {
  let server;
  try { server = await api.get('/version'); } catch { return; }
  const key = 'mystock.reloadedFor';
  if (!isMismatch(server)) { sessionStorage.removeItem(key); return; }
  const target = `${server.version}/${server.build}`;
  if (sessionStorage.getItem(key) === target) return; // already tried once this session
  sessionStorage.setItem(key, target);
  hardReload();
}

