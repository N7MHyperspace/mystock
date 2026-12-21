import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h } from '../core/dom.js';

/**
 * Base modal sheet. Subclasses implement `buildContent()` returning the body nodes.
 * `open()` resolves with the value passed to `close(value)`.
 * A subclass may set `this.aside` (an element) in buildContent(): buttons shown beside the
 * sheet, in their own space (on the left when the screen is wide, under it otherwise).
 * Otherwise a sheet's final row of buttons (.sheet-actions: Cancel / OK…) is moved beside it
 * the same way, but on the right, stacked, the main button on top (actionsAside: false keeps
 * it inside; a sheet made of nothing but its buttons keeps them too).
 */
export class Modal extends Component {
  static stack = [];

  render() {
    this.sheet = h('div', { class: ['modal-sheet', this.props.className], role: 'dialog', 'aria-modal': 'true' });
    const backdrop = h('div', { class: 'modal-backdrop' }, this.sheet);
    this.listen(backdrop, 'pointerdown', (e) => { this._downOnBackdrop = e.target === backdrop; });
    this.listen(backdrop, 'click', (e) => {
      if (e.target === backdrop && this._downOnBackdrop && this.props.dismissible !== false) this.close(null);
    });
    for (const node of [].concat(this.buildContent())) if (node) this.sheet.appendChild(node.element ?? node);
    const last = this.sheet.lastElementChild;
    if (!this.aside && this.props.actionsAside !== false && last?.classList.contains('sheet-actions') && this.sheet.children.length > 1) {
      this.aside = last;
      backdrop.classList.add('aside-end');
    }
    if (this.aside) {
      this.aside.classList.add('modal-aside');
      backdrop.appendChild(this.aside);
      backdrop.classList.add('has-aside');
    }
    return backdrop;
  }

  buildContent() { return []; }

  open() {
    this.mount(document.body);
    Modal.stack.push(this);
    const onKey = (e) => {
      if (e.key === 'Escape' && Modal.stack[Modal.stack.length - 1] === this && this.props.dismissible !== false) this.close(null);
    };
    this.listen(window, 'keydown', onKey);
    animator.play(this.element, 'fadeIn');
    animator.play(this.sheet, this.sheetIn ?? 'slideUp');
    this.onOpen();
    return new Promise((resolve) => { this._resolve = resolve; });
  }

  onOpen() {}

  async close(value = null) {
    if (this._closing) return;
    this._closing = true;
    Modal.stack = Modal.stack.filter((m) => m !== this);
    this._resolve?.(value);
    animator.play(this.sheet, this.sheetOut ?? 'slideDown');
    await animator.play(this.element, 'fadeOut', { fill: 'forwards' });
    this.destroy();
    this.element.remove();
  }
}
