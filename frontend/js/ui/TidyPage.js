import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, SegmentedControl, Toast } from './controls.js';
import { Modal } from './Modal.js';
import {
  editContainerHome, HomeDialog, pickContainer, pickItem, placeChip, roomChip, tidyContainer, tidyItem,
} from './places.js';
import { Thumb } from './Thumb.js';

/**
 * The "Put away" page: things back where they belong.
 *
 *  - "To put away" (everyday): what is not at its recommended place, grouped by the room it
 *    must be brought to (the way you walk through the house), with "put away" on each, and for
 *    all of them at once.
 *  - "Places" (setup): where each thing belongs, grouped by room, with its state (in place,
 *    elsewhere, stored nowhere); create / change / remove in Setup mode.
 *
 * A filter shows one room only (opened from a room's mood, it starts on that room).
 * Props: { ctx, tab: 'todo' | 'places', room: 'all' | room id | null (no room) }.
 */
export class TidyPage extends Component {
  render() {
    const { ctx } = this.props;
    this.tab = this.props.tab ?? 'todo';
    this.room = this.props.room ?? 'all';
    this.cards = [];

    const back = this.adopt(new IconButton({
      icon: 'arrow_back', variant: 'ghost-light', size: 'l', label: t('back'), captionSide: true,
      className: 'page-back', onClick: () => ctx.app.closeTidy(),
    }));
    this.tabs = this.adopt(new SegmentedControl({
      className: 'segmented-big tidy-tabs', value: this.tab,
      options: [
        { value: 'todo', icon: 'move_down', label: t('toPutAway'), caption: t('toPutAway') },
        { value: 'places', icon: 'where_to_vote', label: t('recommendedPlaces'), caption: t('recommendedPlaces') },
      ],
      onChange: (v) => this.setTab(v),
    }));
    this.filterEl = h('div', { class: 'tidy-filter', role: 'radiogroup', 'aria-label': t('room') });
    this.heroEl = h('div', { class: 'tidy-hero' });
    this.listEl = h('div', { class: 'tidy-groups' });
    this.emptyEl = h('div', { class: 'empty-state tidy-empty', hidden: true });

    for (const evt of ['homes', 'placements', 'items', 'containers', 'rooms', 'ui']) this.watch(ctx.store, evt, () => this.refresh());
    // Escape goes back, unless a dialog is open on top of the page.
    const onKey = (e) => { if (e.key === 'Escape' && Modal.stack.length === 0) ctx.app.closeTidy(); };
    window.addEventListener('keydown', onKey);
    this.addCleanup(() => window.removeEventListener('keydown', onKey));

    this.el = h('div', { class: 'tidy-page' },
      h('header', { class: 'topbar page-bar' }, back,
        h('div', { class: 'page-title' }, icon('move_down'), h('span', { class: 'ui-label' }, t('putAwayTitle')))),
      h('div', { class: 'page-body' },
        h('div', { class: 'page-inner' }, this.tabs, this.filterEl, this.heroEl, this.listEl, this.emptyEl)));
    this.refresh();
    return this.el;
  }

  setTab(tab) {
    this.tab = tab;
    this.tabs.select?.(tab);
    this.refresh();
  }

  setRoom(room) {
    this.room = room;
    this.refresh();
  }

  // ---------- data ----------

  /** Every entry of the current tab: items, then containers, each with the room it belongs to. */
  entries() {
    const { store } = this.props.ctx;
    const todo = this.tab === 'todo';
    const roomOfContainer = (id) => {
      const c = store.containers.get(id);
      return c?.room_id != null && store.rooms.has(c.room_id) ? c.room_id : null;
    };
    const items = store.tidyList()
      .filter((e) => !todo || e.status !== 'ok')
      .map((e) => ({ ...e, kind: 'item', roomId: roomOfContainer(e.home.container_id) }));
    const boxes = store.containerTidyList()
      .filter((e) => !todo || e.status === 'move')
      .map((e) => ({ ...e, kind: 'container', roomId: e.room.id }));
    return [...items, ...boxes];
  }

  /** Entries grouped by room, in the order of the room bar ("No room" last). */
  groups(entries) {
    const { store } = this.props.ctx;
    const order = [...store.sortedRooms().map((r) => r.id), null];
    return order
      .map((roomId) => ({ roomId, entries: entries.filter((e) => e.roomId === roomId) }))
      .filter((g) => g.entries.length);
  }

  // ---------- painting ----------

  refresh() {
    const { ctx } = this.props;
    const { store } = ctx;
    const all = this.entries();
    // The filtered room may be gone (deleted): back to every room.
    if (this.room !== 'all' && this.room !== null && !store.rooms.has(this.room)) this.room = 'all';
    const shown = this.room === 'all' ? all : all.filter((e) => e.roomId === this.room);

    this.paintFilter(all);
    this.paintHero(shown);

    this.cards.forEach((c) => c.destroy());
    this.cards = [];
    const view = store.ui.view;     // same display style as the items (large, normal, compact, list)
    fill(this.listEl, ...this.groups(shown).map((g) => {
      const cards = g.entries.map((entry) => new TidyCard({ ctx, entry, mode: this.tab }));
      this.cards.push(...cards);
      return h('section', { class: 'tidy-section' },
        h('div', { class: 'tidy-section-head' }, roomChip(store, g.roomId, 'tidy-section-room'),
          h('span', { class: 'tidy-count' }, String(g.entries.length))),
        h('div', { class: `tidy-list tidy-view-${view}` }, cards.map((c) => c.element)));
    }));

    this.paintEmpty(all, shown);
  }

  /** Room filter: "All rooms" + each room that has something in this tab, with its count. */
  paintFilter(all) {
    const { store } = this.props.ctx;
    const counts = new Map();
    for (const e of all) counts.set(e.roomId, (counts.get(e.roomId) ?? 0) + 1);
    const chip = (value, label, roomColor, iconName, n) => {
      const active = this.room === value;
      const b = h('button', { type: 'button', class: ['tidy-filter-chip', active && 'active'], role: 'radio', 'aria-checked': String(active) },
        paint(h('span', { class: 'loc-icon' }, icon(iconName)), roomColor),
        h('span', { class: 'place-name' }, label),
        h('span', { class: 'tidy-count' }, String(n)));
      b.addEventListener('click', () => this.setRoom(value));
      return b;
    };
    const rooms = [...store.sortedRooms().map((r) => r.id).filter((id) => counts.has(id)), ...(counts.has(null) ? [null] : [])];
    // Keep the filtered room visible even when it has nothing left (with 0).
    if (this.room !== 'all' && !rooms.includes(this.room)) rooms.push(this.room);
    fill(this.filterEl,
      chip('all', t('allRooms'), null, 'select_all', all.length),
      ...rooms.map((id) => {
        const r = store.rooms.get(id);
        return chip(id, r?.name ?? t('noRoom'), r?.color, r?.icon ?? 'location_off', counts.get(id) ?? 0);
      }));
    this.filterEl.hidden = all.length === 0;
  }

  /** The summary: how many, and the actions of the tab. */
  paintHero(shown) {
    const { ctx } = this.props;
    const { modes } = ctx;
    (this.heroButtons ?? []).forEach((b) => b.destroy());
    this.heroButtons = [];
    const btn = (props) => { const b = new IconButton({ size: 'l', captionSide: true, ...props }); this.heroButtons.push(b); return b.element; };
    if (this.tab === 'todo') {
      const movable = shown.filter((e) => e.status === 'move').length;
      const missing = shown.filter((e) => e.status === 'missing').length;
      fill(this.heroEl,
        h('div', { class: 'tidy-hero-count' }, String(shown.length)),
        h('div', { class: 'tidy-hero-text' },
          h('div', { class: 'tidy-hero-title' }, t('thingsToPutAway', { n: shown.length })),
          missing ? h('div', { class: 'tidy-hero-sub' }, icon('help'), t('nStoredNowhere', { n: missing })) : null),
        movable >= 2 && modes.can('move')
          ? btn({ icon: 'done_all', variant: 'primary', label: t('putAllAway'), onClick: () => this.tidyAll(shown) })
          : null);
    } else {
      const canCreate = modes.can('create');
      fill(this.heroEl,
        h('div', { class: 'tidy-hero-count' }, String(shown.length)),
        h('div', { class: 'tidy-hero-text' },
          h('div', { class: 'tidy-hero-title' }, t('homesN', { n: shown.length })),
          canCreate ? null : h('div', { class: 'tidy-hero-sub' }, icon(modes.current.icon), t('placesInSetup'))),
        canCreate ? btn({ icon: 'add_location_alt', variant: 'dashed', label: t('newHome'), className: 'home-add', onClick: () => this.add() }) : null,
        canCreate && ctx.store.rooms.size
          ? btn({ icon: 'inventory_2', variant: 'dashed', label: t('newContainerHome'), className: 'home-add', onClick: () => this.addContainerHome() })
          : null,
        canCreate ? null : btn({ icon: modes.other.icon, variant: 'secondary', label: t(modes.other.label), onClick: () => ctx.app.toggleReadOnly() }));
    }
    this.heroEl.hidden = shown.length === 0 && this.tab === 'todo';
  }

  paintEmpty(all, shown) {
    const { store } = this.props.ctx;
    (this.emptyButtons ?? []).forEach((b) => b.destroy());
    this.emptyButtons = [];
    const btn = (props) => { const b = new IconButton({ size: 'l', captionSide: true, ...props }); this.emptyButtons.push(b); return b.element; };
    this.emptyEl.hidden = shown.length > 0;
    if (shown.length) return;
    const anyPlace = store.tidyList().length + store.containerTidyList().length > 0;
    let iconName; let text; const actions = [];
    if (this.room !== 'all' && all.length) {          // nothing in this room, something elsewhere
      iconName = 'task_alt'; text = this.tab === 'todo' ? t('roomAllPutAway') : t('noHomesInRoom');
      actions.push(btn({ icon: 'select_all', variant: 'secondary', label: t('allRooms'), onClick: () => this.setRoom('all') }));
    } else if (this.tab === 'todo' && anyPlace) {
      iconName = 'task_alt'; text = t('allPutAway');
    } else {
      iconName = 'where_to_vote'; text = t('noHomesYet');
      if (this.tab === 'todo') actions.push(btn({ icon: 'where_to_vote', variant: 'secondary', label: t('definePlaces'), onClick: () => this.setTab('places') }));
    }
    fill(this.emptyEl, icon(iconName), h('div', { class: 'empty-text ui-label' }, text),
      actions.length ? h('div', { class: 'tidy-empty-actions' }, actions) : null);
    if (this.tab === 'todo' && anyPlace && !all.length) animator.play(this.emptyEl, 'popIn');
  }

  // ---------- actions ----------

  async tidyAll(entries) {
    const { ctx } = this.props;
    let n = 0;
    for (const e of entries) {
      if (e.status !== 'move') continue;
      if (await (e.kind === 'item' ? tidyItem(ctx, e) : tidyContainer(ctx, e))) n++;
    }
    Toast.show('done_all', { text: t('putAwayDone', { n }) });
  }

  async add() {
    const { ctx } = this.props;
    const itemId = await pickItem(ctx);
    if (itemId === undefined) return;
    await HomeDialog.open(ctx, { itemId, home: ctx.store.homeOfItem(itemId) });
  }

  async addContainerHome() {
    const { ctx } = this.props;
    const containerId = await pickContainer(ctx);
    if (containerId === undefined) return;
    await editContainerHome(ctx, containerId);
  }

  destroy() {
    this.cards.forEach((c) => c.destroy());
    (this.heroButtons ?? []).forEach((b) => b.destroy());
    (this.emptyButtons ?? []).forEach((b) => b.destroy());
    super.destroy();
  }
}

/**
 * One thing on the page (an item or a container).
 * "To put away": where it is now -> where it belongs, and the button that puts it back.
 * "Places": where it belongs, its state, and (Setup) the button to change it.
 */
class TidyCard extends Component {
  render() {
    const { ctx, entry, mode } = this.props;
    const { store, modes } = ctx;
    this.entry = entry;
    const isItem = entry.kind === 'item';
    const thumb = new Thumb({ ctx, item: isItem ? entry.item : undefined, container: isItem ? undefined : entry.container, size: 'm' }).element;
    thumb.addEventListener('click', () => (isItem ? ctx.app.editItem(entry.item.id) : ctx.app.editContainer(entry.container.id)));
    const name = isItem ? entry.item.name : entry.container.name;
    const target = isItem ? placeChip(store, entry.home.container_id, entry.home.location, 'place-home') : roomChip(store, entry.room.id, 'place-home');

    let where;
    if (mode === 'todo') {
      const from = !isItem ? [roomChip(store, entry.container.room_id, 'place-from')]
        : entry.status === 'missing' ? [h('span', { class: 'place-chip place-none' }, icon('help'), t('storedNowhere'))]
          : entry.misplaced.map((p) => placeChip(store, p.container_id, p.location, 'place-from'));
      where = h('div', { class: 'tidy-move' }, h('div', { class: 'tidy-from' }, from), h('span', { class: 'tidy-arrow' }, icon('arrow_forward')), target);
    } else {
      const stateIcon = { ok: 'check_circle', move: 'move_down', missing: 'help' }[entry.status];
      where = h('div', { class: 'tidy-move' }, target,
        h('span', { class: ['tidy-status', `tidy-${entry.status}`] }, icon(stateIcon), t(`tidy_${entry.status}`)));
    }

    this.actions = [];
    const action = (props) => { const b = new IconButton({ size: 'm', captionSide: true, ...props }); this.actions.push(b); return b.element; };
    let button = null;
    if (mode === 'todo') {
      if (entry.status === 'move' && modes.can('move')) button = action({ icon: 'move_down', variant: 'primary', label: t('putAway'), onClick: () => this.tidy() });
      else if (entry.status === 'missing' && modes.allows('item.place')) {
        button = action({ icon: 'add_location_alt', variant: 'secondary', label: t('storeHere'), onClick: () => ctx.app.assignItem(entry.item.id, entry.home.container_id) });
      }
    } else if (modes.can('edit')) {
      button = action({
        icon: 'edit_location_alt', variant: 'secondary', label: t('edit'),
        onClick: () => (isItem ? HomeDialog.open(ctx, { itemId: entry.item.id, home: entry.home }) : editContainerHome(ctx, entry.container.id)),
      });
    }
    this.el = h('div', { class: ['tidy-row', `tidy-row-${entry.status}`] }, thumb,
      h('div', { class: 'tidy-main' }, h('div', { class: 'tidy-name' }, isItem ? null : icon('inventory_2'), name), where),
      h('div', { class: 'tidy-actions' }, button));
    return this.el;
  }

  async tidy() {
    const { ctx } = this.props;
    const ok = this.entry.kind === 'item' ? await tidyItem(ctx, this.entry) : await tidyContainer(ctx, this.entry);
    if (ok && this.el.isConnected) animator.play(this.el, 'success');
    return ok;
  }

  destroy() {
    this.actions.forEach((a) => a.destroy());
    super.destroy?.();
  }
}
