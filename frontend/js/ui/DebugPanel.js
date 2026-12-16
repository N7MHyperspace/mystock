import { animator } from '../core/Animator.js';
import { h, icon } from '../core/dom.js';
import { APP_BUILD, APP_VERSION } from '../version.js';
import { IconButton, Toast } from './controls.js';
import { Modal } from './Modal.js';

export function formatVersion(version, build) {
  return build && build !== 'dev' ? `v${version} · ${build}` : `v${version}`;
}

/** True when the page (browser) and the server run different releases. */
export function isMismatch(server) {
  if (!server) return false;
  if (server.version !== APP_VERSION) return true;
  return APP_BUILD !== 'dev' && server.build !== 'dev' && server.build !== APP_BUILD;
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

/** Closable panel with everything useful to check a deployment or report a bug. */
export class DebugPanel extends Modal {
  static open(ctx) {
    return new DebugPanel({ ctx, className: 'debug-sheet' }).open();
  }

  buildContent() {
    this.rowsEl = h('div', { class: 'debug-rows selectable' });
    this.statusEl = h('div', { class: 'debug-status' });
    const close = this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'm', label: 'close', className: 'debug-close', onClick: () => this.close() }));
    this.info = {};
    this.renderRows();
    this.loadServerInfo();
    return [
      h('div', { class: 'debug-header' }, h('span', { class: 'debug-badge' }, icon('bug_report')), h('span', { class: 'debug-title' }, 'MyStock'), close),
      this.statusEl,
      this.rowsEl,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'content_copy', variant: 'secondary', size: 'l', label: 'copy', onClick: () => this.copy() })),
        this.adopt(new IconButton({ icon: 'refresh', variant: 'secondary', size: 'l', label: 'reload', onClick: () => hardReload() })),
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'l', label: 'close', onClick: () => this.close() }))),
    ];
  }

  collect() {
    const { store, api, theme } = this.props.ctx;
    const server = this.info.server;
    return [
      ['web_asset', 'App', formatVersion(APP_VERSION, APP_BUILD)],
      ['dns', 'Server', server ? `${formatVersion(server.version, server.build)} (${this.info.latency} ms)` : (this.info.serverError ?? '…')],
      ['key', 'Session', this.info.session ?? '…'],
      ['inventory_2', 'Data', `${store.items.size} items · ${store.containers.size} containers · ${store.placements.size} placements`],
      ['link', 'API', new URL(api.base, location.href).href],
      ['devices', 'Screen', `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x · touch ${navigator.maxTouchPoints || 0}`],
      ['public', 'Browser', navigator.userAgent],
      ['animation', 'Motion', `${animator.config.enabled ? 'on' : 'off'}${window.matchMedia('(prefers-reduced-motion: reduce)').matches ? ' · reduced (system)' : ''}`],
      ['palette', 'Palette', Object.values(theme.palette).join('  ')],
      ['schedule', 'Loaded', LOADED_AT.toLocaleString()],
      ['wifi', 'Network', navigator.onLine ? 'online' : 'offline'],
    ];
  }

  renderRows() {
    this.rowsEl.replaceChildren(...this.collect().map(([ic, label, value]) =>
      h('div', { class: 'debug-row' }, icon(ic), h('span', { class: 'debug-label' }, label), h('span', { class: 'debug-value' }, value))));
    const server = this.info.server;
    if (!server) { this.statusEl.hidden = true; return; }
    this.statusEl.hidden = false;
    if (isMismatch(server)) {
      this.statusEl.className = 'debug-status debug-bad';
      const reload = this.adopt(new IconButton({ icon: 'refresh', variant: 'accent', size: 'm', label: 'reload', onClick: () => hardReload() }));
      this.statusEl.replaceChildren(icon('sync_problem'), h('span', {}, 'Browser has old files — reload'), reload.element);
    } else {
      this.statusEl.className = 'debug-status debug-good';
      this.statusEl.replaceChildren(icon('verified'), h('span', {}, 'Browser and server are in sync'));
    }
  }

  async loadServerInfo() {
    const { api } = this.props.ctx;
    const t0 = performance.now();
    try {
      this.info.server = await api.get('/version');
      this.info.latency = Math.round(performance.now() - t0);
    } catch (err) {
      this.info.serverError = err.status ? `error ${err.status}` : 'unreachable';
    }
    try {
      this.info.session = (await api.get('/auth/me')).code;
    } catch {
      this.info.session = 'not logged in';
    }
    if (!this._destroyed) this.renderRows();
  }

  async copy() {
    const text = this.collect().map(([, label, value]) => `${label}: ${value}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      Toast.show('content_copy');
    } catch {
      // Clipboard API unavailable (e.g. plain http): select the text for manual copy.
      const range = document.createRange();
      range.selectNodeContents(this.rowsEl);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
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

