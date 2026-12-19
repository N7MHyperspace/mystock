import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { fill, h, icon } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { ColorPicker, randomEntityColor } from './ColorPicker.js';
import { VisibilityControl } from './Visibility.js';
import { HomeDialog, pickPlace, placeChip } from './TidyView.js';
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

let uid = 0;

/**
 * Create / edit an item. Field and image changes are applied when the check
 * button is pressed; container quantities (existing items) save immediately.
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

    if (item) nodes.push(this.buildOwner(), this.buildPlacements(), this.buildHome());
    else if (store.selectedContainer() != null) nodes.push(this.buildInitialPlace(store.selectedContainer()));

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

  buildPlacements() {
    const { ctx } = this.props;
    const { store } = ctx;
    const rowsEl = h('div', { class: 'editor-placements' });
    const chipsEl = h('div', { class: 'container-chips' });
    const list = new KeyedList(rowsEl, {
      create: (p) => new PlacementRow({ ctx, placement: p, mode: 'item' }),
      update: (row, p) => row.update(p),
      enter: 'slideUp',
    });
    this.addCleanup(() => list.destroy());
    const chips = new KeyedList(chipsEl, {
      create: (c) => {
        const chip = new IconButton({ icon: 'add', variant: 'chip', size: 'l', label: c.name, caption: false, onClick: () => ctx.app.assignItem(this.item.id, c.id) });
        const thumb = new Thumb({ ctx, container: c, size: 's' });
        fill(chip.element, thumb.element, h('span', { class: 'chip-name' }, c.name), icon('add', 'chip-plus'));
        return chip;
      },
      update: () => {},
    });
    this.addCleanup(() => chips.destroy());
    const refresh = () => {
      const mine = store.placementsOfItem(this.item.id);
      list.sync(mine);
      const used = new Set(mine.map((p) => p.container_id));
      chips.sync(store.sortedContainers().filter((c) => !used.has(c.id)));
    };
    this.watch(store, 'placements', refresh);
    this.watch(store, 'containers', refresh);
    refresh();
    return h('div', { class: 'editor-section editor-section-col' },
      h('div', { class: 'section-icon' }, icon('inventory_2'), h('span', { class: 'ui-label' }, t('containers'))), rowsEl,
      h('div', { class: 'section-icon section-sub' }, icon('add_circle'), h('span', { class: 'ui-label' }, t('addTo'))), chipsEl);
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

  /** Owner of the item, and "Give" (to someone, or to the common pool). */
  buildOwner() {
    const { ctx } = this.props;
    const host = h('div', { class: 'initial-place-line' });
    let btn = null;
    const paintOwner = () => {
      const item = ctx.store.items.get(this.item.id);
      if (!item) return;
      btn?.destroy();
      if (canGive(ctx.store, item)) {
        btn = new IconButton({
          icon: 'volunteer_activism', variant: 'secondary', size: 'm', label: t('give'), captionSide: true,
          onClick: async () => {
            const done = await giveItem(ctx, ctx.store.items.get(this.item.id));
            if (done && !ctx.store.items.has(this.item.id)) this.close(null); // given away privately: gone for me
          },
        });
      } else if (canTake(ctx.store, item)) {
        // Common pool: anyone can take it for themselves.
        btn = new IconButton({
          icon: 'front_hand', variant: 'primary', size: 'm', label: t('takeIt'), captionSide: true,
          onClick: () => takeItem(ctx, ctx.store.items.get(this.item.id)),
        });
      } else btn = null;
      const note = !btn && ctx.store.inPrivateContainer(item.id) && item.owner_id === ctx.store.me?.id
        ? h('span', { class: 'visibility-hint ui-label' }, icon('lock'), h('span', {}, t('moveOutToGive'))) : null;
      fill(host, ownerChip(ctx.store, item), btn, note);
    };
    this.addCleanup(() => btn?.destroy());
    this.watch(ctx.store, 'items', paintOwner);
    paintOwner();
    return h('div', { class: 'editor-section editor-section-col' },
      h('div', { class: 'section-icon' }, icon('person'), h('span', { class: 'ui-label' }, t('owner'))), host);
  }

  /** Recommended place of the item: shown, set, changed or removed. */
  buildHome() {
    const { ctx } = this.props;
    const host = h('div', { class: 'home-line' });
    const paintHome = () => {
      const home = ctx.store.homeOfItem(this.item.id);
      const btn = h('button', { type: 'button', class: 'home-edit' },
        home ? placeChip(ctx.store, home.container_id, home.location, 'place-home') : h('span', { class: 'place-chip place-none' }, icon('add_location_alt'), t('setHome')),
        icon('chevron_right'));
      btn.addEventListener('click', () => HomeDialog.open(ctx, { itemId: this.item.id, home: ctx.store.homeOfItem(this.item.id) }));
      fill(host, btn);
    };
    this.watch(ctx.store, 'homes', paintHome);
    paintHome();
    return h('div', { class: 'editor-section editor-section-col' },
      h('div', { class: 'section-icon' }, icon('where_to_vote'), h('span', { class: 'ui-label' }, t('recommendedPlace'))), host);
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
