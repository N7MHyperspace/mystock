import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { debounce, fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, TextField } from './controls.js';
import { AnswerBox, ChoicePicker } from './ChoicePicker.js';
import { KeyedList } from './KeyedList.js';
import { Modal } from './Modal.js';
import { containerTree } from './places.js';
import { Thumb } from './Thumb.js';
import { ItemCard } from './cards.js';

export const DEFAULT_SEARCH = Object.freeze({
  text: '', roomId: null, containerId: null, qtype: 'all', stock: 'all', sort: 'name', size: 'l',
});

/**
 * Full screen explorer: pick WHERE (everywhere, a room, a container), refine
 * (text, quantity type, stock, sort) and browse the items, shown like on the main screen
 * (the display chosen there: large, normal, compact, list).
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

    // The other filters: one answer box each (current choice shown), opening a choice sheet.
    this.filterBoxes = Object.entries(this.filterDefs()).map(([key, def]) => {
      let box = null;
      box = this.adopt(new AnswerBox({ question: def.title, questionIcon: def.icon, onOpen: () => this.pickFilter(key, box.element) }));
      box.key = key;
      return box;
    });
    this.resetBtn = this.adopt(new IconButton({ icon: 'filter_alt_off', variant: 'secondary', size: 'm', label: t('resetFilters'), onClick: () => this.reset() }));

    this.countEl = h('span', { class: 'search-count' });
    this.wall = h('div', { class: 'wall' });
    this.emptyEl = h('div', { class: 'empty-state', hidden: true }, icon('search_off'), h('div', { class: 'empty-text ui-label' }, t('noMatch')));
    // The results are the same cards as the main screen, in the display chosen there.
    this.results = new KeyedList(this.wall, {
      key: (r) => r.item.id,
      create: (r) => new ItemCard({ ctx, item: r.item, browseOnly: true }),
      update: (card, r) => card.update(r.item),
    });
    this.addCleanup(() => this.results.destroy());

    const refresh = () => this.refresh();
    for (const evt of ['items', 'placements', 'containers', 'rooms']) this.watch(ctx.store, evt, refresh);
    this.watch(ctx.store, 'ui', (patch) => { if (patch && 'view' in patch) this.wall.className = `item-grid view-${ctx.store.ui.view}`; });
    this.refresh(false);

    return [
      h('div', { class: 'search-top' }, this.text, close),
      // Filters then results, one scroll; screen wider than high: filters on the left and
      // results on the right, each scrolling by itself (CSS).
      h('div', { class: 'search-scroll' },
        h('div', { class: 'search-filters' },
          h('div', { class: 'answer-grid' }, this.whereBox, this.containerBox, this.filterBoxes)),
        h('div', { class: 'search-results' },
          h('div', { class: 'search-results-head' }, h('div', { class: 'search-summary' }, this.countEl, this.breadcrumb), this.resetBtn),
          this.wall, this.emptyEl)),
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
    this.state = { ...DEFAULT_SEARCH };
    this.text.input.value = '';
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
    this.wall.className = `item-grid view-${store.ui.view}`;
    this.countEl.textContent = t('itemsCount', { n: results.length });
    this.emptyEl.hidden = results.length > 0;
    if (animate && results.length === 0) animator.play(this.emptyEl, 'popIn');

    const room = store.rooms.get(st.roomId);
    const container = store.containers.get(st.containerId);
    const parts = [room?.name ?? (container ? store.rooms.get(container.room_id)?.name : null), container?.name].filter(Boolean);
    fill(this.breadcrumb, icon(container ? 'inventory_2' : room ? 'home' : 'travel_explore'), parts.length ? parts.join(' › ') : t('everywhere'));
    const filtered = st.text || st.roomId != null || st.containerId != null || st.qtype !== 'all' || st.stock !== 'all' || st.sort !== 'name';
    this.resetBtn.element.hidden = !filtered;
  }

  /** Filters shown as answer boxes: { key: { title, icon, options: [{ value, icon, label }] } }. */
  filterDefs() {
    return {
      qtype: { title: t('quantityType'), icon: 'category', options: [
        { value: 'all', icon: 'category', label: t('allTypes') },
        ...Object.entries(CONFIG.quantityIcons).map(([v, ic]) => ({ value: v, icon: ic, label: t(v) })),
      ] },
      stock: { title: t('stock'), icon: 'inventory', options: [
        { value: 'all', icon: 'select_all', label: t('allStock') },
        { value: 'in', icon: 'check_circle', label: t('inStock') },
        { value: 'empty', icon: 'remove_shopping_cart', label: t('emptyStock') },
        { value: 'unplaced', icon: 'help', label: t('unplaced') },
      ] },
      sort: { title: t('sort'), icon: 'sort', options: [
        { value: 'name', icon: 'sort_by_alpha', label: t('sortName') },
        { value: 'qty', icon: 'trending_down', label: t('sortQty') },
        { value: 'recent', icon: 'schedule', label: t('sortRecent') },
      ] },
    };
  }

  async pickFilter(key, anchor) {
    const { ctx } = this.props;
    const def = this.filterDefs()[key];
    const value = await ChoicePicker.ask({
      question: def.title, questionIcon: def.icon, value: this.state[key], anchor,
      groups: [{ choices: def.options.map((o) => ({ value: o.value, name: o.label, thumb: new Thumb({ ctx, size: 'l', iconName: o.icon }).element })) }],
    });
    if (value !== undefined) this.set({ [key]: value });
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
    const defs = this.filterDefs();
    for (const box of this.filterBoxes ?? []) {
      const opt = defs[box.key].options.find((o) => o.value === st[box.key]) ?? defs[box.key].options[0];
      box.set({ thumb: new Thumb({ ctx, size: 'm', iconName: opt.icon }).element, name: opt.label, sub: t('tapToChoose') });
    }
  }

  async pickRoom() {
    const { ctx } = this.props;
    const { store } = ctx;
    const value = await ChoicePicker.ask({
      question: t('where'), questionIcon: 'home', value: this.activeRoom() ?? 'all', anchor: this.whereBox.element,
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
      // Everywhere: "all containers", then one box per room to open (and "No room").
      groups = [{ choices: [all, ...containerTree(ctx, tile)] }];
    }
    const value = await ChoicePicker.ask({
      question: t('whichContainer'), questionIcon: 'inventory_2', value: this.state.containerId ?? 'all', groups, anchor: this.containerBox.element,
    });
    if (value === undefined) return;
    if (value === 'all') this.set({ roomId, containerId: null });
    else this.set({ roomId: null, containerId: value });
    animator.play(this.containerBox.element, 'pulse');
  }
}
