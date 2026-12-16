import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ContainerCard, ItemCard, PlacementRow } from './cards.js';
import { IconButton, SegmentedControl, TextField } from './controls.js';
import { SecretTap } from './DebugPanel.js';
import { KeyedList } from './KeyedList.js';
import { Thumb } from './Thumb.js';

/** Top bar: logo, search, palette settings, logout. */
export class TopBar extends Component {
  render() {
    const { ctx } = this.props;
    this.search = this.adopt(new TextField({
      icon: 'search', label: t('search'), className: 'search-field', maxLength: 100,
      onInput: (v) => ctx.store.setUi({ search: v }),
      onEnter: (v) => ctx.app.openSearch({ text: v }),
    }));
    this.clearBtn = this.adopt(new IconButton({
      icon: 'close', variant: 'ghost-light', size: 's', label: t('clearSearch'), caption: false, className: 'search-clear',
      onClick: () => { this.search.input.value = ''; ctx.store.setUi({ search: '' }); this.search.focus(); },
    }));
    this.watch(ctx.store, 'ui', () => { this.clearBtn.element.hidden = !ctx.store.ui.search; });
    this.clearBtn.element.hidden = true;
    // 5 taps on the logo within 3 s opens the debug panel.
    const logo = h('div', { class: 'logo', 'aria-label': t('app') }, icon('inventory_2'));
    const tap = new SecretTap(logo, { onTrigger: () => ctx.app.openDebug() });
    this.addCleanup(() => tap.destroy());
    return h('header', { class: 'topbar' },
      logo,
      h('div', { class: 'logo-text' }, t('app')),
      h('div', { class: 'search-wrap' }, this.search, this.clearBtn),
      this.adopt(new IconButton({ icon: 'manage_search', variant: 'ghost-light', size: 'l', label: t('explore'), className: 'explore-btn', onClick: () => ctx.app.openSearch() })),
      h('div', { class: 'topbar-actions' },
        this.adopt(new IconButton({ icon: 'palette', variant: 'ghost-light', size: 'l', label: t('settings'), onClick: () => ctx.app.openSettings() })),
        this.adopt(new IconButton({ icon: 'logout', variant: 'ghost-light', size: 'l', label: t('logout'), onClick: () => ctx.app.logout() })),
      ));
  }
}

/** Column of container tiles + "new container" tile. */
export class ContainerPanel extends Component {
  render() {
    const { ctx } = this.props;
    this.listEl = h('div', { class: 'container-list' });
    const add = this.adopt(new IconButton({
      icon: 'add_box', variant: 'dashed', size: 'xl', label: t('newContainer'), className: 'container-add',
      onClick: () => ctx.app.editContainer(null),
    }));
    this.list = new KeyedList(this.listEl, {
      create: (c) => new ContainerCard({ ctx, container: c }),
      update: (card, c) => card.update(c),
    });
    this.addCleanup(() => this.list.destroy());
    const refresh = () => this.refresh();
    for (const evt of ['containers', 'placements', 'ui', 'rooms']) this.watch(ctx.store, evt, refresh);
    return h('nav', { class: 'container-panel' }, this.listEl, add);
  }

  refresh() {
    this.list.sync(this.props.ctx.store.visibleContainers());
  }

  card(id) {
    return this.list.get(id);
  }
}

/** Grid of item cards, filtered by the search. */
export class ItemGrid extends Component {
  render() {
    const { ctx } = this.props;
    this.gridEl = h('div', { class: 'item-grid' });
    this.countEl = h('span', { class: 'item-count ui-label' });
    this.viewControl = this.adopt(new SegmentedControl({
      className: 'segmented-view',
      value: ctx.store.ui.view,
      options: [
        { value: 'large', icon: 'photo_size_select_large', label: t('viewLarge'), caption: t('viewLarge') },
        { value: 'normal', icon: 'grid_view', label: t('viewNormal'), caption: t('viewNormal') },
        { value: 'compact', icon: 'apps', label: t('viewCompact'), caption: t('viewCompact') },
        { value: 'list', icon: 'view_list', label: t('viewList'), caption: t('viewList') },
      ],
      onChange: (v) => ctx.store.setView(v),
    }));
    this.toolbar = h('div', { class: 'item-toolbar' }, this.countEl, this.viewControl);
    this.applyView(false);
    this.emptyText = h('div', { class: 'empty-text ui-label' });
    this.empty = h('div', { class: 'empty-state' }, icon('inventory'), this.emptyText);
    this.list = new KeyedList(this.gridEl, {
      create: (item) => new ItemCard({ ctx, item }),
      update: (card, item) => card.update(item),
    });
    this.addCleanup(() => this.list.destroy());
    const refresh = () => this.refresh();
    for (const evt of ['items', 'placements', 'containers', 'ui']) this.watch(ctx.store, evt, refresh);
    this.watch(ctx.store, 'ui', (patch) => { if (patch && 'view' in patch) this.applyView(true); });
    return h('section', { class: 'item-area' }, this.toolbar, this.gridEl, this.empty);
  }

  /** Switch the display mode; cards glide to their new place and size. */
  applyView(animate) {
    const view = this.props.ctx.store.ui.view;
    this.viewControl.select(view);
    const apply = () => { this.gridEl.className = `item-grid view-${view}`; };
    if (animate) animator.flip([...this.gridEl.children], apply);
    else apply();
  }

  refresh() {
    const { store } = this.props.ctx;
    const items = store.visibleItems();
    this.list.sync(items);
    this.countEl.textContent = t('itemsCount', { n: items.length });
    const showEmpty = items.length === 0;
    if (showEmpty !== !this.empty.hidden) {
      this.empty.hidden = !showEmpty;
      if (showEmpty) animator.play(this.empty, 'popIn');
    }
    this.empty.firstChild.textContent = store.ui.search ? 'search_off' : 'inventory';
    this.emptyText.textContent = store.ui.search ? t('noResults') : t('noItems');
  }
}

/** Slide-in panel listing the contents of the open container. Also a drop target. */
export class ContainerDrawer extends Component {
  render() {
    const { ctx } = this.props;
    this.header = h('div', { class: 'drawer-header' });
    this.rowsEl = h('div', { class: 'drawer-rows' });
    this.dropHint = h('div', { class: 'drawer-drop' }, icon('move_to_inbox'), h('span', { class: 'ui-label' }, t('dropHere')));
    this.list = new KeyedList(this.rowsEl, {
      create: (p) => new PlacementRow({ ctx, placement: p, mode: 'container' }),
      update: (row, p) => row.update(p),
      enter: 'slideUp',
    });
    this.addCleanup(() => this.list.destroy());
    this.addCleanup(() => (this.headerParts ?? []).forEach((c) => c.destroy()));
    const el = h('aside', { class: 'drawer', hidden: true }, this.header,
      h('div', { class: 'drawer-body' }, this.rowsEl, this.dropHint));
    this.addCleanup(ctx.drag.dropTarget(el, {
      accepts: (p) => this.containerId && (p.type === 'item'
        || (p.type === 'placement' && ctx.store.placements.get(p.id)?.container_id !== this.containerId)),
      onDrop: (p) => ctx.app.dropOnContainer(p, this.containerId),
    }));
    this.watch(ctx.store, 'ui', (patch) => { if (patch && 'openContainerId' in patch) this.show(ctx.store.ui.openContainerId); });
    for (const evt of ['placements', 'items']) this.watch(ctx.store, evt, () => this.refreshRows());
    this.watch(ctx.store, 'containers', () => this.containerId && this.renderHeader());
    this.watch(ctx.store, 'rooms', () => this.containerId && this.renderHeader());
    return el;
  }

  async show(id) {
    const el = this.element;
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    if (!id) {
      if (el.hidden || !this.containerId) return;
      this.containerId = null;
      await animator.play(el, mobile ? 'slideOutBottom' : 'slideOutRight', { fill: 'forwards' });
      if (!this.containerId) {
        el.hidden = true;
        // Remove the held "slid out" end state so the next opening stays visible.
        el.getAnimations().forEach((a) => a.cancel());
      }
      return;
    }
    const wasOpen = Boolean(this.containerId);
    if (this.containerId !== id) {
      this.list.destroy();
      this.rowsEl.replaceChildren();
    }
    this.containerId = id;
    this.renderHeader();
    this.refreshRows();
    el.hidden = false;
    animator.play(el, wasOpen ? 'fadeIn' : (mobile ? 'slideInBottom' : 'slideInRight'));
  }

  renderHeader() {
    const { ctx } = this.props;
    const c = ctx.store.containers.get(this.containerId);
    if (!c) return;
    for (const comp of this.headerParts ?? []) comp.destroy();
    this.headerParts = [
      new Thumb({ ctx, container: c, size: 'l' }),
      new IconButton({ icon: 'edit', variant: 'secondary', size: 'l', label: t('edit'), onClick: () => ctx.app.editContainer(c.id) }),
      new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => ctx.app.toggleContainer(null) }),
      new IconButton({ icon: 'photo_library', variant: 'secondary', size: 'l', label: t('explore'), onClick: () => ctx.app.openSearch({ containerId: c.id }) }),
    ];
    const [thumb, edit, close, explore] = this.headerParts;
    const room = ctx.store.rooms.get(c.room_id);
    const roomLine = h('div', { class: 'drawer-room ui-label' }, icon(room ? room.icon : 'location_off'), room ? room.name : t('noRoom'));
    this.header.replaceChildren(thumb.element,
      h('div', { class: 'drawer-heading' }, h('div', { class: 'drawer-title' }, c.name), roomLine),
      explore.element, edit.element, close.element);
    this.header.className = 'drawer-header';
    this.header.style.borderBottomColor = c.color;
  }

  refreshRows() {
    if (!this.containerId) return;
    const rows = this.props.ctx.store.placementsOfContainer(this.containerId)
      .filter((p) => this.props.ctx.store.items.has(p.item_id));
    this.list.sync(rows);
    this.dropHint.classList.toggle('drawer-drop-big', rows.length === 0);
  }
}

/** Round trash target that rises from the bottom while something is dragged. */
export class TrashZone extends Component {
  render() {
    const { ctx } = this.props;
    const el = h('div', { class: 'trash-zone', 'aria-label': t('delete') }, icon('delete'), h('span', { class: 'ui-label' }, t('delete')));
    this.addCleanup(ctx.drag.dropTarget(el, {
      accepts: () => true,
      onDrop: (p) => ctx.app.trash(p),
    }));
    this.watch(ctx.drag, 'start', () => animator.play(el, 'slideUp'));
    return el;
  }
}
