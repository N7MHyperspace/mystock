import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton } from './controls.js';

export const VIEW_OPTIONS = [
  { value: 'large', icon: 'photo_size_select_large', key: 'viewLarge' },
  { value: 'normal', icon: 'grid_view', key: 'viewNormal' },
  { value: 'compact', icon: 'apps', key: 'viewCompact' },
  { value: 'list', icon: 'view_list', key: 'viewList' },
];

/**
 * Floating "display" button: pressing it springs out 4 smaller buttons
 * (large, normal, compact, list) to pick how items are shown.
 */
export class ViewDial extends Component {
  render() {
    const { store } = this.props.ctx;
    this.open = false;
    this.items = VIEW_OPTIONS.map((opt) => this.adopt(new IconButton({
      icon: opt.icon, variant: 'secondary', size: 'm', label: t(opt.key), captionSide: true, className: 'dial-item',
      onClick: () => { store.setView(opt.value); this.setOpen(false); },
    })));
    this.itemsEl = h('div', { class: 'dial-items', hidden: true }, [...this.items].reverse());
    this.toggle = this.adopt(new IconButton({
      icon: 'grid_view', variant: 'primary', size: 'l', label: t('display'), className: 'dial-toggle',
      onClick: () => this.setOpen(!this.open),
    }));
    this.backdrop = h('div', { class: 'dial-backdrop', hidden: true });
    this.listen(this.backdrop, 'click', () => this.setOpen(false));
    this.listen(window, 'keydown', (e) => { if (e.key === 'Escape' && this.open) this.setOpen(false); });
    this.watch(store, 'ui', (patch) => { if (patch && 'view' in patch) this.sync(); });
    this.watch(this.props.ctx.drag, 'start', () => this.setOpen(false));
    const el = h('div', { class: 'view-dial' }, this.backdrop, this.itemsEl, this.toggle);
    this.el = el;
    this.sync();
    return el;
  }

  sync() {
    const view = this.props.ctx.store.ui.view;
    VIEW_OPTIONS.forEach((opt, i) => {
      const btn = this.items[i].element;
      const active = opt.value === view;
      btn.classList.toggle('btn-primary', active);
      btn.classList.toggle('btn-secondary', !active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (!this.open) this.toggle.setIcon(VIEW_OPTIONS.find((o) => o.value === view)?.icon ?? 'grid_view');
  }

  async setOpen(open) {
    if (open === this.open) return;
    this.open = open;
    this.el.classList.toggle('open', open);
    this.toggle.element.setAttribute('aria-expanded', String(open));
    const buttons = this.items.map((b) => b.element);
    if (open) {
      this.toggle.setIcon('close');
      this.itemsEl.hidden = false;
      this.backdrop.hidden = false;
      // Spring out from the toggle, nearest button first.
      buttons.forEach((b, i) => animator.play(b, [
        { opacity: 0, transform: 'translateY(30px) scale(.4)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 'normal', easing: 'spring', delay: i * 45 }));
      animator.play(this.toggle.element, 'pulse', { duration: 'fast' });
    } else {
      this.backdrop.hidden = true;
      this.sync();
      await Promise.all(buttons.map((b, i) => animator.play(b, [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(20px) scale(.5)' },
      ], { duration: 'fast', easing: 'exit', delay: (buttons.length - 1 - i) * 25, fill: 'forwards' })));
      if (!this.open) {
        this.itemsEl.hidden = true;
        buttons.forEach((b) => b.getAnimations().forEach((a) => a.cancel()));
      }
    }
  }
}
