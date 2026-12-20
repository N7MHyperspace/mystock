import { fill, h, icon } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { t } from '../core/i18n.js';
import { IconButton } from './controls.js';
import { Lightbox, qtyLabel } from './dialogs.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';
import { placeChip } from './places.js';

/** Item sheet without editing (Everyday mode): photos, identifier, description and where it is stored. */
export class ItemViewer extends Modal {
  buildContent() {
    const { ctx, item } = this.props;
    const { store, api } = ctx;
    const files = [item.profile_image, ...item.images.map((i) => i.filename)].filter(Boolean);
    const urls = [...new Set(files)].map((f) => api.fileUrl(f));
    const showPhoto = (i) => { if (urls.length) Lightbox.show(urls, i); };

    const hero = this.adopt(new Thumb({ ctx, item, size: 'xl' }));
    if (urls.length) this.listen(hero.element, 'click', () => showPhoto(0));

    const home = store.homeOfItem(item.id);
    // Quantities and places stay live (consuming, moves made elsewhere…).
    this.totalEl = h('span', { class: 'qty-badge' });
    this.placesHost = h('div', {});
    this.consumeBtn = this.adopt(new IconButton({ icon: 'remove_shopping_cart', variant: 'primary', size: 'l', label: t('consume'), captionSide: true,
      onClick: () => ctx.app.consumeItem(item.id) }));
    this.restockBtn = this.adopt(new IconButton({ icon: 'add_shopping_cart', variant: 'secondary', size: 'l', label: t('restock'), captionSide: true,
      onClick: () => ctx.app.restockItem(item.id) }));
    // Consume / restock: in their own space beside the sheet (Modal aside).
    this.actionsEl = h('div', { class: 'viewer-actions' }, this.consumeBtn, this.restockBtn);
    this.aside = this.actionsEl;
    this.paintPlaces();
    this.watch(store, 'placements', () => this.paintPlaces());
    this.watch(store, 'containers', () => this.paintPlaces());

    return [
      h('div', { class: 'viewer-head' },
        hero,
        h('div', { class: 'viewer-title' },
          h('div', { class: 'viewer-name' }, item.name),
          h('div', { class: 'viewer-id' }, icon('tag'), item.identifier),
          h('div', { class: 'viewer-id' }, icon(store.isPrivate(item) ? 'lock' : 'public'), store.isPrivate(item) ? t('private') : t('public'),
            item.owner_id != null ? ` · ${t('ownedBy', { name: store.personName(item.owner_id) ?? '?' })}` : ` · ${t('commonPool')}`),
          this.totalEl),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      item.description ? h('p', { class: 'viewer-desc' }, item.description) : null,
      urls.length > 1 ? h('div', { class: 'viewer-photos' }, urls.map((u, i) => {
        const img = h('img', { src: u, alt: '', draggable: 'false', loading: 'lazy' });
        this.listen(img, 'click', () => showPhoto(i));
        return img;
      })) : null,
      home ? h('div', { class: 'section-icon' }, icon('where_to_vote'), h('span', { class: 'ui-label' }, t('recommendedPlace'))) : null,
      home ? h('div', { class: 'home-line' }, placeChip(store, home.container_id, home.location, 'place-home')) : null,
      h('div', { class: 'section-icon' }, icon('inventory_2'), h('span', { class: 'ui-label' }, t('storedIn'))),
      this.placesHost,
    ];
  }

  paintPlaces() {
    const { ctx } = this.props;
    const { store } = ctx;
    const item = store.items.get(this.props.item.id) ?? this.props.item;
    const placements = store.placementsOfItem(item.id);
    const total = placements.reduce((s, p) => s + p.quantity, 0);
    fill(this.totalEl, icon('functions'), qtyLabel(total, item));
    this.totalEl.classList.toggle('qty-zero', total <= 0);
    const rows = placements.map((p) => {
      const c = store.containers.get(p.container_id);
      if (!c) return null;
      const room = c.room_id != null ? store.rooms.get(c.room_id) : null;
      return h('div', { class: 'viewer-place' },
        paint(h('span', { class: 'loc-icon' }, icon(c.icon)), c.color),
        h('div', { class: 'viewer-place-text' },
          h('div', { class: 'viewer-place-name' }, c.name),
          h('div', { class: 'viewer-place-sub' },
            room ? h('span', {}, icon(room.icon), room.name) : null,
            p.location ? h('span', {}, icon('location_on'), p.location) : null)),
        h('span', { class: ['qty-badge', p.quantity > 0 ? null : 'qty-zero'] }, qtyLabel(p.quantity, item)));
    });
    fill(this.placesHost, rows.some(Boolean)
      ? h('div', { class: 'viewer-places' }, rows)
      : h('div', { class: 'viewer-empty' }, icon('location_off'), t('unplaced')));
    this.consumeBtn.element.hidden = !store.canConsume(item.id);
    this.restockBtn.element.hidden = !store.canRestock(item.id);
    this.actionsEl.hidden = this.consumeBtn.element.hidden && this.restockBtn.element.hidden;
  }
}
