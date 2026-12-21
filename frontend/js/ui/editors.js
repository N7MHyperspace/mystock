import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { fill, h, icon } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { ColorPicker, randomEntityColor } from './ColorPicker.js';
import { VisibilityControl } from './Visibility.js';
import { HomeDialog, pickPlace, placeChip } from './places.js';
import { canGive, canTake, giveItem, ownerChip, takeItem } from './GiveDialog.js';
import { t } from '../core/i18n.js';
import { PlacementRow } from './cards.js';
import { IconButton, SegmentedControl, Stepper, TextField, Toast } from './controls.js';
import { ConfirmDialog } from './dialogs.js';
import { Gallery } from './Gallery.js';
import { ImageDrop } from './ImageDrop.js';
import { KeyedList } from './KeyedList.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';
import { FieldSheet, MenuSheet, SubMenu, colorDot, editChoice, editColor, editIcon, editImage, editText, saving, shortText } from './MenuSheet.js';

let uid = 0;

/**
 * Create an item (everything on one sheet, applied with the check button). An existing item
 * is edited in ItemMenu (one small sheet per thing). Still able to edit, for compatibility.
 */
export class ItemEditor extends Modal {
  buildContent() {
    const { ctx, item } = this.props;
    const { store, api } = ctx;
    this.item = item ?? null;
    this.removedImageIds = new Set();
    this.gallery = (item?.images ?? []).map((img) => ({ key: `e${img.id}`, kind: 'existing', id: img.id, filename: img.filename, url: api.fileUrl(img.filename) }));
    this.profile = item?.profile_image ? { kind: 'existing' } : null; // existing | file | gallery | null
    this.profileChanged = false;

    this.profileDrop = this.adopt(new ImageDrop({
      shape: 'circle',
      src: item?.profile_image ? api.fileUrl(item.profile_image) : null,
      emptyIcon: 'add_a_photo',
      onFile: (file) => this.setProfile({ kind: 'file', file }),
      onClear: () => this.setProfile(null),
    }));
    this.name = this.adopt(new TextField({ icon: 'label', label: t('name'), value: item?.name ?? '', maxLength: 200 }));
    this.identifier = this.adopt(new TextField({ icon: 'qr_code_2', label: t('identifier'), value: item?.identifier ?? '', maxLength: 64, className: 'mono' }));
    this.description = this.adopt(new TextField({ icon: 'notes', label: t('description'), value: item?.description ?? '', multiline: true, maxLength: 5000 }));

    this.qtype = item?.quantity_type ?? (CONFIG.defaultQuantityType in CONFIG.quantityIcons ? CONFIG.defaultQuantityType : 'unique');
    this.unit = item?.unit ?? (store.units[this.qtype] ?? ['pcs'])[0];
    this.typeControl = this.adopt(new SegmentedControl({
      className: 'segmented-big qtype-picker',
      value: this.qtype,
      options: Object.entries(CONFIG.quantityIcons).map(([value, ic]) => ({ value, icon: ic, label: t(value), caption: t(value) })),
      onChange: (v) => { this.qtype = v; this.unit = (store.units[v] ?? ['pcs'])[0]; this.renderUnits(); this.syncInitialStepper(); },
    }));
    this.unitHost = h('div', { class: 'unit-host' });
    this.colorValue = item?.color ?? null;
    this.itemColor = this.adopt(new ColorPicker({ value: this.colorValue, allowNone: true, onChange: (v) => { this.colorValue = v; } }));
    this.visibility = this.adopt(new VisibilityControl({ ctx, entity: item, kind: 'item' }));
    this.renderUnits();

    this.galleryView = this.adopt(new Gallery({
      onAdd: (files) => {
        for (const file of files) this.gallery.push({ key: `n${++uid}`, kind: 'new', file, url: URL.createObjectURL(file) });
        this.refreshGallery();
      },
      onRemove: (entry) => {
        if (entry.kind === 'existing') this.removedImageIds.add(entry.id);
        this.gallery = this.gallery.filter((e) => e !== entry);
        if (this.profile?.entry === entry) this.setProfile(null);
        this.refreshGallery();
      },
      onStar: (entry) => this.setProfile({ kind: 'gallery', entry }),
    }));

    const nodes = [
      h('div', { class: 'editor-hero' }, this.profileDrop, h('div', { class: 'editor-fields' }, this.name, this.identifier)),
      this.description,
      h('div', { class: 'section-icon' }, icon('calculate'), h('span', { class: 'ui-label' }, t('quantityType'))),
      h('div', { class: 'editor-section' }, this.typeControl, this.unitHost),
      h('div', { class: 'section-icon' }, icon('visibility'), h('span', { class: 'ui-label' }, t('whoCanSee'))),
      this.visibility,
      h('div', { class: 'section-icon' }, icon('palette'), h('span', { class: 'ui-label' }, t('color'))),
      this.itemColor,
      h('div', { class: 'editor-section editor-section-col' }, h('div', { class: 'section-icon' }, icon('photo_library'), h('span', { class: 'ui-label' }, t('photos'))), this.galleryView),
    ];

    if (!item && store.selectedContainer() != null) nodes.push(this.buildInitialPlace(store.selectedContainer()));

    this.saveBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('save'), onClick: () => this.save() }));
    // Consume: some is used up and leaves the stock (items with a quantity, when some is in stock).
    this.consumeBtn = item ? this.adopt(new IconButton({ icon: 'remove_shopping_cart', variant: 'secondary', size: 'xl', label: t('consume'), onClick: () => ctx.app.consumeItem(item.id) })) : null;
    this.restockBtn = item ? this.adopt(new IconButton({ icon: 'add_shopping_cart', variant: 'secondary', size: 'xl', label: t('restock'), onClick: () => ctx.app.restockItem(item.id) })) : null;
    if (this.consumeBtn) {
      const paintConsume = () => {
        this.consumeBtn.element.hidden = this.qtype === 'unique' || !store.canConsume(item.id);
        this.restockBtn.element.hidden = this.qtype === 'unique' || !store.canRestock(item.id);
      };
      paintConsume();
      this.watch(store, 'placements', paintConsume);
    }
    nodes.push(h('div', { class: 'sheet-actions' },
      item ? this.adopt(new IconButton({ icon: 'delete', variant: 'accent', size: 'xl', label: t('delete'), onClick: () => this.remove() })) : null,
      this.consumeBtn,
      this.restockBtn,
      this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
      this.saveBtn));
    this.refreshGallery();
    return nodes;
  }

  onOpen() {
    if (!this.item) setTimeout(() => this.name.focus(), 50);
  }

  /** Making someone else's thing private hides it from me too: ask first. */
  confirmHide() {
    return ConfirmDialog.ask({ icon: 'lock', variant: 'accent', text: t('confirmHide', { name: this.visibility.owner ?? '?' }), confirmLabel: t('private') });
  }

  renderUnits() {
    const units = this.props.ctx.store.units[this.qtype] ?? ['pcs'];
    this.unitControl?.destroy();
    this.unitHost.replaceChildren();
    if (units.length < 2) return;
    if (!units.includes(this.unit)) this.unit = units[0];
    this.unitControl = new SegmentedControl({
      className: 'segmented-units',
      value: this.unit,
      options: units.map((u) => ({ value: u, text: u, label: u })),
      onChange: (u) => { this.unit = u; this.syncInitialStepper(); },
    });
    this.unitControl.mount(this.unitHost, { animate: 'popIn' });
  }

  setProfile(profile) {
    this.profile = profile;
    this.profileChanged = true;
    if (profile?.kind === 'gallery') {
      this.profileDrop.setSrc(profile.entry.url);
      animator.play(this.profileDrop.element, 'success');
    } else if (profile === null) {
      this.profileDrop.setSrc(null);
    }
    this.refreshGallery();
  }

  refreshGallery() {
    let starred = null;
    if (this.profile?.kind === 'gallery') starred = this.profile.entry.key;
    else if (this.profile?.kind === 'existing') starred = this.gallery.find((e) => e.filename === this.item?.profile_image)?.key ?? null;
    this.galleryView.setEntries(this.gallery, starred);
  }

  /**
   * New item while a container is selected: it will be stored there (quantity + location),
   * unless the user changes the place or removes it.
   */
  buildInitialPlace(containerId) {
    const { ctx } = this.props;
    this.initialPlace = { containerId };
    this.initialStepper = this.adopt(new Stepper({ value: 1, type: this.qtype, unit: this.unit }));
    this.initialLocation = this.adopt(new TextField({ icon: 'location_on', label: t('location'), value: '', maxLength: 200 }));
    const chipHost = h('button', { type: 'button', class: 'home-edit', 'data-tip': t('choosePlace') });
    const paintChip = () => fill(chipHost, placeChip(ctx.store, this.initialPlace.containerId), icon('swap_horiz'));
    chipHost.addEventListener('click', async () => {
      const id = await pickPlace(ctx, this.initialPlace.containerId);
      if (id === undefined) return;
      this.initialPlace.containerId = id;
      paintChip();
      animator.play(chipHost, 'pulse');
    });
    paintChip();
    const remove = this.adopt(new IconButton({
      icon: 'link_off', variant: 'ghost', size: 'm', label: t('dontStore'), captionSide: true,
      onClick: () => { this.initialPlace = null; animator.exit(section, 'popOut'); },
    }));
    const section = h('div', { class: 'editor-section editor-section-col initial-place' },
      h('div', { class: 'section-icon' }, icon('move_to_inbox'), h('span', { class: 'ui-label' }, t('storedIn'))),
      h('div', { class: 'initial-place-line' }, chipHost, remove),
      h('div', { class: 'initial-place-line' }, this.initialStepper, this.initialLocation));
    this.syncInitialStepper();
    return section;
  }

  syncInitialStepper() {
    if (!this.initialStepper) return;
    this.initialStepper.setUnit(this.qtype, this.unit);
    this.initialStepper.element.hidden = this.qtype === 'unique';
    if (this.qtype === 'count' && !this.initialStepper.value) this.initialStepper.setValue(1);
  }

  async save() {
    const { store, app } = this.props.ctx;
    if (!this.name.value) return this.name.invalid();
    const data = {
      name: this.name.value,
      identifier: this.identifier.value,
      description: this.description.value,
      quantity_type: this.qtype,
      unit: this.unit,
      color: this.colorValue,
    };
    // New: created directly private or public. Existing: privacy is applied last, after the
    // pictures, because making someone else's item private hides it from me.
    if (!this.item) data.private = this.visibility.value;
    if (this.visibility.hidesForMe && !(await this.confirmHide())) return;
    this.saveBtn.setDisabled(true);
    this.saveBtn.setIcon('progress_activity');
    this.saveBtn.element.classList.add('spinning');
    try {
      let item = this.item ? await store.updateItem(this.item.id, data) : await store.createItem(data);
      const id = item.id;
      for (const imageId of this.removedImageIds) item = await store.deleteImage(id, imageId);

      const fresh = this.gallery.filter((e) => e.kind === 'new');
      if (fresh.length) {
        item = await store.uploadImages(id, fresh.map((e) => e.file));
        // Uploaded images come back appended in order: remember their new ids.
        item.images.slice(-fresh.length).forEach((img, i) => { fresh[i].id = img.id; });
      }

      if (this.profileChanged) {
        const p = this.profile;
        if (p?.kind === 'file') await store.uploadProfile(id, p.file);
        else if (p?.kind === 'gallery' && p.entry.id) await store.imageAsProfile(id, p.entry.id);
        else if (!p && item.profile_image) await store.removeProfile(id);
      }
      if (!this.item && this.initialPlace && store.containers.has(this.initialPlace.containerId)) {
        const qty = this.qtype === 'unique' ? 1 : this.initialStepper.value;
        await store.place(id, this.initialPlace.containerId, qty, this.initialLocation.value);
        app.celebrate?.(this.initialPlace.containerId);
      }
      if (this.item && this.visibility.changed) item = await store.updateItem(id, { private: this.visibility.value });
      this.close(item);
      Toast.show('check_circle', { variant: 'primary', text: t('saved') });
    } catch (err) {
      this.saveBtn.setDisabled(false);
      this.saveBtn.setIcon('check');
      this.saveBtn.element.classList.remove('spinning');
      if (err.detail === 'identifier_taken') this.identifier.invalid();
      app.showError(err);
    }
  }

  async remove() {
    const ok = await this.props.ctx.app.trash({ type: 'item', id: this.item.id });
    if (ok) this.close(null);
  }
}

/** Create / edit a container: name, description, icon, palette color, picture. */
export class ContainerEditor extends Modal {
  buildContent() {
    const { ctx, container } = this.props;
    const { api } = ctx;
    this.container = container ?? null;
    this.color = container?.color ?? randomEntityColor();
    this.iconName = container?.icon ?? CONFIG.containerIcons[0];
    this.imageAction = null; // { file } | 'clear' | null
    const { store } = ctx;
    const filter = store.ui.room;
    this.roomId = container ? (container.room_id ?? null) : (typeof filter === 'number' ? filter : null);
    this.roomControl = store.rooms.size ? this.adopt(new SegmentedControl({
      className: 'room-picker',
      value: this.roomId ?? 'none',
      options: [
        { value: 'none', icon: 'location_off', label: t('noRoom'), caption: t('noRoom') },
        ...store.sortedRooms().map((r) => ({ value: r.id, icon: r.icon, label: r.name, caption: r.name })),
      ],
      onChange: (v) => { this.roomId = v === 'none' ? null : v; },
    })) : null;
    // Recommended room: where the container should be put back ("Put away" lists it otherwise).
    this.homeRoomId = container?.home_room_id ?? null;
    this.homeRoomControl = store.rooms.size && !container?.loose ? this.adopt(new SegmentedControl({
      className: 'room-picker',
      value: this.homeRoomId ?? 'none',
      options: [
        { value: 'none', icon: 'block', label: t('noRecommendation'), caption: t('noRecommendation') },
        ...store.sortedRooms().map((r) => ({ value: r.id, icon: r.icon, label: r.name, caption: r.name })),
      ],
      onChange: (v) => { this.homeRoomId = v === 'none' ? null : v; },
    })) : null;

    this.imageDrop = this.adopt(new ImageDrop({
      shape: 'square',
      src: container?.image ? api.fileUrl(container.image) : null,
      emptyIcon: 'add_photo_alternate',
      onFile: (file) => { this.imageAction = { file }; },
      onClear: () => { this.imageAction = 'clear'; },
    }));
    this.preview = h('div', { class: 'container-preview' }, icon(this.iconName));
    this.name = this.adopt(new TextField({ icon: 'label', label: t('name'), value: container?.name ?? '', maxLength: 200 }));
    this.description = this.adopt(new TextField({ icon: 'notes', label: t('description'), value: container?.description ?? '', multiline: true, maxLength: 5000 }));

    this.colorControl = this.adopt(new ColorPicker({
      value: this.color,
      onChange: (v) => { this.color = v; this.paintPreview(); animator.play(this.preview, 'pulse'); },
    }));
    this.visibility = this.adopt(new VisibilityControl({ ctx, entity: container }));
    this.iconControl = this.adopt(new SegmentedControl({
      className: 'icon-picker',
      value: this.iconName,
      options: CONFIG.containerIcons.map((name) => ({ value: name, icon: name, label: name })),
      onChange: (v) => { this.iconName = v; this.paintPreview(); animator.play(this.preview, 'pulse'); },
    }));
    this.paintPreview();

    this.saveBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('save'), onClick: () => this.save() }));
    return [
      h('div', { class: 'editor-hero' }, this.preview, this.imageDrop, h('div', { class: 'editor-fields' }, this.name)),
      this.description,
      this.roomControl ? h('div', { class: 'section-icon' }, icon('home'), h('span', { class: 'ui-label' }, t('room'))) : null,
      this.roomControl,
      this.homeRoomControl ? h('div', { class: 'section-icon' }, icon('where_to_vote'), h('span', { class: 'ui-label' }, t('recommendedRoom'))) : null,
      this.homeRoomControl,
      h('div', { class: 'section-icon' }, icon('visibility'), h('span', { class: 'ui-label' }, t('whoCanSee'))),
      this.visibility,
      h('div', { class: 'section-icon' }, icon('palette'), h('span', { class: 'ui-label' }, t('color'))),
      this.colorControl,
      h('div', { class: 'section-icon' }, icon('interests'), h('span', { class: 'ui-label' }, t('icon'))),
      this.iconControl,
      h('div', { class: 'sheet-actions' },
        container ? this.adopt(new IconButton({ icon: 'delete', variant: 'accent', size: 'xl', label: t('delete'), onClick: () => this.remove() })) : null,
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.saveBtn),
    ];
  }

  onOpen() {
    if (!this.container) setTimeout(() => this.name.focus(), 50);
  }

  /** Making someone else's thing private hides it from me too: ask first. */
  confirmHide() {
    return ConfirmDialog.ask({ icon: 'lock', variant: 'accent', text: t('confirmHide', { name: this.visibility.owner ?? '?' }), confirmLabel: t('private') });
  }

  paintPreview() {
    paint(this.preview, this.color);
    this.preview.firstChild.textContent = this.iconName;
  }

  async save() {
    const { store, app } = this.props.ctx;
    if (!this.name.value) return this.name.invalid();
    const data = { name: this.name.value, description: this.description.value, icon: this.iconName, color: this.color, room_id: this.roomId };
    if (this.homeRoomControl) data.home_room_id = this.homeRoomId;
    if (!this.container) data.private = this.visibility.value;
    if (this.visibility.hidesForMe && !(await this.confirmHide())) return;
    this.saveBtn.setDisabled(true);
    try {
      let c = this.container ? await store.updateContainer(this.container.id, data) : await store.createContainer(data);
      if (this.imageAction === 'clear' && c.image) c = await store.removeContainerImage(c.id);
      else if (this.imageAction?.file) c = await store.uploadContainerImage(c.id, this.imageAction.file);
      if (this.container && this.visibility.changed) c = await store.updateContainer(c.id, { private: this.visibility.value });
      this.close(c);
      Toast.show('check_circle', { text: t('saved') });
    } catch (err) {
      this.saveBtn.setDisabled(false);
      app.showError(err);
    }
  }

  async remove() {
    const ok = await this.props.ctx.app.trash({ type: 'container', id: this.container.id });
    if (ok) this.close(null);
  }
}

// ------------------------------------------------------------------------------------------
// Editing an existing item / container: menus of small sheets (MenuSheet.js). Each sheet
// saves on its own, so nothing is lost when one is closed, and the menu shows the new values.

/** Lines of the item's containers (quantities save live) and "add to" chips. */
function placementsContent(sheet, ctx, itemId) {
  const { store } = ctx;
  const rowsEl = h('div', { class: 'editor-placements' });
  const chipsEl = h('div', { class: 'container-chips' });
  const list = new KeyedList(rowsEl, {
    create: (p) => new PlacementRow({ ctx, placement: p, mode: 'item' }),
    update: (row, p) => row.update(p),
    enter: 'slideUp',
  });
  sheet.addCleanup(() => list.destroy());
  const chips = new KeyedList(chipsEl, {
    create: (c) => {
      const chip = new IconButton({ icon: 'add', variant: 'chip', size: 'l', label: c.name, caption: false, onClick: () => ctx.app.assignItem(itemId, c.id) });
      const thumb = new Thumb({ ctx, container: c, size: 's' });
      fill(chip.element, thumb.element, h('span', { class: 'chip-name' }, c.name), icon('add', 'chip-plus'));
      return chip;
    },
    update: () => {},
  });
  sheet.addCleanup(() => chips.destroy());
  const refresh = () => {
    const mine = store.placementsOfItem(itemId);
    list.sync(mine);
    const used = new Set(mine.map((p) => p.container_id));
    chips.sync(store.sortedContainers().filter((c) => !used.has(c.id)));
  };
  sheet.watch(store, 'placements', refresh);
  sheet.watch(store, 'containers', refresh);
  refresh();
  return [rowsEl, h('div', { class: 'section-icon section-sub' }, icon('add_circle'), h('span', { class: 'ui-label' }, t('addTo'))), chipsEl];
}

/** Owner of the item, and "Give" (to someone, or to the common pool) / "Take it". */
function ownerContent(sheet, ctx, itemId) {
  const host = h('div', { class: 'owner-line' });
  let btn = null;
  const paintOwner = () => {
    const item = ctx.store.items.get(itemId);
    if (!item) { sheet.close(null); return; }
    btn?.destroy();
    if (canGive(ctx.store, item)) {
      btn = new IconButton({
        icon: 'volunteer_activism', variant: 'primary', size: 'l', label: t('give'), captionSide: true,
        onClick: () => giveItem(ctx, ctx.store.items.get(itemId)),
      });
    } else if (canTake(ctx.store, item)) {
      btn = new IconButton({
        icon: 'front_hand', variant: 'primary', size: 'l', label: t('takeIt'), captionSide: true,
        onClick: () => takeItem(ctx, ctx.store.items.get(itemId)),
      });
    } else btn = null;
    const note = !btn && ctx.store.inPrivateContainer(item.id) && item.owner_id === ctx.store.me?.id
      ? h('span', { class: 'visibility-hint ui-label' }, icon('lock'), h('span', {}, t('moveOutToGive'))) : null;
    // Just the button when there is one (the menu row already says who owns it).
    fill(host, btn ? null : ownerChip(ctx.store, item), btn, note);
  };
  sheet.addCleanup(() => btn?.destroy());
  sheet.watch(ctx.store, 'items', paintOwner);
  paintOwner();
  return [host];
}

/** Who can see it (public / private); making someone else's thing private asks first. */
function visibilitySheet(ctx, { entity, kind, save }) {
  let control;
  return FieldSheet.open({
    title: t('whoCanSee'),
    content: (sheet) => [control = sheet.adopt(new VisibilityControl({ ctx, entity, kind }))],
    onSave: async () => {
      if (!control.changed) return true;
      if (control.hidesForMe) {
        const ok = await ConfirmDialog.ask({ icon: 'lock', variant: 'accent', text: t('confirmHide', { name: control.owner ?? '?' }), confirmLabel: t('private') });
        if (!ok) return false;
      }
      return save(control.value);
    },
  });
}

/** Photos of an item: profile picture and gallery; every change is saved at once. */
function photosSheet(ctx, itemId) {
  const { store, api } = ctx;
  return FieldSheet.open({
    title: t('photos'),
    content: (sheet) => {
      const item = () => store.items.get(itemId);
      const run = (p) => p.catch((err) => ctx.app.showError(err));
      const drop = sheet.adopt(new ImageDrop({
        shape: 'circle', emptyIcon: 'add_a_photo', caption: t('profilePhoto'),
        src: item()?.profile_image ? api.fileUrl(item().profile_image) : null,
        onFile: (file) => run(store.uploadProfile(itemId, file)),
        onClear: () => run(store.removeProfile(itemId)),
      }));
      const gallery = sheet.adopt(new Gallery({
        onAdd: (files) => run(store.uploadImages(itemId, files)),
        onRemove: (entry) => run(store.deleteImage(itemId, entry.id)),
        onStar: (entry) => run(store.imageAsProfile(itemId, entry.id)),
      }));
      const paintAll = () => {
        const it = item();
        if (!it) { sheet.close(null); return; }
        const entries = (it.images ?? []).map((img) => ({ key: `e${img.id}`, kind: 'existing', id: img.id, filename: img.filename, url: api.fileUrl(img.filename) }));
        gallery.setEntries(entries, entries.find((e) => e.filename === it.profile_image)?.key ?? null);
        drop.setSrc(it.profile_image ? api.fileUrl(it.profile_image) : null);
      };
      // Build the nodes first: components render lazily, and painting needs them drawn.
      const nodes = [h('div', { class: 'picture-preview' }, drop), h('div', {}, gallery)];
      sheet.watch(store, 'items', paintAll);
      paintAll();
      return nodes;
    },
  });
}

/** Quantity type and unit of an item. */
function quantitySheet(ctx, item) {
  const { store } = ctx;
  let qtype = item.quantity_type;
  let unit = item.unit;
  return FieldSheet.open({
    title: t('quantityType'),
    content: (sheet) => {
      const unitHost = h('div', { class: 'unit-host' });
      let unitControl = null;
      const renderUnits = () => {
        unitControl?.destroy();
        unitHost.replaceChildren();
        const units = store.units[qtype] ?? ['pcs'];
        if (!units.includes(unit)) unit = units[0];
        if (units.length < 2) return;
        unitControl = new SegmentedControl({
          className: 'segmented-units', value: unit,
          options: units.map((u) => ({ value: u, text: u, label: u })),
          onChange: (u) => { unit = u; },
        });
        unitControl.mount(unitHost, { animate: 'popIn' });
      };
      sheet.addCleanup(() => unitControl?.destroy());
      const typeControl = sheet.adopt(new SegmentedControl({
        className: 'segmented-big qtype-picker', value: qtype,
        options: Object.entries(CONFIG.quantityIcons).map(([value, ic]) => ({ value, icon: ic, label: t(value), caption: t(value) })),
        onChange: (v) => { qtype = v; unit = (store.units[v] ?? ['pcs'])[0]; renderUnits(); },
      }));
      renderUnits();
      return [h('div', { class: 'editor-section' }, typeControl, unitHost)];
    },
    onSave: () => (qtype === item.quantity_type && unit === item.unit ? true
      : saving(ctx, store.updateItem(item.id, { quantity_type: qtype, unit }))),
  });
}

/** An existing item: one row per thing, each in its own small sheet. */
export class ItemMenu extends MenuSheet {
  static open(ctx, itemId) { return new ItemMenu({ ctx, itemId, sideActions: true, className: 'person-menu-sheet item-menu-sheet' }).open(); }

  get item() { return this.props.ctx.store.items.get(this.props.itemId); }
  watches() { const { store } = this.props.ctx; return [[store, ['items', 'placements', 'homes', 'containers']]]; }
  alive() { return Boolean(this.item); }

  head() {
    const item = this.item;
    return this.standardHead(this.part(new Thumb({ ctx: this.props.ctx, item, size: 'l' })).element, item.name,
      item.identifier ? h('span', { class: 'mono' }, item.identifier) : null);
  }

  /** Name, identifier, description, photos and color: grouped in their own sub-menu. */
  detailRows() {
    const { ctx } = this.props;
    const { store } = ctx;
    const item = this.item;
    const id = item.id;
    const update = (data) => saving(ctx, store.updateItem(id, data));
    return [
      { icon: 'label', label: t('name'), value: item.name,
        onClick: () => editText(ctx, { title: t('name'), icon: 'label', value: item.name, required: true, save: (name) => update({ name }) }) },
      { icon: 'qr_code_2', label: t('identifier'), value: h('span', { class: 'mono' }, item.identifier ?? ''),
        onClick: () => editText(ctx, { title: t('identifier'), icon: 'qr_code_2', value: item.identifier, maxLength: 64, className: 'mono',
          save: async (identifier, field) => {
            try { await store.updateItem(id, { identifier }); Toast.show('check_circle', { text: t('saved') }); return true; } catch (err) {
              if (err.detail === 'identifier_taken') field.invalid();
              ctx.app.showError(err);
              return false;
            }
          } }) },
      { icon: 'notes', label: t('description'), value: shortText(item.description),
        onClick: () => editText(ctx, { title: t('description'), icon: 'notes', value: item.description, multiline: true, maxLength: 5000, save: (description) => update({ description }) }) },
      { icon: 'photo_library', label: t('photos'), value: String((item.images ?? []).length || (item.profile_image ? 1 : 0) || ''), onClick: () => photosSheet(ctx, id) },
      { icon: 'palette', label: t('color'), value: colorDot(item.color),
        onClick: () => editColor(ctx, { value: item.color, allowNone: true, save: (color) => update({ color }) }) },
    ];
  }

  rows() {
    const { ctx } = this.props;
    const { store } = ctx;
    const item = this.item;
    const id = item.id;
    const update = (data) => saving(ctx, store.updateItem(id, data));
    const home = store.homeOfItem(id);
    const places = store.placementsOfItem(id).length;
    return [
      { icon: 'edit_note', label: t('details'), value: shortText(item.name, 22), cls: 'menu-main',
        onClick: () => SubMenu.open({ title: t('details'), rows: () => this.detailRows(), watches: this.watches(), alive: () => this.alive() }) },
      { icon: CONFIG.quantityIcons[item.quantity_type] ?? 'calculate', label: t('quantityType'),
        value: item.quantity_type === 'unique' || item.quantity_type === 'count' ? t(item.quantity_type) : `${t(item.quantity_type)} · ${item.unit}`,
        onClick: () => quantitySheet(ctx, item) },
      { icon: 'inventory_2', label: t('containers'), value: places ? String(places) : '—',
        onClick: () => FieldSheet.open({ title: t('containers'), content: (sheet) => placementsContent(sheet, ctx, id) }) },
      { icon: 'where_to_vote', label: t('recommendedPlace'), value: home ? placeChip(store, home.container_id, home.location, 'place-home') : '—',
        onClick: () => HomeDialog.open(ctx, { itemId: id, home: store.homeOfItem(id) }) },
      { icon: item.private ? 'lock' : 'public', label: t('whoCanSee'), value: item.private ? t('private') : t('public'),
        onClick: () => visibilitySheet(ctx, { entity: item, kind: 'item', save: (value) => update({ private: value }) }) },
      { icon: 'person', label: t('owner'), value: ownerChip(store, item),
        onClick: () => FieldSheet.open({ title: t('owner'), bare: true, className: 'profile-sheet bare-sheet', content: (sheet) => ownerContent(sheet, ctx, id) }) },
    ];
  }

  actions() {
    const { ctx } = this.props;
    const { store, app } = ctx;
    const item = this.item;
    const qty = item.quantity_type !== 'unique';
    // Consume / restock first; Delete last, set a little apart.
    const del = this.action('delete', t('delete'), async () => { if (await app.trash({ type: 'item', id: item.id })) this.close(null); }, 'accent');
    del.element.classList.add('action-danger');
    return [
      qty && store.canConsume(item.id) ? this.action('remove_shopping_cart', t('consume'), () => app.consumeItem(item.id)) : null,
      qty && store.canRestock(item.id) ? this.action('add_shopping_cart', t('restock'), () => app.restockItem(item.id)) : null,
      del,
    ];
  }
}

/** Options of a room choice: "none" first, then the rooms. */
function roomOptions(store, noneIcon, noneLabel) {
  return [
    { value: 'none', icon: noneIcon, label: noneLabel },
    ...store.sortedRooms().map((r) => ({ value: r.id, icon: r.icon, label: r.name })),
  ];
}

/** An existing container: one row per thing, each in its own small sheet. */
export class ContainerMenu extends MenuSheet {
  static open(ctx, containerId) { return new ContainerMenu({ ctx, containerId, sideActions: true, className: 'person-menu-sheet' }).open(); }

  get container() { return this.props.ctx.store.containers.get(this.props.containerId); }
  watches() { const { store } = this.props.ctx; return [[store, ['containers', 'rooms']]]; }
  alive() { return Boolean(this.container); }

  head() {
    const c = this.container;
    const room = c.room_id != null ? this.props.ctx.store.rooms.get(c.room_id) : null;
    return this.standardHead(this.part(new Thumb({ ctx: this.props.ctx, container: c, size: 'l' })).element, c.name,
      [icon(room?.icon ?? 'location_off'), room?.name ?? t('noRoom')]);
  }

  /** Main menu: show its items, its name / photo / look in a sub-menu, rooms, who can see. */
  rows() {
    const { ctx } = this.props;
    const { store, app } = ctx;
    const c = this.container;
    const id = c.id;
    const update = (data) => saving(ctx, store.updateContainer(id, data));
    const roomName = (rid) => (rid != null ? store.rooms.get(rid)?.name : null);
    return [
      { icon: 'photo_library', label: t('showItems'), cls: 'menu-main', onClick: async () => { await this.close(null); app.openSearch({ containerId: id }); } },
      { icon: 'edit_note', label: t('roomDetails'), value: h('span', { class: 'menu-value-row' }, colorDot(c.color), icon(c.icon), shortText(c.name, 18)),
        onClick: () => SubMenu.open({ title: t('roomDetails'), rows: () => this.detailRows(), watches: this.watches(), alive: () => this.alive() }) },
      { icon: 'home', label: t('room'), value: roomName(c.room_id) ?? t('noRoom'), hidden: !store.rooms.size,
        onClick: (b) => editChoice(ctx, { anchor: b, title: t('room'), className: 'room-picker', value: c.room_id ?? 'none', options: roomOptions(store, 'location_off', t('noRoom')),
          save: (v) => update({ room_id: v === 'none' ? null : v }) }) },
      { icon: 'where_to_vote', label: t('recommendedRoom'), value: roomName(c.home_room_id) ?? t('noRecommendation'), hidden: !store.rooms.size || c.loose,
        onClick: (b) => editChoice(ctx, { anchor: b, title: t('recommendedRoom'), className: 'room-picker', value: c.home_room_id ?? 'none', options: roomOptions(store, 'block', t('noRecommendation')),
          save: (v) => update({ home_room_id: v === 'none' ? null : v }) }) },
      { icon: c.private ? 'lock' : 'public', label: t('whoCanSee'), value: c.private ? t('private') : t('public'),
        onClick: () => visibilitySheet(ctx, { entity: c, kind: 'container', save: (value) => update({ private: value }) }) },
    ];
  }

  /** Name, description, photo, color, icon. */
  detailRows() {
    const { ctx } = this.props;
    const { store, api } = ctx;
    const c = this.container;
    const id = c.id;
    const update = (data) => saving(ctx, store.updateContainer(id, data));
    return [
      { icon: 'label', label: t('name'), value: c.name,
        onClick: () => editText(ctx, { title: t('name'), icon: 'label', value: c.name, required: true, save: (name) => update({ name }) }) },
      { icon: 'notes', label: t('description'), value: shortText(c.description),
        onClick: () => editText(ctx, { title: t('description'), icon: 'notes', value: c.description, multiline: true, maxLength: 5000, save: (description) => update({ description }) }) },
      { icon: 'add_photo_alternate', label: t('photo'), value: c.image ? '1' : '—',
        onClick: () => editImage(ctx, { src: c.image ? api.fileUrl(c.image) : null,
          upload: (file) => saving(ctx, store.uploadContainerImage(id, file)), remove: () => saving(ctx, store.removeContainerImage(id)) }) },
      { icon: 'palette', label: t('color'), value: colorDot(c.color),
        onClick: () => editColor(ctx, { value: c.color, save: (color) => update({ color }) }) },
      { icon: 'interests', label: t('icon'), value: icon(c.icon),
        onClick: () => editIcon(ctx, { icons: CONFIG.containerIcons, value: c.icon, save: (ic) => update({ icon: ic }) }) },
    ];
  }

  actions() {
    const { app } = this.props.ctx;
    const c = this.container;
    const del = this.action('delete', t('delete'), async () => { if (await app.trash({ type: 'container', id: c.id })) this.close(null); }, 'accent');
    del.element.classList.add('action-danger');
    return [del];
  }
}

/**
 * New item, quickly: its name (and, when a container is selected, it is stored there, which
 * can be undone), then the item menu opens on it for the rest, in small sheets.
 */
export async function createItemQuick(ctx) {
  const { store, app } = ctx;
  let field;
  let storeIn = store.containers.has(store.selectedContainer()) ? store.selectedContainer() : null;
  let created = null;
  const ok = await FieldSheet.open({
    title: t('newItem'), saveIcon: 'add', saveLabel: t('create'),
    content: (sheet) => {
      field = sheet.adopt(new TextField({ icon: 'label', label: t('name'), maxLength: 200, onEnter: () => sheet.save() }));
      if (storeIn == null) return [field];
      const line = h('div', { class: 'quick-store' }, icon('move_to_inbox'), h('span', { class: 'ui-label' }, t('storedIn')), placeChip(store, storeIn, '', 'place-home'));
      const off = sheet.adopt(new IconButton({
        icon: 'link_off', variant: 'ghost', size: 'm', label: t('dontStore'), captionSide: true,
        onClick: () => { storeIn = null; animator.exit(line, 'popOut'); },
      }));
      line.appendChild(off.element);
      return [field, line];
    },
    focus: () => field,
    onSave: async () => {
      if (!field.value) { field.invalid(); return false; }
      const qtype = CONFIG.defaultQuantityType in CONFIG.quantityIcons ? CONFIG.defaultQuantityType : 'unique';
      try {
        created = await store.createItem({
          name: field.value, quantity_type: qtype, unit: (store.units[qtype] ?? ['pcs'])[0], private: Boolean(CONFIG.defaultPrivate),
        });
        if (storeIn != null && store.containers.has(storeIn)) {
          await store.place(created.id, storeIn, 1, '');
          app.celebrate?.(storeIn);
        }
      } catch (err) {
        app.showError(err);
        return false;
      }
      return true;
    },
  });
  return ok && created ? ItemMenu.open(ctx, created.id) : null;
}

/** New container, quickly: its name (in the room shown), then the container menu for the rest. */
export async function createContainerQuick(ctx) {
  const { store, app } = ctx;
  let field;
  let created = null;
  const roomId = typeof store.ui.room === 'number' && store.rooms.has(store.ui.room) ? store.ui.room : null;
  const ok = await FieldSheet.open({
    title: t('newContainer'), saveIcon: 'add', saveLabel: t('create'),
    content: (sheet) => {
      field = sheet.adopt(new TextField({ icon: 'label', label: t('name'), maxLength: 200, onEnter: () => sheet.save() }));
      const room = store.rooms.get(roomId);
      return [field, h('div', { class: 'quick-store' }, icon(room?.icon ?? 'location_off'), h('span', { class: 'ui-label' }, room ? room.name : t('noRoom')))];
    },
    focus: () => field,
    onSave: async () => {
      if (!field.value) { field.invalid(); return false; }
      try {
        created = await store.createContainer({
          name: field.value, description: '', icon: CONFIG.containerIcons[0], color: randomEntityColor(), room_id: roomId, private: Boolean(CONFIG.defaultPrivate),
        });
      } catch (err) {
        app.showError(err);
        return false;
      }
      return true;
    },
  });
  return ok && created ? ContainerMenu.open(ctx, created.id) : null;
}
