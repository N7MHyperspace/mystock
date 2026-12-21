import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, Toast } from './controls.js';
import { Modal } from './Modal.js';
import { ContainerPanel, floodRoomColor } from './panels.js';
import {
  editContainerHome, HomeDialog, pickContainer, pickItem, placeChip, roomChip, tidyContainer, tidyItem,
} from './places.js';
import { RoomBar } from './rooms.js';
import { ScreenFrame } from './ScreenFrame.js';
import { HappyPopup } from './HappyPopup.js';
import { Thumb } from './Thumb.js';

/** The two views of the page: what to put away, and where things belong. */
const VIEWS = {
  todo: { icon: 'move_down', title: 'toPutAway', goTo: 'showTodo' },
  places: { icon: 'where_to_vote', title: 'recommendedPlaces', goTo: 'showPlaces' },
};

/**
 * The "Put away" page, laid out like the main screen: top bar (back, current view, one toggle to
 * the other view), the room bar and the container column (the same explorers as the main screen,
 * sharing its selection), then the cards.
 *
 *  - "To put away": what is not at its recommended place: where it is -> where it belongs, with
 *    Put away (or Store here for something stored nowhere), and Put all away. Tap: see the item.
 *  - "Places": the place editor: where each thing belongs and its state; tap a card to change
 *    it, add new places.
 * The page works the same in Everyday and Setup modes: the places view is what edits places.
 * The explorers only filter (by where things belong: the room, then the container); rooms and
 * containers are not edited here.
 * Props: { ctx, view: 'todo' | 'places' }.
 */
export class TidyPage extends Component {
  render() {
    const { ctx } = this.props;
    this.view = this.props.view ?? 'todo';
    this.cards = [];

    this.titleEl = h('div', { class: 'page-title' });
    this.toggleBtn = this.adopt(new IconButton({
      icon: 'swap_horiz', variant: 'ghost-light', size: 'l', label: t('recommendedPlaces'), className: 'view-toggle',
      onClick: () => this.toggleView(),
    }));
    const back = this.adopt(new IconButton({
      icon: 'arrow_back', variant: 'ghost-light', size: 'l', label: t('back'), className: 'page-back',
      onClick: () => ctx.app.closeTidy(),
    }));
    this.rooms = this.adopt(new RoomBar({ ctx, browseOnly: true }));
    // The tiles count what each container has in this view (to put away / places), not its items.
    this.containers = this.adopt(new ContainerPanel({ ctx, browseOnly: true, countOf: {
      container: (c) => this.entries().filter((e) => e.containerId === c.id).length,
      all: () => this.inRoom(this.entries()).length,
    } }));
    this.summaryEl = h('div', { class: 'tidy-summary' });
    this.gridEl = h('div', { class: 'tidy-list' });
    this.emptyEl = h('div', { class: 'empty-state tidy-empty', hidden: true });

    for (const evt of ['homes', 'placements', 'items', 'containers', 'rooms', 'ui']) this.watch(ctx.store, evt, () => this.refresh());
    // Escape goes back, unless a dialog is open on top of the page.
    const onKey = (e) => { if (e.key === 'Escape' && Modal.stack.length === 0) ctx.app.closeTidy(); };
    window.addEventListener('keydown', onKey);
    this.addCleanup(() => window.removeEventListener('keydown', onKey));

    this.el = h('div', { class: 'main-view tidy-page' },
      h('header', { class: 'topbar page-bar' }, back, this.titleEl, h('div', { class: 'topbar-actions' }, this.toggleBtn)),
      this.rooms,
      h('div', { class: 'main-body' }, this.containers,
        h('div', { class: 'content' },
          h('section', { class: 'item-area tidy-area' }, this.summaryEl, this.gridEl, this.emptyEl))));
    this.refresh();
    return this.el;
  }

  onMount() {
    // "RANGER" turning around the screen while the page is open.
    this.frame = new ScreenFrame({ text: t('putAway').toUpperCase(), variant: 'tidy' });
    this.frame.show();
    this.rooms.refresh();
    this.containers.refresh();
    this.refresh();
    // Opened on "To put away" with nothing to put away (and places defined): a happy popup.
    const { store } = this.props.ctx;
    const anyPlace = store.tidyList().length + store.containerTidyList().length > 0;
    if (this.view === 'todo' && anyPlace && this.entries().length === 0) {
      setTimeout(() => { if (!this._destroyed) HappyPopup.show({ title: t('allPutAway'), text: t('allPutAwayHappy') }); }, 250);
    }
  }

  setView(view) {
    if (!VIEWS[view] || view === this.view) return;
    this.view = view;
    this.refresh();
    animator.play(this.gridEl, 'fadeIn');
  }

  toggleView() { this.setView(this.view === 'todo' ? 'places' : 'todo'); }

  // ---------- data ----------

  /** Entries of the current view: items, then containers, with the room / container they belong to. */
  entries() {
    const { store } = this.props.ctx;
    const todo = this.view === 'todo';
    const roomOf = (containerId) => {
      const c = store.containers.get(containerId);
      return c?.room_id != null && store.rooms.has(c.room_id) ? c.room_id : null;
    };
    const items = store.tidyList()
      .filter((e) => !todo || e.status !== 'ok')
      .map((e) => ({ ...e, kind: 'item', roomId: roomOf(e.home.container_id), containerId: e.home.container_id }));
    const boxes = store.containerTidyList()
      .filter((e) => !todo || e.status === 'move')
      .map((e) => ({ ...e, kind: 'container', roomId: e.room.id, containerId: e.container.id }));
    // In the order of the room bar ("No room" last), so things of a room stay together.
    const order = new Map(store.sortedRooms().map((r, i) => [r.id, i]));
    const rank = (e) => (e.roomId == null ? Infinity : order.get(e.roomId) ?? Infinity);
    return [...items, ...boxes].sort((a, b) => rank(a) - rank(b));
  }

  /** The entries the explorers select: by room ('all' | 'none' | id), then by container. */
  shownEntries() {
    const { store } = this.props.ctx;
    const room = store.ui.room;
    const container = store.selectedContainer();
    if (container != null) return this.entries().filter((e) => e.containerId === container);
    return this.inRoom(this.entries(), room);
  }

  /** Entries that belong in the selected room ('all' | 'none' | id). */
  inRoom(entries, room = this.props.ctx.store.ui.room) {
    if (room === 'all') return entries;
    if (room === 'none') return entries.filter((e) => e.roomId == null);
    return entries.filter((e) => e.roomId === room);
  }

  // ---------- painting ----------

  refresh() {
    const { ctx } = this.props;
    const { store } = ctx;
    const def = VIEWS[this.view];
    const other = VIEWS[this.view === 'todo' ? 'places' : 'todo'];
    fill(this.titleEl, icon(def.icon), h('span', { class: 'ui-label' }, t(def.title)));
    this.toggleBtn.setIcon(other.icon);
    this.toggleBtn.setCaption(t(other.title));
    this.toggleBtn.setTip(t(other.goTo));
    if (this.el) floodRoomColor(this.el, store);

    const shown = this.shownEntries();
    if (this.containers.listEl) this.containers.refresh();   // its counts follow the view
    this.paintSummary(shown);
    this.cards.forEach((c) => c.destroy());
    this.cards = shown.map((entry) => new TidyCard({ ctx, entry, view: this.view }));
    // Same display style as the items (large, normal, compact, list).
    this.gridEl.className = `tidy-list tidy-view-${store.ui.view}`;
    fill(this.gridEl, ...this.cards.map((c) => c.element));
    this.paintEmpty(shown);
  }

  /** One line: how many, and the actions of the view. */
  paintSummary(shown) {
    const { ctx } = this.props;
    const { store } = ctx;
    (this.summaryButtons ?? []).forEach((b) => b.destroy());
    this.summaryButtons = [];
    const btn = (props) => { const b = new IconButton({ size: 'l', captionSide: true, ...props }); this.summaryButtons.push(b); return b.element; };
    let text; let sub = null; const actions = [];
    if (this.view === 'todo') {
      const movable = shown.filter((e) => e.status === 'move').length;
      const missing = shown.filter((e) => e.status === 'missing').length;
      text = t('toPutAwayN', { n: shown.length });
      if (missing) sub = h('span', { class: 'tidy-summary-sub' }, icon('help'), t('nStoredNowhere', { n: missing }));
      if (movable >= 2) actions.push(btn({ icon: 'done_all', variant: 'primary', label: t('putAllAway'), onClick: () => this.tidyAll(shown) }));
    } else {
      text = t('homesN', { n: shown.length });
      actions.push(btn({ icon: 'add_location_alt', variant: 'dashed', label: t('newHome'), onClick: () => this.add() }));
      if (store.rooms.size) actions.push(btn({ icon: 'inventory_2', variant: 'dashed', label: t('newContainerHome'), onClick: () => this.addContainerHome() }));
    }
    fill(this.summaryEl, h('div', { class: 'tidy-summary-text' }, h('span', { class: 'tidy-summary-title' }, text), sub), ...actions);
    this.summaryEl.hidden = shown.length === 0 && actions.length === 0;
  }

  paintEmpty(shown) {
    const { store } = this.props.ctx;
    (this.emptyButtons ?? []).forEach((b) => b.destroy());
    this.emptyButtons = [];
    this.emptyEl.hidden = shown.length > 0;
    if (shown.length) return;
    const btn = (props) => { const b = new IconButton({ size: 'l', captionSide: true, ...props }); this.emptyButtons.push(b); return b.element; };
    const anyPlace = store.tidyList().length + store.containerTidyList().length > 0;
    const filtered = store.ui.room !== 'all' || store.selectedContainer() != null;
    let iconName = 'task_alt'; let text; let action = null;
    if (filtered && this.entries().length) {
      text = this.view === 'todo' ? t('nothingToPutAwayHere') : t('noHomesHere');
      action = btn({ icon: 'select_all', variant: 'secondary', label: t('allRooms'), onClick: () => store.setRoomFilter('all') });
    } else if (this.view === 'todo' && anyPlace) {
      text = t('allPutAway');
    } else {
      iconName = 'where_to_vote'; text = t('noHomesYet');
      if (this.view === 'todo') action = btn({ icon: 'where_to_vote', variant: 'secondary', label: t('definePlaces'), onClick: () => this.setView('places') });
    }
    fill(this.emptyEl, icon(iconName), h('div', { class: 'empty-text ui-label' }, text), action);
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
    this.frame?.el?.remove();
    this.cards.forEach((c) => c.destroy());
    (this.summaryButtons ?? []).forEach((b) => b.destroy());
    (this.emptyButtons ?? []).forEach((b) => b.destroy());
    super.destroy();
  }
}

/**
 * One thing on the page (an item or a container): "it belongs there".
 * To put away: where it is -> where it belongs, and the button that puts it back.
 * Places: where it belongs and its state; tapping the card changes the place. To put away:
 * tapping shows the item. The same in both modes.
 */
class TidyCard extends Component {
  render() {
    const { ctx, entry, view } = this.props;
    const { store } = ctx;
    this.entry = entry;
    const isItem = entry.kind === 'item';
    const thumb = new Thumb({ ctx, item: isItem ? entry.item : undefined, container: isItem ? undefined : entry.container, size: 'm' });
    this.adopt(thumb);
    const name = isItem ? entry.item.name : entry.container.name;
    const target = isItem ? placeChip(store, entry.home.container_id, entry.home.location, 'place-home') : roomChip(store, entry.room.id, 'place-home');

    let where;
    if (view === 'todo') {
      const from = !isItem ? [roomChip(store, entry.container.room_id, 'place-from')]
        : entry.status === 'missing' ? [h('span', { class: 'place-chip place-none' }, icon('help'), t('storedNowhere'))]
          : entry.misplaced.map((p) => placeChip(store, p.container_id, p.location, 'place-from'));
      where = h('div', { class: 'tidy-move' }, h('div', { class: 'tidy-from' }, from), h('span', { class: 'tidy-arrow' }, icon('arrow_forward')), target);
    } else {
      const stateIcon = { ok: 'check_circle', move: 'move_down', missing: 'help' }[entry.status];
      where = h('div', { class: 'tidy-move' }, target,
        h('span', { class: ['tidy-status', `tidy-${entry.status}`] }, icon(stateIcon), t(`tidy_${entry.status}`)));
    }

    // The one button of a card: put it back where it belongs (To put away only).
    this.button = null;
    if (view === 'todo') {
      const props = entry.status === 'move'
        ? { icon: 'move_down', variant: 'primary', label: t('putAway'), onClick: () => this.tidy() }
        : entry.status === 'missing'
          ? { icon: 'add_location_alt', variant: 'secondary', label: t('storeHere'), onClick: () => ctx.app.assignItem(entry.item.id, entry.home.container_id) }
          : null;
      if (props) this.button = new IconButton({ size: 'm', captionSide: true, ...props });
    }
    const actions = h('div', { class: 'tidy-actions', 'data-no-card': '' }, this.button?.element ?? null);

    this.el = h('div', { class: ['tidy-row', `tidy-row-${entry.status}`], tabindex: '0', role: 'button', 'aria-label': name }, thumb,
      h('div', { class: 'tidy-main' }, h('div', { class: 'tidy-name' }, isItem ? null : icon('inventory_2'), name), where),
      actions);
    this.action = view === 'places' ? (isItem ? 'home.edit' : 'containerHome.edit') : (isItem ? 'item.view' : null);
    const tip = { 'home.edit': 'actHomeEdit', 'containerHome.edit': 'actContainerHomeEdit', 'item.view': 'actItemView' }[this.action];
    if (tip) { const s = t(tip); this.el.dataset.tip = s.charAt(0).toUpperCase() + s.slice(1); }
    const open = (e) => { if (!e.target.closest?.('[data-no-card]')) this.open(); };
    this.listen(this.el, 'click', open);
    this.listen(this.el, 'keydown', (e) => { if (e.key === 'Enter') open(e); });
    this.el.classList.toggle('is-clickable', Boolean(this.action));
    return this.el;
  }

  /** Tap: change where it belongs (places view), or see the item (to put away). */
  open() {
    const { ctx } = this.props;
    const { entry } = this;
    switch (this.action) {
      case 'home.edit': return HomeDialog.open(ctx, { itemId: entry.item.id, home: entry.home });
      case 'containerHome.edit': return editContainerHome(ctx, entry.container.id);
      case 'item.view': return ctx.app.viewItem(entry.item.id);
      default: return null;
    }
  }

  async tidy() {
    const { ctx } = this.props;
    const ok = this.entry.kind === 'item' ? await tidyItem(ctx, this.entry) : await tidyContainer(ctx, this.entry);
    if (ok && this.el.isConnected) animator.play(this.el, 'success');
    return ok;
  }

  destroy() {
    this.button?.destroy();
    super.destroy?.();
  }
}
