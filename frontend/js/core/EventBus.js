/** Minimal publish/subscribe base class. `on` returns an unsubscribe function. */
export class EventBus {
  constructor() {
    this._handlers = new Map();
  }

  on(event, handler) {
    if (!this._handlers.has(event)) this._handlers.set(event, new Set());
    this._handlers.get(event).add(handler);
    return () => this._handlers.get(event)?.delete(handler);
  }

  emit(event, payload) {
    for (const handler of [...(this._handlers.get(event) ?? [])]) {
      try { handler(payload); } catch (err) { console.error(err); }
    }
  }
}
