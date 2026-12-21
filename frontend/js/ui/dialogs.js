import { animator } from '../core/Animator.js';
import { fill, formatQty, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, SegmentedControl, Stepper, TextField } from './controls.js';
import { Modal } from './Modal.js';
import { Thumb } from './Thumb.js';

/** Yes/no dialog made of icons: `await ConfirmDialog.ask({ icon: 'delete', preview })`. */
export class ConfirmDialog extends Modal {
  static ask(props) {
    return new ConfirmDialog({ className: 'confirm-sheet', ...props }).open().then(Boolean);
  }

  buildContent() {
    const { icon: name = 'help', preview = null, variant = 'accent', text = '', confirmLabel = t('confirm') } = this.props;
    this.badge = h('div', { class: `confirm-icon bg-${variant}` }, icon(name));
    return [
      h('div', { class: 'confirm-visual' }, preview, this.badge),
      text ? h('div', { class: 'confirm-text ui-label' }, text) : null,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(false) })),
        this.adopt(new IconButton({ icon: name === 'help' ? 'check' : name, variant, size: 'xl', label: confirmLabel, onClick: () => this.close(true) })),
      ),
    ];
  }

  onOpen() {
    animator.play(this.badge, 'wiggle');
  }
}

/** Shown when an item is dropped in a container: pick quantity + location. */
export class QuantityDialog extends Modal {
  static ask(props) {
    return new QuantityDialog({ className: 'quantity-sheet', ...props }).open();
  }

  buildContent() {
    const { item, container, ctx, quantity = item.quantity_type === 'count' ? 1 : 0 } = this.props;
    this.stepper = this.adopt(new Stepper({ value: quantity, type: item.quantity_type, unit: item.unit }));
    this.location = this.adopt(new TextField({ icon: 'location_on', label: t('location'), value: this.props.location ?? '', maxLength: 200 }));
    this.location.props.onEnter = () => this.submit();
    return [
      h('div', { class: 'transfer-visual' },
        this.adopt(new Thumb({ ctx, item, size: 'l' })),
        h('div', { class: 'transfer-arrow' }, icon('arrow_forward')),
        this.adopt(new Thumb({ ctx, container, size: 'l' })),
      ),
      // A unique item is always 1: only its location is asked.
      item.quantity_type === 'unique' ? null : h('div', { class: 'field-title ui-label' }, icon('tag'), t('quantity')),
      item.quantity_type === 'unique' ? null : this.stepper,
      this.location,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('validate'), onClick: () => this.submit() })),
      ),
    ];
  }

  submit() {
    const unique = this.props.item.quantity_type === 'unique';
    this.close({ quantity: unique ? 1 : this.stepper.value, location: this.location.value });
  }
}

/**
 * Moving an item that has a quantity: how much? Resolves the quantity to move (all of it from
 * "Everything"), or null when cancelled.
 */
export class MoveDialog extends Modal {
  static ask(props) {
    return new MoveDialog({ className: 'quantity-sheet move-sheet', ...props }).open();
  }

  buildContent() {
    const { ctx, item, placement, container, total } = this.props;
    const max = placement.quantity;
    const from = ctx.store.containers.get(placement.container_id);
    this.stepper = this.adopt(new Stepper({
      value: max, type: item.quantity_type, unit: item.unit,
      onChange: (v) => { if (v > max) this.stepper.setValue(max); this.paint(); },
    }));
    this.moveBtn = this.adopt(new IconButton({ icon: 'move_down', variant: 'primary', size: 'xl', label: t('moveThis'), onClick: () => this.submit() }));
    this.allBtn = this.adopt(new IconButton({ icon: 'done_all', variant: 'secondary', size: 'xl', label: t('moveAll', { qty: qtyLabel(max, item) }), onClick: () => this.close(max) }));
    return [
      h('div', { class: 'transfer-visual' },
        this.adopt(new Thumb({ ctx, container: from, size: 'l' })),
        h('div', { class: 'transfer-arrow' }, icon('arrow_forward')),
        this.adopt(new Thumb({ ctx, item, size: 'l' })),
        h('div', { class: 'transfer-arrow' }, icon('arrow_forward')),
        this.adopt(new Thumb({ ctx, container, size: 'l' }))),
      h('div', { class: 'move-name' }, item.name),
      h('div', { class: 'move-amounts' },
        h('span', { class: 'move-amount' }, icon('inventory_2'), t('hereQty', { qty: qtyLabel(max, item), name: from?.name ?? '' })),
        h('span', { class: 'move-amount' }, icon('functions'), t('totalQty', { qty: qtyLabel(total, item) }))),
      h('div', { class: 'field-title ui-label' }, icon('tag'), t('howMuchToMove')),
      this.stepper,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.allBtn,
        this.moveBtn),
    ];
  }

  paint() {
    const v = Math.min(this.stepper.value, this.props.placement.quantity);
    this.moveBtn.setDisabled(v <= 0);
  }

  submit() {
    const v = Math.min(this.stepper.value, this.props.placement.quantity);
    if (v > 0) this.close(v);
  }
}

/**
 * Consume / restock, two mirror dialogs. Consume: some of the item is used up and leaves the
 * stock (never more than what is there). Restock (mode: 'restock'): some is added to the stock.
 * Asks where (if the item is stored in several places) and how much.
 * Resolves { placementId, quantity } or null.
 */
export class ConsumeDialog extends Modal {
  static ask(props) {
    const restock = props.mode === 'restock';
    return new ConsumeDialog({ className: `quantity-sheet consume-sheet${restock ? ' restock-sheet' : ''}`, ...props }).open();
  }

  get restock() { return this.props.mode === 'restock'; }

  buildContent() {
    const { ctx, item } = this.props;
    const { store } = ctx;
    const restock = this.restock;
    const all = store.placementsOfItem(item.id).filter((p) => store.containers.has(p.container_id));
    // Consume from what has some; restock anywhere it is stored (empty places first in mind).
    this.sources = restock ? all : all.filter((p) => p.quantity > 0);
    const selected = store.selectedContainer();
    const homeId = store.homeOfItem?.(item.id)?.container_id;
    const first = (restock ? this.sources.find((p) => p.container_id === homeId) : null)
      ?? this.sources.find((p) => p.container_id === selected)
      ?? [...this.sources].sort((a, b) => (restock ? a.quantity - b.quantity : b.quantity - a.quantity))[0];
    this.placementId = first?.id ?? null;
    this.sourceControl = this.sources.length > 1 ? this.adopt(new SegmentedControl({
      className: 'room-picker consume-sources',
      value: this.placementId,
      options: this.sources.map((p) => {
        const c = store.containers.get(p.container_id);
        return { value: p.id, icon: c.icon, label: c.name, caption: `${c.name} · ${qtyLabel(p.quantity, item)}` };
      }),
      onChange: (id) => { this.placementId = id; this.clamp(); this.paint(); },
    })) : null;
    this.stepper = this.adopt(new Stepper({ value: 0, type: item.quantity_type, unit: item.unit, onChange: () => { this.clamp(); this.paint(); } }));
    this.stepper.element;
    // 1 piece, or one step of weight/length/volume/surface.
    this.stepper.setValue(restock ? this.stepper.step : Math.min(this.stepper.step, this.max()));
    this.leftEl = h('div', { class: 'consume-left' });
    const ic = restock ? 'add_shopping_cart' : 'remove_shopping_cart';
    this.okBtn = this.adopt(new IconButton({ icon: ic, variant: 'primary', size: 'xl', label: t(restock ? 'restock' : 'consume'), onClick: () => this.submit() }));
    this.allBtn = restock ? null : this.adopt(new IconButton({ icon: 'done_all', variant: 'secondary', size: 'xl', label: t('consumeAll'), onClick: () => { this.stepper.setValue(this.max()); this.paint(); this.submit(); } }));
    this.paint();
    return [
      h('div', { class: 'transfer-visual' },
        this.adopt(new Thumb({ ctx, item, size: 'l' })),
        h('div', { class: `transfer-arrow ${restock ? 'restock-arrow' : 'consume-arrow'}` }, icon(ic))),
      h('div', { class: 'move-name' }, item.name),
      this.sourceControl ? h('div', { class: 'field-title ui-label' }, icon('inventory_2'), t(restock ? 'restockWhere' : 'consumeFrom')) : null,
      this.sourceControl,
      h('div', { class: 'field-title ui-label' }, icon('tag'), t(restock ? 'howMuchAdded' : 'howMuchUsed')),
      this.stepper,
      this.leftEl,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.allBtn,
        this.okBtn),
    ];
  }

  source() { return this.sources.find((p) => p.id === this.placementId); }

  max() { return this.restock ? Infinity : (this.source()?.quantity ?? 0); }

  clamp() { if (this.stepper.value > this.max()) this.stepper.setValue(this.max()); }

  paint() {
    const { item, ctx } = this.props;
    const p = this.source();
    const after = this.restock ? (p?.quantity ?? 0) + this.stepper.value : Math.max(0, (p?.quantity ?? 0) - this.stepper.value);
    const c = ctx.store.containers.get(p?.container_id);
    fill(this.leftEl, icon(after > 0 ? 'inventory_2' : 'production_quantity_limits'),
      h('span', {}, t(this.restock ? 'willBe' : 'leftAfter', { qty: qtyLabel(after, item), name: c?.name ?? '' })));
    this.leftEl.classList.toggle('consume-empty', after <= 0);
    this.okBtn.setDisabled(this.stepper.value <= 0);
  }

  submit() {
    const quantity = Math.min(this.stepper.value, this.max());
    if (quantity > 0) this.close({ placementId: this.placementId, quantity });
  }
}

/** Full screen image viewer with previous / next. */
export class Lightbox extends Modal {
  static show(urls, index = 0) {
    return new Lightbox({ className: 'lightbox-sheet', urls, index, actionsAside: false }).open();
  }

  buildContent() {
    this.index = this.props.index;
    this.img = h('img', { class: 'lightbox-img', alt: '', draggable: 'false' });
    const many = this.props.urls.length > 1;
    const nodes = [
      h('div', { class: 'lightbox-stage' }, this.img),
      h('div', { class: 'sheet-actions' },
        many ? this.adopt(new IconButton({ icon: 'chevron_left', variant: 'secondary', size: 'l', label: t('previous'), onClick: () => this.go(-1) })) : null,
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close() })),
        many ? this.adopt(new IconButton({ icon: 'chevron_right', variant: 'secondary', size: 'l', label: t('next'), onClick: () => this.go(1) })) : null,
      ),
    ];
    this.go(0);
    return nodes;
  }

  onOpen() {
    this.listen(window, 'keydown', (e) => {
      if (e.key === 'ArrowLeft') this.go(-1);
      if (e.key === 'ArrowRight') this.go(1);
    });
  }

  go(delta) {
    const n = this.props.urls.length;
    this.index = (this.index + delta + n) % n;
    this.img.src = this.props.urls[this.index];
    if (delta) animator.play(this.img, 'fadeIn');
  }
}

/** Formats "12 kg" style labels. */
export function qtyLabel(value, item) {
  if (item.quantity_type === 'unique') return t('unique');
  const v = formatQty(value, item.quantity_type);
  return item.unit === 'pcs' ? v : `${v} ${item.unit}`;
}
