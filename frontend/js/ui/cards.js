import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { debounce, fill, formatQty, h, icon } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { t } from '../core/i18n.js';
import { gestures, gestureAction } from '../core/Modes.js';
import { CONFIG } from '../config.js';
import { IconButton, Stepper, TextField } from './controls.js';
import { Lightbox, qtyLabel } from './dialogs.js';
import { Thumb } from './Thumb.js';
import { reorderHint } from './rooms.js';

/**
 * What follows the pointer when an item card is dragged: always the compact card, whatever the
 * display (list, large…), inside a one-column compact grid so the compact styles apply.
 */
function compactGhost(card) {
  const copy = card.cloneNode(true);
  copy.classList.remove('drag-source');
  const host = h('div', { class: `item-grid view-${CONFIG.dragGhostView} drag-ghost-host` }, copy);
  host.style.width = `${CONFIG.dragGhostWidth}px`;
  return host;
}

/** Item tile in the main grid. Drag it onto a container or the trash; tap to edit. */
export class ItemCard extends Component {
  render() {
    const { ctx, item } = this.props;
    this.thumb = this.adopt(new Thumb({ ctx, item, size: 'card' }));
    this.nameEl = h('div', { class: 'card-name' });
    this.qtyEl = h('span', { class: 'qty-badge' });
    this.dots = h('div', { class: 'card-dots' });
    // Extra details, shown only in the "large" and "list" display modes (see CSS).
    this.identEl = h('div', { class: 'card-ident' });
    this.descEl = h('div', { class: 'card-desc' });
    this.locsEl = h('div', { class: 'card-locs' });
    this.lockEl = h('span', { class: 'private-badge', hidden: true }, icon('lock'));
    // Tag of the items in no container and no room: not in the house yet.
    this.unplacedEl = h('div', { class: 'unplaced-tag', hidden: true, 'data-tip': t('notInHouseTip') },
      icon(CONFIG.unplacedIcon), h('span', {}, t('notInHouse')));
    // Magnifier on the photo: see the profile picture (and gallery) big.
    this.zoomBtn = h('button', { type: 'button', class: 'card-zoom', 'data-no-drag': '', 'aria-label': t('viewPhoto'), 'data-tip': t('viewPhoto'), hidden: true }, icon('zoom_in'));
    this.listen(this.zoomBtn, 'click', (e) => { e.stopPropagation(); this.showPhotos(); });
    const el = h('div', { class: 'item-card', tabindex: '0', role: 'button' },
      this.thumb, this.lockEl, this.zoomBtn,
      h('div', { class: 'card-body' },
        this.unplacedEl,
        h('div', { class: 'card-footer' }, this.nameEl, this.qtyEl),
        h('div', { class: 'card-details' }, this.identEl, this.descEl, this.locsEl)),
      this.dots);
    // Drag: move it; an item stored nowhere is put in the house for the first time.
    gestures(el, {
      click: ['item.edit', 'item.view'],
      drag: () => (this.unplaced ? ['item.place'] : ['item.move']),
    });
    this.listen(el, 'click', () => ctx.app.editItem(this.item.id));
    this.listen(el, 'keydown', (e) => { if (e.key === 'Enter') ctx.app.editItem(this.item.id); });
    // `from`: the container selected when the drag starts (hovering a room tab may change it).
    // browseOnly (explorer results): no dragging, and the whole quantity (no "here / total").
    if (!this.props.browseOnly) this.addCleanup(ctx.drag.draggable(el, () => ({ type: 'item', id: this.item.id, from: ctx.store.selectedContainer() }),
      { ghost: compactGhost }));
    this.el = el;
    this.update(item);
    return el;
  }

  update(item) {
    const { store } = this.props.ctx;
    const prevTotal = this.total;
    this.item = item;
    this.thumb.update({ item });
    this.nameEl.textContent = item.name;
    this.element.setAttribute('aria-label', item.name);
    // The item's own color: a band on top of the card (none if no color).
    this.element.style.setProperty('--item-color', item.color || 'transparent');
    this.element.classList.toggle('has-color', Boolean(item.color));
    this.lockEl.hidden = !this.props.ctx.store.isPrivate(item);
    this.zoomBtn.hidden = !item.profile_image;

    const placements = store.placementsOfItem(item.id);
    this.unplaced = placements.length === 0;
    this.unplacedEl.hidden = !this.unplaced;
    this.element.classList.toggle('is-unplaced', this.unplaced);
    // Tag: the total, or "here / total" when part of it is elsewhere than the shown container / room.
    const { here, total } = this.props.browseOnly
      ? (() => { const n = placements.reduce((s, p) => s + p.quantity, 0); return { here: n, total: n }; })()
      : store.quantityHere(item.id);
    this.total = total;
    const split = item.quantity_type !== 'unique' && here !== total;
    fill(this.qtyEl, icon(CONFIG.quantityIcons[item.quantity_type]),
      split ? h('span', { class: 'qty-here' }, formatQty(here, item.quantity_type)) : null,
      split ? h('span', { class: 'qty-sep' }, '/') : null,
      qtyLabel(total, item));
    this.qtyEl.dataset.tip = split ? t('hereOfTotal', { here: qtyLabel(here, item), total: qtyLabel(total, item) }) : qtyLabel(total, item);
    this.qtyEl.classList.toggle('qty-split', split);
    this.qtyEl.classList.toggle('qty-zero', total === 0);
    if (prevTotal !== undefined && prevTotal !== this.total) animator.play(this.qtyEl, 'pulse');

    fill(this.dots, ...placements.slice(0, 6).map((p) => {
      const c = store.containers.get(p.container_id);
      return c ? paint(h('span', { class: 'dot', 'data-tip': c.name }), c.color) : null;
    }));
    fill(this.identEl, icon('qr_code_2'), item.identifier);
    this.descEl.textContent = item.description;
    this.descEl.hidden = !item.description;
    fill(this.locsEl, ...placements.map((p) => {
      const c = store.containers.get(p.container_id);
      if (!c) return null;
      return h('span', { class: 'loc-chip' },
        paint(h('span', { class: 'loc-icon' }, icon(c.icon)), c.color),
        h('span', { class: 'loc-name' }, c.name),
        h('span', { class: 'loc-qty' }, qtyLabel(p.quantity, item)),
        p.location ? h('span', { class: 'loc-place' }, icon('location_on'), p.location) : null);
    }));
    this.locsEl.hidden = placements.length === 0;

    const open = store.ui.openContainerId;
    this.element.classList.toggle('in-open', Boolean(open) && placements.some((p) => p.container_id === open));
  }
}

/** Profile picture first, then the gallery, in the big viewer. */
ItemCard.prototype.showPhotos = function showPhotos() {
  const { api } = this.props.ctx;
  const files = [...new Set([this.item.profile_image, ...this.item.images.map((i) => i.filename)].filter(Boolean))];
  if (files.length) Lightbox.show(files.map((f) => api.fileUrl(f)));
};

/** Container tile in the side panel: drop target for items, opens its drawer on tap. */
export class ContainerCard extends Component {
  render() {
    const { ctx, container } = this.props;
    this.thumb = this.adopt(new Thumb({ ctx, container, size: 'l' }));
    this.nameEl = h('div', { class: 'card-name' });
    this.countEl = h('span', { class: 'count-badge' });
    this.roomBadge = h('span', { class: 'room-badge' }, icon('home'));
    this.lockEl = h('span', { class: 'private-badge', hidden: true }, icon('lock'));
    const el = h('div', { class: 'container-card', tabindex: '0', role: 'button' },
      this.thumb, this.lockEl, this.nameEl, this.countEl, this.roomBadge);
    if (this.props.browseOnly) {
      // Browse only (put-away page): a tap selects it; no detail, dragging or dropping.
      this.listen(el, 'click', () => ctx.store.setUi({ selectedContainer: this.container.id }));
      this.listen(el, 'keydown', (e) => { if (e.key === 'Enter') ctx.store.setUi({ selectedContainer: this.container.id }); });
      this.el = el;
      this.update(container);
      return el;
    }
    // Tap: show its items; tap it again: its detail; drag: to another room.
    gestures(el, {
      click: () => (ctx.store.ui.selectedContainer === this.container.id ? ['container.detail'] : ['container.select']),
      drag: () => (this.container.loose ? [] : ['container.move']),
    });
    this.listen(el, 'click', () => ctx.app.selectContainer(this.container.id));
    this.listen(el, 'keydown', (e) => { if (e.key === 'Enter') ctx.app.selectContainer(this.container.id); });
    // The loose spot of a room is the room itself: it can't be moved or thrown away.
    this.addCleanup(ctx.drag.draggable(el, () => (gestureAction(ctx.modes, el, 'drag') ? { type: 'container', id: this.container.id } : null)));
    this.addCleanup(ctx.drag.dropTarget(el, {
      // Edit mode: drop a container on another one to put it there in the column.
      accepts: (p) => p.type === 'item'
        || (p.type === 'placement' && ctx.store.placements.get(p.id)?.container_id !== this.container.id)
        || (p.type === 'container' && p.id !== this.container.id && !this.container.loose && ctx.modes.can('edit')),
      // Reordering: no highlight of the tile, only the bar where the dragged container would go.
      highlight: (p) => p.type !== 'container',
      onMove: (p, pos) => { if (p.type === 'container') reorderHint(this.el, containerDropAfter(this.el, pos), columnVertical(this.el)); },
      onLeave: () => reorderHint(this.el, null),
      onDrop: (p, pos) => (p.type === 'container'
        ? ctx.app.run(ctx.store.reorder('containers', p.id, this.container.id, containerDropAfter(this.el, pos)))
        : ctx.app.dropOnContainer(p, this.container.id)),
    }));
    this.el = el;
    this.update(container);
    return el;
  }

  update(container) {
    const { store } = this.props.ctx;
    this.container = container;
    this.thumb.update({ container });
    this.nameEl.textContent = container.loose ? t('loose') : container.name;
    this.element.setAttribute('aria-label', container.loose ? `${container.name} · ${t('loose')}` : container.name);
    this.element.classList.toggle('container-loose', Boolean(container.loose));
    // Loose spot: of a room ("in the room, in no container") or of no room ("in the house, in no room").
    this.element.dataset.tip = container.loose ? t(container.room_id == null ? 'looseNoRoomHint' : 'looseHint') : '';
    this.lockEl.hidden = !container.private;
    const count = this.props.countOf ? this.props.countOf(container) : store.placementsOfContainer(container.id).length;
    if (this.count !== undefined && this.count !== count) animator.play(this.countEl, 'pulse');
    this.count = count;
    this.countEl.textContent = count;
    this.countEl.hidden = count === 0;
    this.element.classList.toggle('active', store.selectedContainer() === container.id);
    this.element.classList.toggle('open', store.ui.openContainerId === container.id);
    // When every room is listed, show which room the container is in.
    const room = store.rooms.get(container.room_id);
    this.roomBadge.hidden = !room || store.ui.room !== 'all';
    if (room) {
      paint(this.roomBadge, room.color);
      this.roomBadge.firstChild.textContent = room.icon;
      this.roomBadge.dataset.tip = room.name;
    }
  }

  celebrate() {
    animator.play(this.element, 'bounce');
  }
}

/**
 * One item-in-container line, with quantity stepper and location.
 * mode 'container' shows the item (container drawer); mode 'item' shows the container (item editor).
 */
export class PlacementRow extends Component {
  render() {
    const { ctx, placement, mode = 'container' } = this.props;
    const { store } = ctx;
    const item = store.items.get(placement.item_id);
    this.thumb = this.adopt(new Thumb({ ctx, size: 'm', ...(mode === 'container' ? { item } : { container: store.containers.get(placement.container_id) }) }));
    this.nameEl = h('div', { class: 'row-name' });
    this.saveQty = debounce((q) => ctx.app.run(store.updatePlacement(this.placement.id, { quantity: q })), 450);
    this.stepper = this.adopt(new Stepper({ value: placement.quantity, type: item.quantity_type, unit: item.unit, compact: true,
      onChange: (q) => { this.lastLocalChange = Date.now(); this.saveQty(q); } }));
    this.location = this.adopt(new TextField({
      icon: 'location_on', label: t('location'), value: placement.location, className: 'row-location',
      onCommit: (v) => ctx.app.run(store.updatePlacement(this.placement.id, { location: v })),
    }));
    const remove = this.adopt(new IconButton({
      icon: 'link_off', variant: 'ghost', size: 'm', label: t('remove'),
      onClick: () => ctx.app.trash({ type: 'placement', id: this.placement.id }),
    }));
    const handle = h('div', { class: 'row-handle', 'aria-hidden': 'true' }, icon('drag_indicator'));
    const el = h('div', { class: 'placement-row' },
      handle, this.thumb, this.nameEl, remove, this.stepper, this.location);
    if (mode === 'container') {
      gestures(this.thumb.element, { click: ['item.edit', 'item.view'] });
      this.listen(this.thumb.element, 'click', () => ctx.app.editItem(this.placement.item_id));
    }
    this.addCleanup(ctx.drag.draggable(el, () => ({ type: 'placement', id: this.placement.id }), { handle: '.row-handle, .thumb' }));
    this.addCleanup(() => this.saveQty.cancel());
    this.update(placement);
    return el;
  }

  update(placement) {
    const { store } = this.props.ctx;
    this.placement = placement;
    const item = store.items.get(placement.item_id);
    const container = store.containers.get(placement.container_id);
    if (!item || !container) return;
    if (this.props.mode === 'item') {
      this.thumb.update({ container });
      this.nameEl.textContent = container.name;
    } else {
      this.thumb.update({ item });
      this.nameEl.textContent = item.name;
    }
    this.stepper.setUnit(item.quantity_type, item.unit);
    this.stepper.element.hidden = item.quantity_type === 'unique';
    // Don't fight the user while their own +/- clicks are still being saved.
    if (!this.lastLocalChange || Date.now() - this.lastLocalChange > 1500) this.stepper.setValue(placement.quantity, true);
    this.location.value = placement.location;
  }
}

/** Dropped on the second half of a container tile, along the column (or row on small screens)? */
function containerDropAfter(el, pos) {
  const r = el.getBoundingClientRect();
  if (!pos) return true;
  return columnVertical(el) ? pos.y > r.top + r.height / 2 : pos.x > r.left + r.width / 2;
}

/** The container column runs top to bottom (a row on small screens). */
function columnVertical(el) {
  const list = el.parentElement;
  return !list || getComputedStyle(list).flexDirection.startsWith('column');
}
