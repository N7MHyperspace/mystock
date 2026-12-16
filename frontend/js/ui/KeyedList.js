import { animator } from '../core/Animator.js';

/**
 * Keeps a DOM container in sync with an array of records, one component per key.
 * New components animate in, removed ones animate out, moved ones glide (FLIP).
 */
export class KeyedList {
  constructor(parent, { create, update, key = (d) => d.id, enter = 'popIn', exit = 'popOut' }) {
    this.parent = parent;
    this.create = create;
    this.update = update;
    this.key = key;
    this.enter = enter;
    this.exit = exit;
    this.map = new Map();
  }

  get size() {
    return this.map.size;
  }

  get(key) {
    return this.map.get(key);
  }

  sync(records) {
    const wanted = new Map(records.map((r) => [this.key(r), r]));

    for (const [k, comp] of this.map) {
      if (!wanted.has(k)) {
        this.map.delete(k);
        comp.element.classList.add('exiting');
        comp.unmount({ animate: this.exit });
      }
    }

    const added = [];
    const stable = [...this.map.values()].map((c) => c.element);
    animator.flip(stable, () => {
      let prev = null;
      for (const [k, record] of wanted) {
        let comp = this.map.get(k);
        if (comp) {
          this.update?.(comp, record);
        } else {
          comp = this.create(record);
          this.map.set(k, comp);
          added.push(comp);
        }
        const el = comp.element;
        if (nextLive(prev, this.parent) !== el) this.parent.insertBefore(el, prev ? prev.nextSibling : this.parent.firstChild);
        prev = el;
      }
    });
    added.forEach((comp, i) => {
      comp.onMount();
      if (this.enter) animator.play(comp.element, this.enter, { delay: Math.min(i, 12) * animator.config.stagger });
    });
  }

  destroy() {
    for (const comp of this.map.values()) comp.destroy();
    this.map.clear();
  }
}

/** The element that follows `prev` (or the first child), skipping ones that are animating out. */
function nextLive(prev, parent) {
  let node = prev ? prev.nextElementSibling : parent.firstElementChild;
  while (node && node.classList.contains('exiting')) node = node.nextElementSibling;
  return node;
}
