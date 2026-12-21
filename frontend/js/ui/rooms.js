import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { paint, parseHex, toHex, toRgbList, visibleTint } from '../core/colors.js';
import { ColorPicker, randomEntityColor } from './ColorPicker.js';
import { t } from '../core/i18n.js';
import { gestures, gestureAction } from '../core/Modes.js';
import { IconButton, SegmentedControl, TextField, Toast } from './controls.js';
import { ImageDrop } from './ImageDrop.js';
import { KeyedList } from './KeyedList.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';
import { MenuSheet, SubMenu, colorDot, editColor, editIcon, editImage, editText, saving, shortText } from './MenuSheet.js';

/**
 * One tab of the room bar.
 *  kind 'all'  – every container
 *  kind 'none' – containers without a room (drop a container here to take it out of its room)
 *  kind 'room' – a room: tap to filter, tap again to edit, drop a container on it to move it there,
 *                drag it to the trash to delete it.
 */
class RoomTab extends Component {
  render() {
    const { ctx, kind } = this.props;
    this.thumb = this.adopt(new Thumb({ ctx, size: 's', iconName: kind === 'all' ? 'apps' : 'location_off' }));
    this.nameEl = h('span', { class: 'room-name' });
    this.countEl = h('span', { class: 'room-count' });
    this.editHint = h('span', { class: 'room-edit', 'aria-hidden': 'true' }, icon('edit'));
    const el = h('div', { class: ['room-tab', `room-tab-${kind}`], role: kind === 'room' ? 'tab' : 'button', tabindex: '0' },
      this.thumb, this.nameEl, this.countEl, this.editHint);
    this.el = el;

    const browseOnly = Boolean(this.props.browseOnly);
    const activate = () => {
      const { store, app } = ctx;
      if (kind === 'room' && !browseOnly && store.ui.room === this.room.id) app.editRoom(this.room.id);
      else store.setRoomFilter(this.value);
    };
    this.listen(el, 'click', activate);
    this.listen(el, 'keydown', (e) => { if (e.key === 'Enter') activate(); });

    if (browseOnly) {
      // Browse only (put-away page): a tab just filters; no editing, dragging or dropping.
      el.classList.add('browse-only');
      this.update(this.props.room);
      return el;
    }
    if (kind === 'room') {
      // The open room: tap it again to edit it. Drag it to the trash to delete it.
      gestures(el, {
        clickAgain: () => (ctx.store.ui.room === this.room.id ? ['room.edit'] : []),
        drag: ['room.delete'],
      });
      this.addCleanup(ctx.drag.draggable(el, () => (gestureAction(ctx.modes, el, 'drag') ? { type: 'room', id: this.room.id } : null)));
    }
    if (kind !== 'all') {
      this.addCleanup(ctx.drag.dropTarget(el, {
        accepts: (p) => {
          const { store } = ctx;
          // Edit mode: drop a room on another one to put it there (before / after, by the side).
          if (p.type === 'room') return kind === 'room' && p.id !== this.room.id && ctx.modes.can('edit');
          if (p.type === 'container') return !store.containers.get(p.id)?.loose && (store.containers.get(p.id)?.room_id ?? null) !== this.roomId;
          // Items and placements can be put in the room itself, without a container
          // ("No room": in the house, in no room).
          if (kind === 'all') return false;
          if (p.type === 'item') return true;
          if (p.type === 'placement') {
            const c = store.containers.get(store.placements.get(p.id)?.container_id);
            return !(c?.loose && c.room_id === this.roomId);
          }
          return false;
        },
        // Hold an item over a room tab: the room opens, so it can be dropped in one of its containers.
        onEnter: (p) => {
          clearTimeout(this.openTimer);
          if (kind === 'all' || (p.type !== 'item' && p.type !== 'placement')) return;
          this.openTimer = setTimeout(() => {
            if (!ctx.drag.active || ctx.store.ui.room === this.value) return;   // drag over, or already open
            ctx.store.setRoomFilter(this.value);
            animator.play(this.el, 'bounce');
          }, CONFIG.dragOpenRoomDelay ?? 700);
        },
        onLeave: () => { clearTimeout(this.openTimer); reorderHint(this.el, null); },
        // Reordering: no highlight of the tab, only the bar where the dragged room would go.
        highlight: (p) => p.type !== 'room',
        onMove: (p, pos) => { if (p.type === 'room') reorderHint(this.el, dropAfter(this.el, pos), isTall(this.el)); },
        onDrop: (p, pos) => {
          clearTimeout(this.openTimer);
          if (p.type === 'room') return ctx.app.run(ctx.store.reorder('rooms', p.id, this.room.id, dropAfter(this.el, pos)));
          return ctx.app.dropOnRoom(p, this.roomId);
        },
      }));
      this.addCleanup(() => clearTimeout(this.openTimer));
    }
    this.update(this.props.room);
    return el;
  }

  get value() { return this.props.kind === 'room' ? this.room.id : this.props.kind; }
  get roomId() { return this.props.kind === 'room' ? this.room.id : null; }

  update(room) {
    const { store } = this.props.ctx;
    const { kind } = this.props;
    this.room = room;
    let count;
    if (kind === 'room') {
      this.thumb.update({ room });
      this.nameEl.textContent = room.name;
      count = store.toPutAwayIn(room.id);
    } else if (kind === 'none') {
      this.nameEl.textContent = t('noRoom');
      count = store.toPutAwayIn(null);
    } else {
      this.nameEl.textContent = t('allRooms');
      count = store.toPutAwayIn('all');
    }
    // Badge = items whose recommended place is here but which are not put away (hidden when 0).
    if (this.count !== undefined && this.count !== count) animator.play(this.countEl, 'pulse');
    this.count = count;
    this.countEl.textContent = count;
    this.countEl.hidden = count === 0;
    this.countEl.dataset.tip = t('toPutAwayN', { n: count });
    const active = store.ui.room === this.value;
    const becameActive = active && !this.el.classList.contains('active');
    this.el.classList.toggle('active', active);
    this.el.setAttribute('aria-selected', String(active));
    if (kind === 'room') {
      // Inactive tabs are tinted with their room color; the active tab is filled with it.
      this.el.style.setProperty('--tab-color', room.color);
      if (parseHex(room.color)) this.el.style.setProperty('--tab-color-rgb', toRgbList(parseHex(room.color)));
      // Hover: the room's tint, pushed darker (light room colors) or lighter (dark ones) until it shows.
      const surface = parseHex(this.props.ctx.app?.theme?.palette?.surface);   // panel color of the current palette
      if (parseHex(room.color) && surface) {
        this.el.style.setProperty('--tab-hover', toHex(visibleTint(parseHex(room.color), surface, { weight: 0.28, minContrast: 1.22 })));
      }
      paint(this.el, active ? room.color : null);
    }
    this.el.dataset.tip = this.nameEl.textContent;   // + what a tap / drag does (gestures), in the tooltip
    if (becameActive && this.el.isConnected) this.el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  celebrate() {
    animator.play(this.el, 'bounce');
  }
}

/**
 * Horizontal bar of rooms under the top bar.
 * browseOnly: the tabs only filter (no new room, no editing, no drag and drop): put-away page.
 */
export class RoomBar extends Component {
  render() {
    const { ctx, browseOnly = false } = this.props;
    this.allTab = this.adopt(new RoomTab({ ctx, kind: 'all', browseOnly }));
    this.noneTab = this.adopt(new RoomTab({ ctx, kind: 'none', browseOnly }));
    this.listEl = h('div', { class: 'room-list' });
    this.list = new KeyedList(this.listEl, {
      create: (room) => new RoomTab({ ctx, kind: 'room', room, browseOnly }),
      update: (tab, room) => tab.update(room),
    });
    this.addCleanup(() => this.list.destroy());
    const add = this.adopt(new IconButton({
      icon: 'add_home', variant: 'dashed', size: 'm', label: t('newRoom'), captionSide: true, className: 'room-add',
      onClick: () => ctx.app.editRoom(null),
    }));
    for (const evt of ['rooms', 'containers', 'ui', 'placements', 'homes', 'items']) this.watch(ctx.store, evt, () => this.refresh());
    // "All" and "No room" share one split button: left half = All, right half = No room.
    this.split = h('div', { class: 'room-split', role: 'group' }, this.allTab, this.noneTab);
    return h('nav', { class: 'room-bar', role: 'tablist', 'aria-label': t('rooms') },
      this.split, this.listEl, browseOnly ? null : add);
  }

  refresh() {
    const { store } = this.props.ctx;
    this.list.sync(store.sortedRooms());
    this.allTab.update();
    this.noneTab.update();
    // "No room" only matters once rooms exist (or while it is the selected filter).
    this.noneTab.element.hidden = store.rooms.size === 0 && store.ui.room !== 'none';
    this.split.classList.toggle('single', this.noneTab.element.hidden);
  }

  tab(roomId) {
    return roomId == null ? this.noneTab : this.list.get(roomId);
  }
}

/** Create / edit a room: name, description, photo, color and icon. */
export class RoomEditor extends Modal {
  buildContent() {
    const { ctx, room } = this.props;
    const { api, store } = ctx;
    this.room = room ?? null;
    this.color = room?.color ?? randomEntityColor();
    this.iconName = room?.icon ?? CONFIG.roomIcons[0];
    this.imageAction = null;

    this.preview = h('div', { class: 'container-preview' }, icon(this.iconName));
    this.imageDrop = this.adopt(new ImageDrop({
      shape: 'square',
      src: room?.image ? api.fileUrl(room.image) : null,
      emptyIcon: 'add_photo_alternate',
      onFile: (file) => { this.imageAction = { file }; },
      onClear: () => { this.imageAction = 'clear'; },
    }));
    this.name = this.adopt(new TextField({ icon: 'label', label: t('roomName'), value: room?.name ?? '', maxLength: 200 }));
    this.description = this.adopt(new TextField({ icon: 'notes', label: t('description'), value: room?.description ?? '', multiline: true, maxLength: 5000 }));
    this.colorControl = this.adopt(new ColorPicker({
      value: this.color,
      onChange: (v) => { this.color = v; this.paintPreview(); animator.play(this.preview, 'pulse'); },
    }));
    this.iconControl = this.adopt(new SegmentedControl({
      className: 'icon-picker',
      value: this.iconName,
      options: CONFIG.roomIcons.map((name) => ({ value: name, icon: name, label: name })),
      onChange: (v) => { this.iconName = v; this.paintPreview(); animator.play(this.preview, 'pulse'); },
    }));
    this.paintPreview();

    const count = room ? store.containersOfRoom(room.id).length : 0;
    this.saveBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('save'), onClick: () => this.save() }));
    return [
      h('div', { class: 'editor-hero' }, this.preview, this.imageDrop, h('div', { class: 'editor-fields' }, this.name,
        room ? h('div', { class: 'field-title ui-label' }, icon('inventory_2'), t('containersInRoom', { n: count })) : null,
        room ? this.adopt(new IconButton({
          icon: 'photo_library', variant: 'secondary', size: 'm', label: t('showItems'), captionSide: true, className: 'room-explore',
          onClick: () => { this.close(null); ctx.app.openSearch({ roomId: room.id }); },
        })) : null)),
      this.description,
      h('div', { class: 'section-icon' }, icon('palette'), h('span', { class: 'ui-label' }, t('color'))),
      this.colorControl,
      h('div', { class: 'section-icon' }, icon('interests'), h('span', { class: 'ui-label' }, t('icon'))),
      this.iconControl,
      h('div', { class: 'sheet-actions' },
        room ? this.adopt(new IconButton({ icon: 'delete', variant: 'accent', size: 'xl', label: t('delete'), onClick: () => this.remove() })) : null,
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.saveBtn),
    ];
  }

  onOpen() {
    if (!this.room) setTimeout(() => this.name.focus(), 50);
  }

  paintPreview() {
    paint(this.preview, this.color);
    this.preview.firstChild.textContent = this.iconName;
  }

  async save() {
    const { store, app } = this.props.ctx;
    if (!this.name.value) return this.name.invalid();
    const data = { name: this.name.value, description: this.description.value, icon: this.iconName, color: this.color };
    this.saveBtn.setDisabled(true);
    try {
      let room = this.room ? await store.updateRoom(this.room.id, data) : await store.createRoom(data);
      if (this.imageAction === 'clear' && room.image) room = await store.removeRoomImage(room.id);
      else if (this.imageAction?.file) room = await store.uploadRoomImage(room.id, this.imageAction.file);
      if (!this.room) store.setRoomFilter(room.id); // jump to the new room
      this.close(room);
      Toast.show('check_circle', { text: t('saved') });
    } catch (err) {
      this.saveBtn.setDisabled(false);
      app.showError(err);
    }
  }

  async remove() {
    const ok = await this.props.ctx.app.trash({ type: 'room', id: this.room.id });
    if (ok) this.close(null);
  }
}

/** An existing room: one row per thing, each in its own small sheet (MenuSheet.js). */
export class RoomMenu extends MenuSheet {
  static open(ctx, roomId) { return new RoomMenu({ ctx, roomId, sideActions: true, className: 'person-menu-sheet' }).open(); }

  get room() { return this.props.ctx.store.rooms.get(this.props.roomId); }
  watches() { const { store } = this.props.ctx; return [[store, ['rooms', 'containers']]]; }
  alive() { return Boolean(this.room); }

  head() {
    const room = this.room;
    const n = this.props.ctx.store.containersOfRoom(room.id).length;
    return this.standardHead(this.part(new Thumb({ ctx: this.props.ctx, room, size: 'l' })).element, room.name,
      [icon('inventory_2'), t('containersInRoom', { n })]);
  }

  /** Main menu: show its items, and its name, photo and look grouped in a sub-menu. */
  rows() {
    const { app } = this.props.ctx;
    const room = this.room;
    const id = room.id;
    return [
      { icon: 'photo_library', label: t('showItems'), cls: 'menu-main', onClick: async () => { await this.close(null); app.openSearch({ roomId: id }); } },
      { icon: 'edit_note', label: t('roomDetails'), value: h('span', { class: 'menu-value-row' }, colorDot(room.color), icon(room.icon), shortText(room.name, 18)),
        onClick: () => SubMenu.open({ title: t('roomDetails'), rows: () => this.detailRows(), watches: this.watches(), alive: () => this.alive() }) },
    ];
  }

  /** Name, description, photo, color, icon. */
  detailRows() {
    const { ctx } = this.props;
    const { store, api } = ctx;
    const room = this.room;
    const id = room.id;
    const update = (data) => saving(ctx, store.updateRoom(id, data));
    return [
      { icon: 'label', label: t('roomName'), value: room.name,
        onClick: () => editText(ctx, { title: t('roomName'), icon: 'label', value: room.name, required: true, save: (name) => update({ name }) }) },
      { icon: 'notes', label: t('description'), value: shortText(room.description),
        onClick: () => editText(ctx, { title: t('description'), icon: 'notes', value: room.description, multiline: true, maxLength: 5000, save: (description) => update({ description }) }) },
      { icon: 'add_photo_alternate', label: t('photo'), value: room.image ? '1' : '—',
        onClick: () => editImage(ctx, { src: room.image ? api.fileUrl(room.image) : null,
          upload: (file) => saving(ctx, store.uploadRoomImage(id, file)), remove: () => saving(ctx, store.removeRoomImage(id)) }) },
      { icon: 'palette', label: t('color'), value: colorDot(room.color),
        onClick: () => editColor(ctx, { value: room.color, save: (color) => update({ color }) }) },
      { icon: 'interests', label: t('icon'), value: icon(room.icon),
        onClick: () => editIcon(ctx, { icons: CONFIG.roomIcons, value: room.icon, save: (ic) => update({ icon: ic }) }) },
    ];
  }

  actions() {
    const { app } = this.props.ctx;
    const del = this.action('delete', t('delete'), async () => { if (await app.trash({ type: 'room', id: this.room.id })) this.close(null); }, 'accent');
    del.element.classList.add('action-danger');
    return [del];
  }
}

/** Taller than wide: things are put above / below it rather than left / right. */
function isTall(el) {
  const r = el.getBoundingClientRect();
  return r.height > r.width * 1.2;
}

/** Dropped on the second half of `el` (right, or bottom when it is taller than wide)? */
export function dropAfter(el, pos, vertical = isTall(el)) {
  const r = el.getBoundingClientRect();
  if (!pos) return true;
  return vertical ? pos.y > r.top + r.height / 2 : pos.x > r.left + r.width / 2;
}

/**
 * Drag to reorder: a bar on the side of `el` where the dragged thing would go
 * (after: right / bottom; null: none). vertical: a horizontal bar above / below.
 */
export function reorderHint(el, after, vertical = false) {
  el.classList.remove('ro-before-x', 'ro-after-x', 'ro-before-y', 'ro-after-y');
  if (after == null) return;
  el.classList.add(`ro-${after ? 'after' : 'before'}-${vertical ? 'y' : 'x'}`);
}
