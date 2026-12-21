/**
 * Recommended places: chips, pickers and the dialog to set where things belong, plus the
 * actions that put things back there. Used by the put-away page and the editors.
 */
import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ChoicePicker } from './ChoicePicker.js';
import { IconButton, TextField, Toast } from './controls.js';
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

/**
 * Containers as a tree for ChoicePicker: one box per room (in the room bar's order), then
 * "No room". leaf(container) -> choice; first(room) -> an extra first choice in a room's box
 * (e.g. "loose in the room"). Rooms with nothing to choose are left out.
 */
export function containerTree(ctx, leaf, { first = null, keepEmpty = false } = {}) {
  const { store } = ctx;
  const byName = (a, b) => a.name.localeCompare(b.name);
  const boxes = store.sortedRooms().map((r) => {
    const children = [first?.(r), ...[...store.containers.values()].filter((c) => c.room_id === r.id && !c.loose).sort(byName).map(leaf)].filter(Boolean);
    return { value: `box:${r.id}`, thumb: new Thumb({ ctx, room: r, size: 'l' }).element, name: r.name, children };
  });
  const homeless = [...store.containers.values()].filter((c) => (c.room_id == null || !store.rooms.has(c.room_id)) && !c.loose).sort(byName);
  boxes.push({ value: 'box:none', thumb: h('span', { class: 'thumb thumb-l thumb-empty' }, icon('location_off')), name: t('noRoom'), children: homeless.map(leaf) });
  // keepEmpty: rooms without container stay (they can be chosen themselves); "No room" only if it has some.
  return boxes.filter((b) => b.children.length || (keepEmpty && b.value !== 'box:none'));
}

/** Pick a container (never a room's loose spot), room by room. */
export function pickContainer(ctx) {
  const { store } = ctx;
  // Each one says its recommended room, if it has one.
  const leaf = (c) => ({
    value: c.id, thumb: new Thumb({ ctx, container: c, size: 'l' }).element, name: c.name,
    sub: store.rooms.get(c.home_room_id) ? t('recommendedRoomIs', { room: store.rooms.get(c.home_room_id).name }) : null,
  });
  return ChoicePicker.ask({ question: t('pickContainerQ'), questionIcon: 'inventory_2', groups: [{ choices: containerTree(ctx, leaf) }] });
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
 * Pick a place, room by room: open a room, then choose the room itself ("loose") or one of its
 * containers; "No room" holds the containers without room. Resolves a container id (a room's loose spot is created if needed) or undefined.
 */
export async function pickPlace(ctx, current = null) {
  const { store } = ctx;
  const leaf = (c) => ({ value: c.id, thumb: new Thumb({ ctx, container: c, size: 'l' }).element, name: c.name });
  // In each room's box, first: the room itself ("loose", in no container).
  const first = (r) => ({ value: `room:${r.id}`, thumb: new Thumb({ ctx, room: r, size: 'l' }).element, name: t('loose'), sub: t('looseHint') });
  const cur = store.containers.get(current);
  const value = await ChoicePicker.ask({
    question: t('recommendedPlace'), questionIcon: 'where_to_vote', groups: [{ choices: containerTree(ctx, leaf, { first }) }],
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
