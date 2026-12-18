import { animator } from '../core/Animator.js';
import { formatQty, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, Stepper, TextField } from './controls.js';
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

/** Full screen image viewer with previous / next. */
export class Lightbox extends Modal {
  static show(urls, index = 0) {
    return new Lightbox({ className: 'lightbox-sheet', urls, index }).open();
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
