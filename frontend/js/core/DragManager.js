import { CONFIG } from '../config.js';
import { animator } from './Animator.js';
import { EventBus } from './EventBus.js';

/**
 * Pointer based drag and drop that works with mouse, pen and touch.
 *
 *   drag.draggable(el, () => ({ type: 'item', id: 3 }))
 *   drag.dropTarget(el, { accepts: (p) => p.type === 'item', onDrop: (p, pos) => ...,
 *                         onEnter, onLeave, onMove: (p, pos) => ... (each move over it),
 *                         highlight: (p) => false to not light the target up (reordering) })
 *
 * Mouse: drag starts after moving a few pixels. Touch: hold the element briefly
 * (so normal swiping still scrolls). Emits 'start' and 'end' with the payload.
 */
export class DragManager extends EventBus {
  constructor(options = CONFIG.drag) {
    super();
    this.options = options;
    this.targets = new Map(); // element -> config
    this.active = null;

    // Once a touch drag has started, stop the page from scrolling.
    window.addEventListener('touchmove', (e) => { if (this.active) e.preventDefault(); }, { passive: false });
  }

  get dragging() {
    return Boolean(this.active);
  }

  /**
   * Make `el` draggable. `getPayload` returns the payload or null to refuse. Returns a cleanup fn.
   * `ghost(el)` builds the element that follows the pointer (default: a copy of `el` at its size).
   * The ghost lives in <body>, outside `el`'s containers: a copy loses the styles that depend on
   * them, so elements styled by their container should give their own ghost.
   */
  draggable(el, getPayload, { handle = null, ghost = null } = {}) {
    el.classList.add('draggable');
    const onDown = (e) => this._onPointerDown(e, el, getPayload, handle, ghost);
    const onContext = (e) => { if (this.active || e.pointerType === 'touch') e.preventDefault(); };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('contextmenu', onContext);
    el.addEventListener('dragstart', preventDefault); // disable native image/link dragging
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('contextmenu', onContext);
      el.removeEventListener('dragstart', preventDefault);
    };
  }

  /** Register a drop target. Returns a cleanup fn. */
  dropTarget(el, config) {
    el.dataset.dropTarget = '';
    this.targets.set(el, config);
    return () => {
      this.targets.delete(el);
      delete el.dataset.dropTarget;
    };
  }

  _onPointerDown(e, el, getPayload, handle, makeGhost) {
    if (this.disabled || this.active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.target.closest('[data-no-drag], input, textarea, select')) return;
    if (handle && !e.target.closest(handle)) return;

    const start = { x: e.clientX, y: e.clientY };
    const isTouch = e.pointerType === 'touch';
    let last = { ...start };
    let holdTimer = null;
    let started = false;

    const begin = () => {
      const payload = getPayload();
      if (!payload) return cleanup();
      started = true;
      this._start(el, payload, last, makeGhost);
    };

    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      last = { x: ev.clientX, y: ev.clientY };
      const dist = Math.hypot(last.x - start.x, last.y - start.y);
      if (!started) {
        if (isTouch) {
          if (dist > 10) cleanup(); // the user is scrolling
        } else if (dist > this.options.mouseThreshold) {
          begin();
        }
        return;
      }
      this._move(last);
    };

    const onUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const wasStarted = started;
      cleanup();
      if (wasStarted) this._drop(ev.type === 'pointercancel');
    };

    const cleanup = () => {
      clearTimeout(holdTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    if (isTouch) holdTimer = setTimeout(begin, this.options.touchHoldMs);
  }

  _start(source, payload, pos, makeGhost = null) {
    const rect = source.getBoundingClientRect();
    const custom = makeGhost?.(source) ?? null;
    const ghost = custom ?? source.cloneNode(true);
    ghost.classList.add('drag-ghost');
    // A custom ghost has its own size; a plain copy keeps the source's.
    Object.assign(ghost.style, custom ? {} : { width: `${rect.width}px`, height: `${rect.height}px` });
    Object.assign(ghost.style, { left: `${rect.left}px`, top: `${rect.top}px` });
    document.body.appendChild(ghost);
    // Keep the pointer at the same relative spot of the ghost (it may be smaller than the source).
    const g = custom ? ghost.getBoundingClientRect() : rect;
    const fx = rect.width ? (pos.x - rect.left) / rect.width : 0.5;
    const fy = rect.height ? (pos.y - rect.top) / rect.height : 0.5;
    animator.play(ghost, [{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(1.06) rotate(-3deg)' }], {
      duration: 'fast', fill: 'forwards',
    });

    source.classList.add('drag-source');
    document.body.classList.add('is-dragging', `drag-${payload.type}`);
    navigator.vibrate?.(12);

    this.active = {
      source, payload, ghost, rect,
      offset: { x: fx * (g.width || rect.width), y: fy * (g.height || rect.height) },
      over: null,
    };
    this.emit('start', payload);
    this._move(pos);
  }

  _move(pos) {
    const a = this.active;
    a.ghost.style.left = `${pos.x - a.offset.x}px`;
    a.ghost.style.top = `${pos.y - a.offset.y}px`;
    a.pos = pos;

    const hit = document.elementFromPoint(pos.x, pos.y)?.closest('[data-drop-target]');
    const config = hit ? this.targets.get(hit) : null;
    const next = config && config.accepts(a.payload) ? hit : null;
    if (next !== a.over) {
      if (a.over) {
        a.over.classList.remove('drop-hover');
        this.targets.get(a.over)?.onLeave?.(a.payload);
      }
      if (next) {
        if (config.highlight?.(a.payload) !== false) {
          next.classList.add('drop-hover');
          animator.play(next, 'pulse', { duration: 'fast' });
        }
        config.onEnter?.(a.payload);
      }
      a.over = next;
    }
    if (next) config.onMove?.(a.payload, pos);
  }

  async _drop(cancelled) {
    const a = this.active;
    this.active = null;
    const target = cancelled ? null : a.over;
    a.over?.classList.remove('drop-hover');
    if (a.over) this.targets.get(a.over)?.onLeave?.(a.payload);
    document.body.classList.remove('is-dragging', `drag-${a.payload.type}`);
    this.emit('end', a.payload);

    // A click event follows pointerup: swallow it so dropping does not also "click".
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);

    if (target) {
      const config = this.targets.get(target);
      await animator.flyTo(a.ghost, target, { shrink: true });
      a.ghost.remove();
      a.source.classList.remove('drag-source');
      config?.onDrop(a.payload, { x: a.pos.x, y: a.pos.y });
    } else {
      await animator.flyTo(a.ghost, a.source.isConnected ? a.source : a.rect, { shrink: false });
      a.ghost.remove();
      a.source.classList.remove('drag-source');
    }
  }
}

function preventDefault(e) {
  e.preventDefault();
}
