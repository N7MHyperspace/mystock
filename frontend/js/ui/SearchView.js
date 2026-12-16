import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { debounce, h, icon } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { t } from '../core/i18n.js';
import { IconButton, SegmentedControl, TextField } from './controls.js';
import { AnswerBox, ChoicePicker } from './ChoicePicker.js';
import { qtyLabel } from './dialogs.js';
import { KeyedList } from './KeyedList.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';

export const DEFAULT_SEARCH = Object.freeze({
  text: '', roomId: null, containerId: null, qtype: 'all', stock: 'all', sort: 'name', size: 'l',
});

/** One picture of the photo wall: profile photo, name, quantity and where it is stored. */
class WallTile extends Component {
  render() {
    const { ctx } = this.props;
    this.thumb = this.adopt(new Thumb({ ctx, item: this.props.result.item, size: 'card' }));
    this.nameEl = h('div', { class: 'wall-name' });
    this.qtyEl = h('span', { class: 'qty-badge' });
    this.whereEl = h('div', { class: 'wall-where' });
    this.lockEl = h('span', { class: 'private-badge', hidden: true }, icon('lock'));
    const el = h('div', { class: 'wall-tile', role: 'button', tabindex: '0' },
      this.thumb, this.lockEl, h('div', { class: 'wall-info' }, h('div', { class: 'wall-line' }, this.nameEl, this.qtyEl), this.whereEl));
    this.listen(el, 'click', () => ctx.app.editItem(this.result.item.id));
    this.listen(el, 'keydown', (e) => { if (e.key === 'Enter') ctx.app.editItem(this.result.item.id); });
    this.el = el;
    this.update(this.props.result);
    return el;
  }

  update(result) {
    const { store } = this.props.ctx;
    const { item, total, placements } = result;
    this.result = result;
    this.thumb.update({ item });
    this.nameEl.textContent = item.name;
    this.el.setAttribute('aria-label', item.name);
    this.el.style.setProperty('--item-color', item.color || 'transparent');
    this.el.classList.toggle('has-color', Boolean(item.color));
    this.lockEl.hidden = !item.private;
    this.qtyEl.replaceChildren(icon(CONFIG.quantityIcons[item.quantity_type]), qtyLabel(total, item));
    this.qtyEl.classList.toggle('qty-zero', total === 0);
    this.whereEl.replaceChildren(...placements.slice(0, 2).map((p) => {
      const c = store.containers.get(p.container_id);
      if (!c) return null;
      return h('span', { class: 'wall-place' },
        paint(h('span', { class: 'loc-icon' }, icon(c.icon)), c.color),
        h('span', { class: 'loc-name' }, p.location ? `${c.name} · ${p.location}` : c.name));
    }), placements.length > 2 ? h('span', { class: 'wall-more' }, `+${placements.length - 2}`) : null);
    this.whereEl.hidden = placements.length === 0;
  }
}

/**
 * Full screen explorer: pick WHERE (everywhere, a room, a container), refine
 * (text, quantity type, stock, sort) and browse a wall of item photos.
 */
export class SearchView extends Modal {
  static open(ctx, initial = {}) {
    return new SearchView({ ctx, initial, className: 'search-sheet' }).open();
  }

  buildContent() {
    const { ctx } = this.props;
    this.state = { ...DEFAULT_SEARCH, ...this.props.initial };

    this.text = this.adopt(new TextField({
      icon: 'search', label: t('searchHint'), value: this.state.text, maxLength: 100, className: 'search-big',
      onInput: debounce((v) => this.set({ text: v }), 120),
    }));
    const close = this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close() }));

    this.whereBox = this.adopt(new AnswerBox({ question: t('where'), questionIcon: 'home', onOpen: () => this.pickRoom() }));
    this.containerBox = this.adopt(new AnswerBox({ question: t('whichContainer'), questionIcon: 'inventory_2', onOpen: () => this.pickContainer() }));
    this.breadcrumb = h('div', { class: 'search-crumb ui-label' });

    const seg = (key, className, options) => this.adopt(new SegmentedControl({
      className: `segmented-filter ${className}`, value: this.state[key], options,
      onChange: (v) => this.set({ [key]: v }),
    }));
    this.qtypeControl = seg('qtype', '', [
      { value: 'all', icon: 'category', label: t('allTypes'), caption: t('allTypes') },
      ...Object.entries(CONFIG.quantityIcons).map(([v, ic]) => ({ value: v, icon: ic, label: t(v), caption: t(v) })),
    ]);
    this.stockControl = seg('stock', '', [
      { value: 'all', icon: 'select_all', label: t('allStock'), caption: t('allStock') },
      { value: 'in', icon: 'check_circle', label: t('inStock'), caption: t('inStock') },
      { value: 'empty', icon: 'remove_shopping_cart', label: t('emptyStock'), caption: t('emptyStock') },
      { value: 'unplaced', icon: 'help', label: t('unplaced'), caption: t('unplaced') },
    ]);
    this.sortControl = seg('sort', '', [
      { value: 'name', icon: 'sort_by_alpha', label: t('sortName'), caption: t('sortName') },
      { value: 'qty', icon: 'trending_down', label: t('sortQty'), caption: t('sortQty') },
      { value: 'recent', icon: 'schedule', label: t('sortRecent'), caption: t('sortRecent') },
    ]);
    this.sizeControl = seg('size', 'segmented-size', [
      { value: 'l', icon: 'photo_size_select_large', label: t('viewLarge'), caption: t('viewLarge') },
      { value: 'm', icon: 'grid_view', label: t('viewNormal'), caption: t('viewNormal') },
      { value: 's', icon: 'apps', label: t('viewCompact'), caption: t('viewCompact') },
    ]);
    this.resetBtn = this.adopt(new IconButton({ icon: 'filter_alt_off', variant: 'secondary', size: 'm', label: t('resetFilters'), onClick: () => this.reset() }));

    this.countEl = h('span', { class: 'search-count' });
    this.wall = h('div', { class: 'wall' });
    this.emptyEl = h('div', { class: 'empty-state', hidden: true }, icon('search_off'), h('div', { class: 'empty-text ui-label' }, t('noMatch')));
    this.results = new KeyedList(this.wall, {
      key: (r) => r.item.id,
      create: (r) => new WallTile({ ctx, result: r }),
      update: (tile, r) => tile.update(r),
    });
    this.addCleanup(() => this.results.destroy());

    const refresh = () => this.refresh();
    for (const evt of ['items', 'placements', 'containers', 'rooms']) this.watch(ctx.store, evt, refresh);
    this.refresh(false);

    const label = (ic, key) => h('div', { class: 'section-icon' }, icon(ic), h('span', { class: 'ui-label' }, t(key)));
    return [
      h('div', { class: 'search-top' }, this.text, close),
      h('div', { class: 'search-scroll' },
        h('div', { class: 'answer-grid' }, this.whereBox, this.containerBox),
        h('div', { class: 'filter-grid' },
          h('div', {}, label('category', 'type'), this.qtypeControl),
          h('div', {}, label('inventory', 'stock'), this.stockControl),
          h('div', {}, label('sort', 'sort'), this.sortControl),
          h('div', {}, label('photo_library', 'photoSize'), this.sizeControl)),
        h('div', { class: 'search-results-head' }, h('div', { class: 'search-summary' }, this.countEl, this.breadcrumb), this.resetBtn),
        this.wall, this.emptyEl),
    ];
  }

  onOpen() {
    if (!this.state.roomId && !this.state.containerId) setTimeout(() => this.text.focus(), 80);
  }

  set(patch) {
    if ('roomId' in patch && !('containerId' in patch)) patch.containerId = null;
    Object.assign(this.state, patch);
    this.props.ctx.app.lastSearch = { ...this.state };
    this.refresh();
  }

  reset() {
    this.state = { ...DEFAULT_SEARCH, size: this.state.size };
    this.text.input.value = '';
    for (const [c, k] of [[this.qtypeControl, 'qtype'], [this.stockControl, 'stock'], [this.sortControl, 'sort']]) c.select(this.state[k]);
    this.props.ctx.app.lastSearch = { ...this.state };
    this.refresh();
  }

  refresh(animate = true) {
    const { store } = this.props.ctx;
    const st = this.state;
    if (st.containerId != null && !store.containers.has(st.containerId)) st.containerId = null;
    if (st.roomId != null && !store.rooms.has(st.roomId)) st.roomId = null;

    this.renderScopes();
    const results = store.searchItems(st);
    this.results.sync(results);
    this.wall.className = `wall wall-${st.size}`;
    this.countEl.textContent = t('itemsCount', { n: results.length });
    this.emptyEl.hidden = results.length > 0;
    if (animate && results.length === 0) animator.play(this.emptyEl, 'popIn');

    const room = store.rooms.get(st.roomId);
    const container = store.containers.get(st.containerId);
    const parts = [room?.name ?? (container ? store.rooms.get(container.room_id)?.name : null), container?.name].filter(Boolean);
    this.breadcrumb.replaceChildren(icon(container ? 'inventory_2' : room ? 'home' : 'travel_explore'), parts.length ? parts.join(' › ') : t('everywhere'));
    const filtered = st.text || st.roomId != null || st.containerId != null || st.qtype !== 'all' || st.stock !== 'all' || st.sort !== 'name';
    this.resetBtn.element.hidden = !filtered;
  }

  /** Room the explorer is in: the chosen room, or the room of the chosen container. */
  activeRoom() {
    const { store } = this.props.ctx;
    const st = this.state;
    return st.roomId ?? (st.containerId != null ? store.containers.get(st.containerId)?.room_id ?? null : null);
  }

  /** Show the current answers in the two boxes. */
  renderScopes() {
    const { ctx } = this.props;
    const { store } = ctx;
    const st = this.state;
    const roomId = this.activeRoom();
    const room = store.rooms.get(roomId);
    this.whereBox.set(room
      ? { thumb: new Thumb({ ctx, room, size: 'm' }).element, name: room.name, sub: t('itemsCount', { n: store.itemCountIn({ roomId }) }) }
      : { thumb: new Thumb({ ctx, size: 'm', iconName: 'travel_explore' }).element, name: t('everywhere'), sub: t('itemsCount', { n: store.items.size }) });
    const c = store.containers.get(st.containerId);
    this.containerBox.set(c
      ? { thumb: new Thumb({ ctx, container: c, size: 'm' }).element, name: c.name, sub: t('itemsCount', { n: store.itemCountIn({ containerId: c.id }) }) }
      : { thumb: new Thumb({ ctx, size: 'm', iconName: 'select_all' }).element, name: room ? t('wholeRoom') : t('allContainers'), sub: t('tapToChoose') });
  }

  async pickRoom() {
    const { ctx } = this.props;
    const { store } = ctx;
    const value = await ChoicePicker.ask({
      question: t('where'), questionIcon: 'home', value: this.activeRoom() ?? 'all',
      groups: [{ choices: [
        { value: 'all', thumb: new Thumb({ ctx, size: 'l', iconName: 'travel_explore' }).element, name: t('everywhere'), count: store.items.size },
        ...store.sortedRooms().map((r) => ({
          value: r.id, thumb: new Thumb({ ctx, room: r, size: 'l' }).element, name: r.name,
          sub: t('containersN', { n: store.containersOfRoom(r.id).length }), count: store.itemCountIn({ roomId: r.id }),
        })),
      ] }],
    });
    if (value === undefined) return;
    this.set({ roomId: value === 'all' ? null : value, containerId: null });
    animator.play(this.whereBox.element, 'pulse');
  }

  async pickContainer() {
    const { ctx } = this.props;
    const { store } = ctx;
    const roomId = this.activeRoom();
    const tile = (c) => ({ value: c.id, thumb: new Thumb({ ctx, container: c, size: 'l' }).element, name: c.name, count: store.itemCountIn({ containerId: c.id }) });
    const byName = (a, b) => a.name.localeCompare(b.name);
    const all = {
      value: 'all', thumb: new Thumb({ ctx, size: 'l', iconName: 'select_all' }).element,
      name: roomId != null ? t('wholeRoom') : t('allContainers'),
      count: roomId != null ? store.itemCountIn({ roomId }) : store.items.size,
    };
    let groups;
    if (roomId != null) {
      groups = [{ choices: [all, ...store.containersOfRoom(roomId).sort(byName).map(tile)] }];
    } else {
      // Everywhere: containers grouped by room.
      groups = [{ choices: [all] }];
      for (const r of store.sortedRooms()) {
        const list = store.containersOfRoom(r.id).sort(byName);
        if (list.length) groups.push({ title: r.name, titleIcon: r.icon, choices: list.map(tile) });
      }
      const loose = store.sortedContainers().filter((c) => c.room_id == null || !store.rooms.has(c.room_id));
      if (loose.length) groups.push({ title: t('noRoom'), titleIcon: 'location_off', choices: loose.map(tile) });
    }
    const value = await ChoicePicker.ask({
      question: t('whichContainer'), questionIcon: 'inventory_2', value: this.state.containerId ?? 'all', groups,
    });
    if (value === undefined) return;
    if (value === 'all') this.set({ roomId, containerId: null });
    else this.set({ roomId: null, containerId: value });
    animator.play(this.containerBox.element, 'pulse');
  }
}
