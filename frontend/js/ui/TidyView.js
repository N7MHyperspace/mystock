import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ChoicePicker } from './ChoicePicker.js';
import { IconButton, SegmentedControl, TextField, Toast } from './controls.js';
import { ConfirmDialog } from './dialogs.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';

/** "Kitchen › Cupboard", "Kitchen · loose" or "Box" for a container id. */
export function placeLabel(store, containerId) {
  const c = store.containers.get(containerId);
  if (!c) return '?';
  const room = store.rooms.get(c.room_id);
  if (c.loose) return `${room?.name ?? c.name} · ${t('loose')}`;
  return room ? `${room.name} › ${c.name}` : c.name;
}

/** Small chip: container icon on its color + label (+ location). */
export function placeChip(store, containerId, location = '', extra = '') {
  const c = store.containers.get(containerId);
  return h('span', { class: ['place-chip', extra] },
    paint(h('span', { class: 'loc-icon' }, icon(c?.icon ?? 'help')), c?.color),
    h('span', { class: 'place-name' }, placeLabel(store, containerId)),
    location ? h('span', { class: 'place-loc' }, icon('location_on'), location) : null);
}

/** Small chip for a room (icon on its color + name), or "No room". */
export function roomChip(store, roomId, extra = '') {
  const room = store.rooms.get(roomId);
  return h('span', { class: ['place-chip', extra] },
    paint(h('span', { class: 'loc-icon' }, icon(room?.icon ?? 'location_off')), room?.color),
    h('span', { class: 'place-name' }, room?.name ?? t('noRoom')));
}

/** Pick a container (without recommended room first; never a room's loose spot). */
export function pickContainer(ctx) {
  const { store } = ctx;
  const list = [...store.containers.values()].filter((c) => !c.loose).sort((a, b) => a.name.localeCompare(b.name));
  const tile = (c) => ({ value: c.id, thumb: new Thumb({ ctx, container: c, size: 'l' }).element, name: c.name, sub: store.rooms.get(c.room_id)?.name ?? t('noRoom') });
  const without = list.filter((c) => c.home_room_id == null);
  const withHome = list.filter((c) => c.home_room_id != null);
  return ChoicePicker.ask({
    question: t('pickContainerQ'), questionIcon: 'inventory_2',
    groups: [
      without.length ? { title: t('withoutRecommendedRoom'), titleIcon: 'help', choices: without.map(tile) } : null,
      withHome.length ? { title: t('withRecommendedRoom'), titleIcon: 'where_to_vote', choices: withHome.map(tile) } : null,
    ].filter(Boolean),
  });
}

/** Pick the recommended room of a container. Resolves a room id, null (no recommendation) or undefined. */
export async function pickHomeRoom(ctx, container) {
  const { store } = ctx;
  const choices = store.sortedRooms().map((r) => ({ value: r.id, thumb: new Thumb({ ctx, room: r, size: 'l' }).element, name: r.name }));
  if (container.home_room_id != null) {
    choices.push({ value: 'none', thumb: h('span', { class: 'thumb thumb-l thumb-empty' }, icon('block')), name: t('noRecommendation') });
  }
  const v = await ChoicePicker.ask({
    question: t('recommendedRoomOf', { name: container.name }), questionIcon: 'where_to_vote',
    groups: [{ choices }], value: container.home_room_id ?? undefined,
  });
  return v === 'none' ? null : v;
}

/** Set / change / remove the recommended room of a container. */
export async function editContainerHome(ctx, containerId) {
  const c = ctx.store.containers.get(containerId);
  if (!c) return;
  const roomId = await pickHomeRoom(ctx, c);
  if (roomId === undefined || roomId === c.home_room_id) return;
  const res = await ctx.app.run(ctx.store.updateContainer(c.id, { home_room_id: roomId }));
  if (res) Toast.show('where_to_vote', { text: t('saved') });
}

/** Move a container back to its recommended room. */
export async function tidyContainer(ctx, entry) {
  return Boolean(await ctx.app.run(ctx.store.updateContainer(entry.container.id, { room_id: entry.room.id })));
}

/** Pick an item (items without recommended place first). Resolves the item id or undefined. */
export function pickItem(ctx) {
  const { store } = ctx;
  const items = store.sortedItems ? store.sortedItems() : [...store.items.values()].sort((a, b) => a.name.localeCompare(b.name));
  const tile = (i) => ({ value: i.id, thumb: new Thumb({ ctx, item: i, size: 'l' }).element, name: i.name, sub: i.identifier });
  const without = items.filter((i) => !store.homeOfItem(i.id));
  const withHome = items.filter((i) => store.homeOfItem(i.id));
  return ChoicePicker.ask({
    question: t('whichItem'), questionIcon: 'category',
    groups: [
      without.length ? { title: t('withoutHome'), titleIcon: 'help', choices: without.map(tile) } : null,
      withHome.length ? { title: t('withHome'), titleIcon: 'where_to_vote', choices: withHome.map(tile) } : null,
    ].filter(Boolean),
  });
}

/**
 * Pick a place: every room ("loose in the room") with its containers, then containers
 * without room. Resolves a container id (a room's loose spot is created if needed) or undefined.
 */
export async function pickPlace(ctx, current = null) {
  const { store } = ctx;
  const byName = (a, b) => a.name.localeCompare(b.name);
  const tile = (c) => ({ value: c.id, thumb: new Thumb({ ctx, container: c, size: 'l' }).element, name: c.name });
  const groups = store.sortedRooms().map((r) => ({
    title: r.name, titleIcon: r.icon,
    choices: [
      { value: `room:${r.id}`, thumb: new Thumb({ ctx, room: r, size: 'l' }).element, name: t('loose'), sub: t('looseHint') },
      ...[...store.containers.values()].filter((c) => c.room_id === r.id && !c.loose).sort(byName).map(tile),
    ],
  }));
  const loose = [...store.containers.values()].filter((c) => (c.room_id == null || !store.rooms.has(c.room_id)) && !c.loose).sort(byName);
  if (loose.length) groups.push({ title: t('noRoom'), titleIcon: 'location_off', choices: loose.map(tile) });
  const cur = store.containers.get(current);
  const value = await ChoicePicker.ask({
    question: t('recommendedPlace'), questionIcon: 'where_to_vote', groups,
    value: cur?.loose && cur.room_id != null ? `room:${cur.room_id}` : current,
  });
  if (value === undefined) return undefined;
  if (typeof value === 'string' && value.startsWith('room:')) {
    const spot = await ctx.app.run(store.looseContainer(Number(value.slice(5))));
    return spot?.id;
  }
  return value;
}

/** Create / edit the recommended place of an item: item → place (+ precise location). */
export class HomeDialog extends Modal {
  static open(ctx, { itemId, home = null }) {
    return new HomeDialog({ ctx, itemId, home, className: 'home-sheet' }).open();
  }

  buildContent() {
    const { ctx, itemId, home } = this.props;
    const { store } = ctx;
    const item = store.items.get(itemId);
    this.containerId = home?.container_id ?? null;
    this.placeHost = h('button', { type: 'button', class: 'home-place' });
    this.listen(this.placeHost, 'click', () => this.changePlace());
    this.location = this.adopt(new TextField({ icon: 'location_on', label: t('preciseLocation'), value: home?.location ?? '', maxLength: 200 }));
    this.saveBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('save'), onClick: () => this.save() }));
    this.paintPlace();
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, icon('where_to_vote'), t('recommendedPlace')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      h('div', { class: 'transfer-visual' },
        this.adopt(new Thumb({ ctx, item, size: 'l' })),
        h('div', { class: 'transfer-arrow' }, icon('arrow_forward')),
        this.placeHost),
      h('div', { class: 'home-item-name' }, item?.name ?? ''),
      this.location,
      h('div', { class: 'sheet-actions' },
        home ? this.adopt(new IconButton({ icon: 'delete', variant: 'accent', size: 'xl', label: t('delete'), onClick: () => this.remove() })) : null,
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.saveBtn),
    ];
  }

  async onOpen() {
    if (this.containerId == null) await this.changePlace();
  }

  paintPlace() {
    const { ctx } = this.props;
    const c = ctx.store.containers.get(this.containerId);
    fill(this.placeHost, 
      c ? new Thumb({ ctx, container: c, size: 'l' }).element : h('span', { class: 'thumb thumb-l thumb-empty' }, icon('add_location_alt')),
      h('span', { class: 'home-place-name' }, c ? placeLabel(ctx.store, c.id) : t('choosePlace')));
  }

  async changePlace() {
    const id = await pickPlace(this.props.ctx, this.containerId);
    if (id === undefined) { if (this.containerId == null) this.close(null); return; }
    this.containerId = id;
    this.paintPlace();
    animator.play(this.placeHost, 'pulse');
  }

  async save() {
    const { ctx, itemId, home } = this.props;
    if (this.containerId == null) return this.changePlace();
    this.saveBtn.setDisabled(true);
    try {
      const x = home
        ? await ctx.store.updateHome(home.id, { container_id: this.containerId, location: this.location.value })
        : await ctx.store.setHome(itemId, this.containerId, this.location.value);
      Toast.show('where_to_vote', { text: t('saved') });
      this.close(x);
    } catch (err) {
      this.saveBtn.setDisabled(false);
      ctx.app.showError(err);
    }
  }

  async remove() {
    const { ctx, home } = this.props;
    const ok = await ConfirmDialog.ask({ icon: 'wrong_location', variant: 'accent', text: t('deleteHomeQ'), confirmLabel: t('delete') });
    if (!ok) return;
    await ctx.app.run(ctx.store.deleteHome(home.id));
    this.close(null);
  }
}

/** One line of the tidy list / of the places list. */
class TidyRow extends Component {
  render() {
    this.el = h('div', { class: 'tidy-row' });
    this.update(this.props.entry);
    return this.el;
  }

  update(entry) {
    const { ctx, mode } = this.props;
    const { store } = ctx;
    const { item, home, misplaced, status } = entry;
    this.entry = entry;
    const thumb = new Thumb({ ctx, item, size: 'm' }).element;
    thumb.addEventListener('click', () => ctx.app.editItem(item.id));
    const statusIcon = { ok: 'check_circle', move: 'move_down', missing: 'help' }[status];
    const target = placeChip(store, home.container_id, home.location, 'place-home');
    let middle;
    if (mode === 'todo') {
      middle = h('div', { class: 'tidy-move' },
        status === 'missing'
          ? h('span', { class: 'place-chip place-none' }, icon('help'), t('storedNowhere'))
          : h('div', { class: 'tidy-from' }, misplaced.map((p) => placeChip(store, p.container_id, p.location, 'place-from'))),
        h('span', { class: 'tidy-arrow' }, icon('arrow_forward')),
        target);
    } else {
      middle = h('div', { class: 'tidy-move' }, target,
        h('span', { class: ['tidy-status', `tidy-${status}`] }, icon(statusIcon), t(`tidy_${status}`)));
    }
    const actions = [];
    if (mode === 'todo') {
      if (status === 'move') actions.push(new IconButton({ icon: 'move_down', variant: 'primary', size: 'm', label: t('putAway'), captionSide: true, onClick: () => this.tidy() }));
      else if (ctx.modes.allows('item.place')) actions.push(new IconButton({ icon: 'add_location_alt', variant: 'secondary', size: 'm', label: t('storeHere'), captionSide: true, onClick: () => ctx.app.assignItem(item.id, home.container_id) }));
    } else if (ctx.modes.can('edit')) {
      actions.push(new IconButton({ icon: 'edit_location_alt', variant: 'secondary', size: 'm', label: t('edit'), onClick: () => HomeDialog.open(ctx, { itemId: item.id, home }) }));
    }
    (this.actions ?? []).forEach((a) => a.destroy());
    this.actions = actions;
    this.el.className = `tidy-row tidy-row-${status}`;
    fill(this.el, thumb,
      h('div', { class: 'tidy-main' }, h('div', { class: 'tidy-name' }, item.name), middle),
      h('div', { class: 'tidy-actions' }, actions.map((a) => a.element)));
  }

  async tidy() {
    const ok = await tidyItem(this.props.ctx, this.entry);
    if (ok) animator.play(this.el, 'success');
  }

  destroy() {
    (this.actions ?? []).forEach((a) => a.destroy());
    super.destroy?.();
  }
}

/** One container of the tidy list / of the recommended rooms list. */
class ContainerTidyRow extends Component {
  render() {
    this.el = h('div', { class: 'tidy-row' });
    this.update(this.props.entry);
    return this.el;
  }

  update(entry) {
    const { ctx, mode } = this.props;
    const { store } = ctx;
    const { container, room, status } = entry;
    this.entry = entry;
    const thumb = new Thumb({ ctx, container, size: 'm' }).element;
    thumb.addEventListener('click', () => ctx.app.editContainer(container.id));
    const target = roomChip(store, room.id, 'place-home');
    const middle = mode === 'todo'
      ? h('div', { class: 'tidy-move' }, roomChip(store, container.room_id, 'place-from'), h('span', { class: 'tidy-arrow' }, icon('arrow_forward')), target)
      : h('div', { class: 'tidy-move' }, target,
        h('span', { class: ['tidy-status', `tidy-${status}`] }, icon(status === 'ok' ? 'check_circle' : 'move_down'), t(`tidy_${status}`)));
    const actions = [];
    if (mode === 'todo') {
      actions.push(new IconButton({ icon: 'move_down', variant: 'primary', size: 'm', label: t('putAway'), captionSide: true, onClick: () => this.tidy() }));
    } else if (ctx.modes.can('edit')) {
      actions.push(new IconButton({ icon: 'edit_location_alt', variant: 'secondary', size: 'm', label: t('edit'), onClick: () => editContainerHome(ctx, container.id) }));
    }
    (this.actions ?? []).forEach((a) => a.destroy());
    this.actions = actions;
    this.el.className = `tidy-row tidy-row-${status}`;
    fill(this.el, thumb,
      h('div', { class: 'tidy-main' }, h('div', { class: 'tidy-name' }, icon('inventory_2'), container.name), middle),
      h('div', { class: 'tidy-actions' }, actions.map((a) => a.element)));
  }

  async tidy() {
    if (await tidyContainer(this.props.ctx, this.entry)) animator.play(this.el, 'success');
  }

  destroy() {
    (this.actions ?? []).forEach((a) => a.destroy());
    super.destroy?.();
  }
}

/** Move every misplaced part of an item to its recommended place (and precise location). */
export async function tidyItem(ctx, entry) {
  const { store, app } = ctx;
  const { home, misplaced } = entry;
  for (const p of misplaced) {
    const data = { container_id: home.container_id };
    if (home.location) data.location = home.location;
    const res = await app.run(store.updatePlacement(p.id, data));
    if (!res) return false;
  }
  return true;
}

/** "Put away": what is not at its recommended place, and the list of recommended places (CRUD). */
export class TidyView extends Modal {
  static open(ctx) {
    return new TidyView({ ctx, className: 'search-sheet tidy-sheet' }).open();
  }

  buildContent() {
    const { ctx } = this.props;
    this.tab = 'todo';
    this.tabs = this.adopt(new SegmentedControl({
      className: 'segmented-big tidy-tabs', value: 'todo',
      options: [
        { value: 'todo', icon: 'move_down', label: t('toPutAway'), caption: t('toPutAway') },
        { value: 'homes', icon: 'where_to_vote', label: t('recommendedPlaces'), caption: t('recommendedPlaces') },
      ],
      onChange: (v) => { this.tab = v; this.refresh(); },
    }));
    this.allBtn = this.adopt(new IconButton({ icon: 'done_all', variant: 'primary', size: 'l', label: t('putAllAway'), captionSide: true, onClick: () => this.tidyAll() }));
    this.addBtn = this.adopt(new IconButton({ icon: 'add_location_alt', variant: 'dashed', size: 'l', label: t('newHome'), captionSide: true, className: 'home-add', onClick: () => this.add() }));
    this.addRoomBtn = this.adopt(new IconButton({ icon: 'inventory_2', variant: 'dashed', size: 'l', label: t('newContainerHome'), captionSide: true, className: 'home-add', onClick: () => this.addContainerHome() }));
    this.summary = h('div', { class: 'tidy-summary ui-label' });
    this.listEl = h('div', { class: 'tidy-list' });
    this.emptyEl = h('div', { class: 'empty-state', hidden: true });
    this.rows = [];
    for (const evt of ['homes', 'placements', 'items', 'containers', 'rooms', 'ui']) this.watch(ctx.store, evt, () => this.refresh());
    this.refresh();
    return [
      h('div', { class: 'search-top' },
        h('div', { class: 'tidy-title' }, icon('move_down'), t('putAwayTitle')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      h('div', { class: 'search-scroll' },
        this.tabs,
        h('div', { class: 'tidy-bar' }, this.summary, this.allBtn, this.addBtn, this.addRoomBtn),
        this.listEl, this.emptyEl),
    ];
  }

  refresh() {
    // Same display style as the main grid (large, normal, compact, list).
    this.listEl.className = `tidy-list tidy-view-${this.props.ctx.store.ui.view}`;
    const { ctx } = this.props;
    const all = ctx.store.tidyList();
    const todo = all.filter((e) => e.status !== 'ok');
    const boxes = ctx.store.containerTidyList();
    const boxTodo = boxes.filter((e) => e.status === 'move');
    const list = this.tab === 'todo' ? todo : all;
    const boxList = this.tab === 'todo' ? boxTodo : boxes;
    this.rows.forEach((r) => r.destroy());
    this.rows = [
      ...list.map((entry) => new TidyRow({ ctx, entry, mode: this.tab })),
      ...boxList.map((entry) => new ContainerTidyRow({ ctx, entry, mode: this.tab })),
    ];
    // Two groups when both kinds are listed: items, then containers.
    const title = (ic, text) => h('div', { class: 'tidy-group ui-label' }, icon(ic), text);
    const itemRows = this.rows.slice(0, list.length).map((r) => r.element);
    const boxRows = this.rows.slice(list.length).map((r) => r.element);
    fill(this.listEl,
      list.length && boxList.length ? title('category', t('items')) : null, ...itemRows,
      list.length && boxList.length ? title('inventory_2', t('containers')) : null, ...boxRows);
    const movable = todo.filter((e) => e.status === 'move').length + boxTodo.length;
    this.allBtn.element.hidden = this.tab !== 'todo' || movable < 2;
    this.addBtn.element.hidden = this.tab !== 'homes' || !ctx.modes.can('create');
    this.addRoomBtn.element.hidden = this.tab !== 'homes' || !ctx.modes.can('create') || ctx.store.rooms.size === 0;
    this.summary.textContent = this.tab === 'todo'
      ? t('toPutAwayN', { n: todo.length + boxTodo.length })
      : t('homesN', { n: all.length + boxes.length });
    const total = list.length + boxList.length;
    this.emptyEl.hidden = total > 0;
    fill(this.emptyEl, 
      icon(this.tab === 'todo' ? 'task_alt' : 'where_to_vote'),
      h('div', { class: 'empty-text ui-label' }, this.tab === 'todo' && all.length + boxes.length ? t('allPutAway') : t('noHomesYet')));
  }

  async tidyAll() {
    const { ctx } = this.props;
    const todo = ctx.store.tidyList().filter((e) => e.status === 'move');
    const boxes = ctx.store.containerTidyList().filter((e) => e.status === 'move');
    let n = 0;
    for (const e of todo) if (await tidyItem(ctx, e)) n++;
    for (const e of boxes) if (await tidyContainer(ctx, e)) n++;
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
    this.rows?.forEach((r) => r.destroy());
    super.destroy();
  }
}
