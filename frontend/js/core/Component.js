import { animator } from './Animator.js';

/**
 * Base class of every UI element.
 * - `render()` builds and returns the root element (called once, lazily).
 * - `listen()` / `watch()` register handlers that are removed automatically on destroy.
 * - `adopt()` attaches a child component so it is destroyed with its parent.
 */
export class Component {
  constructor(props = {}) {
    this.props = props;
    this.el = null;
    this._cleanups = [];
    this._children = new Set();
    this._destroyed = false;
  }

  render() {
    return document.createElement('div');
  }

  get element() {
    if (!this.el) {
      if (this._rendering) throw new Error(`${this.constructor.name}: use the local element (or set this.el) inside render()`);
      this._rendering = true;
      try { this.el = this.render(); } finally { this._rendering = false; }
      this.el.__component = this;
    }
    return this.el;
  }

  mount(parent, { animate = null, before = null } = {}) {
    const el = this.element;
    parent.insertBefore(el, before);
    this.onMount();
    if (animate) animator.play(el, animate);
    return this;
  }

  /** Hook called after the element is inserted in the document. */
  onMount() {}

  async unmount({ animate = null } = {}) {
    this.destroy();
    if (animate && this.el?.isConnected) await animator.exit(this.el, animate);
    else this.el?.remove();
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const child of this._children) child.destroy();
    this._children.clear();
    for (const fn of this._cleanups.splice(0)) {
      try { fn(); } catch (err) { console.error(err); }
    }
    this.onDestroy();
  }

  /** Hook called once when the component is destroyed. */
  onDestroy() {}

  adopt(child) {
    this._children.add(child);
    return child;
  }

  release(child) {
    this._children.delete(child);
    child.destroy();
  }

  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this._cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  watch(emitter, event, handler) {
    this._cleanups.push(emitter.on(event, handler));
  }

  addCleanup(fn) {
    this._cleanups.push(fn);
  }
}
