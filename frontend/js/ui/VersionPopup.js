import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { APP_BUILD, APP_VERSION } from '../version.js';
import { IconButton } from './controls.js';

export function formatVersion(version, build) {
  return build && build !== 'dev' ? `v${version} · ${build}` : `v${version}`;
}

/** True when the page (browser) and the server run different releases. */
export function isMismatch(server) {
  if (!server) return false;
  if (server.version !== APP_VERSION) return true;
  return APP_BUILD !== 'dev' && server.build !== 'dev' && server.build !== APP_BUILD;
}

/**
 * Small banner shown at startup with the version, hiding itself after a few
 * seconds. If the server runs another version than the page (e.g. the browser
 * still has old cached files after an update) it says so and offers a reload.
 */
export class VersionPopup extends Component {
  static show(api, { duration = 3500 } = {}) {
    const popup = new VersionPopup({ api, duration });
    popup.mount(document.body);
    return popup;
  }

  render() {
    this.extra = h('div', { class: 'version-extra', hidden: true });
    const el = h('div', { class: 'version-popup', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'version-main' },
        h('span', { class: 'version-logo' }, icon('inventory_2')),
        h('span', { class: 'version-text' }, `MyStock ${formatVersion(APP_VERSION, APP_BUILD)}`)),
      this.extra);
    this.listen(el, 'click', (e) => { if (!e.target.closest('button')) this.hide(); });
    return el;
  }

  onMount() {
    animator.play(this.el, [
      { opacity: 0, transform: 'translate(-50%, -24px)' },
      { opacity: 1, transform: 'translate(-50%, 0)' },
    ], { duration: 'normal', easing: 'spring' });
    this.timer = setTimeout(() => this.hide(), this.props.duration);
    this.checkServer();
  }

  async checkServer() {
    let server;
    try { server = await this.props.api.get('/version'); } catch { return; }
    if (this._destroyed || !isMismatch(server)) return;
    clearTimeout(this.timer);
    this.el.classList.add('version-warning');
    const reload = this.adopt(new IconButton({
      icon: 'refresh', variant: 'accent', size: 'm', label: 'reload',
      onClick: () => location.reload(),
    }));
    this.extra.replaceChildren(
      icon('sync_problem'),
      h('span', { class: 'version-text' }, `Server ${formatVersion(server.version, server.build)}`),
      reload.element,
    );
    this.extra.hidden = false;
    animator.play(this.extra, 'popIn');
    this.timer = setTimeout(() => this.hide(), 10000);
  }

  async hide() {
    if (this._hiding) return;
    this._hiding = true;
    clearTimeout(this.timer);
    await animator.play(this.el, [
      { opacity: 1, transform: 'translate(-50%, 0)' },
      { opacity: 0, transform: 'translate(-50%, -24px)' },
    ], { duration: 'fast', easing: 'exit', fill: 'forwards' });
    this.unmount();
  }

  onDestroy() {
    clearTimeout(this.timer);
  }
}
