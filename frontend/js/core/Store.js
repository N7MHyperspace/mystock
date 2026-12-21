import { CONFIG } from '../config.js';
import { EventBus } from './EventBus.js';

/**
 * Client side state + all server operations.
 * Events: 'items', 'containers', 'placements', 'ui' (and 'loaded').
 */
export class Store extends EventBus {
  constructor(api) {
    super();
    this.api = api;
    this.items = new Map();
    this.rooms = new Map();
    this.containers = new Map();
    this.placements = new Map();
    this.units = { count: ['pcs'], weight: ['g', 'kg'], length: ['cm', 'm'], volume: ['ml', 'l'], surface: ['cm²', 'm²'], unique: ['pcs'] };
    this.ui = { search: '', openContainerId: null, selectedContainer: null, room: loadRoomFilter(), view: loadView(), readOnly: loadReadOnly() };
  }

  // ---------- loading ----------

  async load() {
    const state = await this.api.get('/state');
    this.items = new Map(state.items.map((i) => [i.id, i]));
    this.rooms = new Map((state.rooms ?? []).map((r) => [r.id, r]));
    this.containers = new Map(state.containers.map((c) => [c.id, c]));
    this.placements = new Map(state.placements.map((p) => [p.id, p]));
    this.units = state.units;
    this.homes = new Map((state.homes ?? []).map((x) => [x.id, x]));
    this.persons = new Map((state.persons ?? []).map((p) => [p.id, p]));
    this.me = this.persons.get(state.me) ?? null;
    if (typeof this.ui.room === 'number' && !this.rooms.has(this.ui.room)) this.ui.room = 'all';
    for (const evt of ['items', 'rooms', 'containers', 'placements', 'homes', 'loaded']) this.emit(evt);
  }

  /** Name of a person (owner of an item / container). */
  personName(id) {
    return this.persons?.get(id)?.name ?? null;
  }

  /** Stored in a private container: then the item is private too (until it is moved out). */
  inPrivateContainer(itemId) {
    return this.placementsOfItem(itemId).some((p) => this.containers.get(p.container_id)?.private);
  }

  /** Private by its own flag, or because it is in a private container. */
  isPrivate(item) {
    return Boolean(item?.private) || this.inPrivateContainer(item?.id);
  }

  /** True when I own it, or nobody does. */
  isMine(entity) {
    return entity?.owner_id == null || entity.owner_id === this.me?.id;
  }

  // ---------- recommended places ("homes") ----------

  homeOfItem(itemId) {
    for (const x of this.homes?.values() ?? []) if (x.item_id === itemId) return x;
    return null;
  }

  async setHome(itemId, containerId, location = '') {
    const x = await this.api.post('/homes', { item_id: itemId, container_id: containerId, location });
    this.homes.set(x.id, x);
    this.emit('homes', x);
    return x;
  }

  async updateHome(id, data) {
    const x = await this.api.patch(`/homes/${id}`, data);
    this.homes.set(x.id, x);
    this.emit('homes', x);
    return x;
  }

  async deleteHome(id) {
    await this.api.del(`/homes/${id}`);
    this.homes.delete(id);
    this.emit('homes');
  }

  /** Drop homes whose item or container is gone (deleted, or hidden by privacy). */
  _pruneHomes() {
    let changed = false;
    for (const x of [...(this.homes?.values() ?? [])]) {
      if (!this.items.has(x.item_id) || !this.containers.has(x.container_id)) { this.homes.delete(x.id); changed = true; }
    }
    if (changed) this.emit('homes');
  }

  /**
   * Every item that has a recommended place, with what to do:
   *  ok      – all of it is at its place;
   *  move    – some of it is elsewhere (misplaced placements to move);
   *  missing – it is stored nowhere.
   */
  tidyList() {
    const out = [];
    for (const home of this.homes?.values() ?? []) {
      const item = this.items.get(home.item_id);
      if (!item || !this.containers.has(home.container_id)) continue;
      const placements = this.placementsOfItem(item.id);
      const misplaced = placements.filter((p) => p.container_id !== home.container_id);
      const status = placements.length === 0 ? 'missing' : misplaced.length ? 'move' : 'ok';
      out.push({ item, home, placements, misplaced, status });
    }
    const rank = { move: 0, missing: 1, ok: 2 };
    return out.sort((a, b) => rank[a.status] - rank[b.status] || byName(a.item, b.item));
  }

  /**
   * Containers with a recommended room: [{ container, room, status }] where status is
   * 'ok' (in that room) or 'move' (elsewhere, or in no room). Misplaced first.
   */
  containerTidyList() {
    const out = [];
    for (const container of this.containers.values()) {
      if (container.loose || container.home_room_id == null) continue;
      const room = this.rooms.get(container.home_room_id);
      if (!room) continue;
      out.push({ container, room, status: container.room_id === room.id ? 'ok' : 'move' });
    }
    return out.sort((a, b) => (a.status === 'move' ? 0 : 1) - (b.status === 'move' ? 0 : 1) || byName(a.container, b.container));
  }

  /**
   * How many things should be put away in a room: items whose recommended place is there but
   * which are elsewhere or stored nowhere, and containers whose recommended room it is but
   * which are elsewhere. roomId: a room id, null = containers without room, 'all'.
   */
  toPutAwayIn(roomId) {
    let n = 0;
    for (const e of this.containerTidyList()) {
      if (e.status === 'move' && (roomId === 'all' || e.room.id === roomId)) n++;
    }
    for (const e of this.tidyList()) {
      if (e.status === 'ok') continue;
      if (roomId === 'all') { n++; continue; }
      const c = this.containers.get(e.home.container_id);
      const r = c?.room_id != null && this.rooms.has(c.room_id) ? c.room_id : null;
      if (r === roomId) n++;
    }
    return n;
  }

  /**
   * How a room "feels" when it is shown whole: its items, how many belong here but are elsewhere,
   * and how many are here but belong elsewhere.
   */
  roomMood(roomId) {
    const items = this.searchItems({ roomId }).length;
    let intruders = 0;
    for (const e of this.tidyList()) {
      if (e.status !== 'move') continue;
      const homeRoom = this.containers.get(e.home.container_id)?.room_id ?? null;
      if (homeRoom !== roomId && e.misplaced.some((p) => (this.containers.get(p.container_id)?.room_id ?? null) === roomId)) intruders++;
    }
    // Containers standing here but belonging to another room are intruders too.
    for (const e of this.containerTidyList()) {
      if (e.status === 'move' && (e.container.room_id ?? null) === roomId) intruders++;
    }
    const toPutAway = this.toPutAwayIn(roomId);
    const hasHomes = [...(this.homes?.values() ?? [])].some((x) => (this.containers.get(x.container_id)?.room_id ?? null) === roomId)
      || [...this.containers.values()].some((c) => c.home_room_id === roomId);
    const mess = toPutAway + intruders;
    let mood;
    if (items === 0 && toPutAway === 0) mood = 'empty';
    else if (mess >= 3) mood = 'messy';
    else if (mess > 0) mood = 'meh';
    else mood = hasHomes ? 'tidy' : 'content';
    return { mood, items, toPutAway, intruders, mess };
  }

  clear() {
    this.homes?.clear();
    this.me = null;
    this.persons?.clear();
    this.items.clear();
    this.rooms.clear();
    this.containers.clear();
    this.placements.clear();
    this.ui = { search: '', openContainerId: null, selectedContainer: null, room: loadRoomFilter(), view: loadView(), readOnly: loadReadOnly() };
  }

  // ---------- selectors ----------

  placementsOfItem(itemId) {
    return [...this.placements.values()].filter((p) => p.item_id === itemId);
  }

  placementsOfContainer(containerId) {
    return [...this.placements.values()].filter((p) => p.container_id === containerId);
  }

  totalOf(itemId) {
    return this.placementsOfItem(itemId).reduce((sum, p) => sum + p.quantity, 0);
  }

  /** In the order set by dragging (never ordered ones by name). */
  sortedContainers() {
    return [...this.containers.values()].sort(byOrder);
  }

  sortedRooms() {
    return [...this.rooms.values()].sort(byOrder);
  }

  /**
   * Drag to reorder: put `id` before or after `targetId` (rooms or containers). Applied here at
   * once, then saved; on error the server's order comes back.
   */
  async reorder(kind, id, targetId, after) {
    const map = kind === 'rooms' ? this.rooms : this.containers;
    const list = (kind === 'rooms' ? this.sortedRooms() : this.sortedContainers()).filter((x) => x.id !== id);
    const at = list.findIndex((x) => x.id === targetId);
    if (at < 0 || !map.has(id)) return;
    list.splice(after ? at + 1 : at, 0, map.get(id));
    list.forEach((x, i) => { x.position = i + 1; });
    this.emit(kind);
    try {
      const fresh = await this.api.put(`/${kind}/order`, { ids: list.map((x) => x.id) });
      for (const x of fresh) if (map.has(x.id)) map.get(x.id).position = x.position;
    } finally {
      this.emit(kind);
    }
  }

  /** Containers of a room; roomId null = containers without a room. */
  /** Containers of a room. Its "loose" spot (items lying in the room) only counts when it holds something. */
  containersOfRoom(roomId) {
    return [...this.containers.values()].filter((c) => (c.room_id ?? null) === roomId && this.shown(c));
  }

  shown(c) {
    return !c.loose || this.placementsOfContainer(c.id).length > 0;
  }

  /** The room itself as a place (created by the server on first use). */
  /**
   * The loose spot of a room (things lying in the room, in no container), created on first use.
   * roomId null: the spot of things in the house but in no room (`name` = its label).
   */
  async looseContainer(roomId, name = '') {
    const existing = [...this.containers.values()].find((c) => c.loose && (c.room_id ?? null) === roomId);
    if (existing) return existing;
    const created = roomId == null
      ? await this.api.post('/containers/loose', { name })
      : await this.api.post(`/rooms/${roomId}/loose`);
    return this._setContainer(created);
  }

  /** Containers shown in the side panel for the selected room filter ('all' | 'none' | room id). */
  visibleContainers() {
    const f = this.ui.room;
    // Loose spots (items lying in the room) first, and only when they hold something.
    const all = this.sortedContainers().filter((c) => this.shown(c)).sort((a, b) => (b.loose ? 1 : 0) - (a.loose ? 1 : 0));
    if (f === 'all') return all;
    if (f === 'none') return all.filter((c) => c.room_id == null);
    return all.filter((c) => c.room_id === f);
  }

  /** Stored flag of the mode (true = Everyday, false = Setup), per device. Use ctx.modes (core/Modes.js). */
  setReadOnly(on) {
    on = Boolean(on);
    if (on === this.ui.readOnly) return;
    localStorage.setItem(READ_KEY, on ? '1' : '0');
    this.setUi({ readOnly: on });
  }

  /** Item display mode: 'large' | 'normal' | 'compact' | 'list'. Saved for the current person (onViewChange). */
  setView(view) {
    if (!ITEM_VIEWS.includes(view) || view === this.ui.view) return;
    this.setUi({ view });
    this.onViewChange?.(view);
  }

  setRoomFilter(filter) {
    localStorage.setItem(ROOM_KEY, String(filter));
    // A room starts on "All containers".
    this.setUi({ room: filter, selectedContainer: null, openContainerId: null });
  }

  /** Selected container in the side list (null = "All"). */
  selectedContainer() {
    const id = this.ui.selectedContainer;
    return id != null && this.containers.has(id) ? id : null;
  }

  /** Items shown in the grid: the selected container's, else the selected room's, else all. */
  visibleItems() {
    return this.searchItems({ text: this.ui.search, ...this.currentScope() }).map((r) => r.item);
  }

  currentScope() {
    const containerId = this.selectedContainer();
    if (containerId != null) return { containerId };
    const f = this.ui.room;
    if (f === 'none') return { noRoom: true };
    if (typeof f === 'number') return { roomId: f };
    return {};
  }

  /** Items placed (at least once) in a container / in a room. */
  itemCountIn({ roomId = null, containerId = null }) {
    const ids = new Set();
    for (const p of this.placements.values()) {
      if (containerId != null ? p.container_id === containerId
        : (this.containers.get(p.container_id)?.room_id ?? null) === roomId) ids.add(p.item_id);
    }
    return ids.size;
  }

  /**
   * Search engine used by the quick search and the explorer.
   *  text        words to find (all must match, accents and case ignored) in name, identifier,
   *              description, storage locations, container and room names
   *  roomId      only items stored in a container of this room
   *  noRoom      only items stored in a container without room, or stored nowhere
   *  containerId only items stored in this container (wins over roomId)
   *  qtype       'all' | 'unique' | 'count' | 'weight' | 'length' | 'volume' | 'surface'
   *  stock       'all' | 'in' (quantity > 0) | 'empty' (stored, quantity 0) | 'unplaced' (in no container)
   *  sort        'name' | 'qty' | 'recent'
   * Returns [{ item, total, placements }] with total/placements restricted to the room/container.
   */
  searchItems({ text = '', roomId = null, containerId = null, noRoom = false, qtype = 'all', stock = 'all', sort = 'name' } = {}) {
    const terms = normalizeText(text).split(/\s+/).filter(Boolean);
    const scoped = containerId != null || roomId != null || noRoom;
    const out = [];
    for (const item of this.items.values()) {
      if (qtype !== 'all' && item.quantity_type !== qtype) continue;
      const all = this.placementsOfItem(item.id);
      let mine = all;
      if (containerId != null) mine = all.filter((p) => p.container_id === containerId);
      else if (roomId != null) mine = all.filter((p) => (this.containers.get(p.container_id)?.room_id ?? null) === roomId);
      else if (noRoom) mine = all.filter((p) => this.containers.has(p.container_id) && this.containers.get(p.container_id).room_id == null);
      // "No room" also shows the items stored nowhere (in no container at all).
      if (scoped && mine.length === 0 && !(noRoom && all.length === 0)) continue;
      const total = mine.reduce((sum, p) => sum + p.quantity, 0);
      if (stock === 'in' && total <= 0) continue;
      if (stock === 'empty' && (all.length === 0 || total > 0)) continue;
      if (stock === 'unplaced' && all.length > 0) continue;
      if (terms.length) {
        const words = [item.name, item.identifier, item.description];
        for (const p of all) {
          const c = this.containers.get(p.container_id);
          words.push(p.location, c?.name, this.rooms.get(c?.room_id)?.name);
        }
        const hay = normalizeText(words.filter(Boolean).join(' '));
        if (!terms.every((term) => hay.includes(term))) continue;
      }
      out.push({ item, total, placements: mine });
    }
    const cmp = {
      name: (a, b) => byName(a.item, b.item),
      qty: (a, b) => b.total - a.total || byName(a.item, b.item),
      recent: (a, b) => String(b.item.updated_at).localeCompare(String(a.item.updated_at)),
    }[sort] ?? ((a, b) => byName(a.item, b.item));
    return out.sort(cmp);
  }

  // ---------- ui state ----------

  setUi(patch) {
    Object.assign(this.ui, patch);
    this.emit('ui', patch);
  }

  // ---------- items ----------

  _setItem(item) {
    if (item.hidden) return this._forgetItem(item.id); // made private for its owner: gone for me
    this.items.set(item.id, item);
    this.emit('items', item);
    return item;
  }

  async createItem(data) { return this._setItem(await this.api.post('/items', data)); }
  /** Give an item to someone (personId) or to the common pool (null). */
  async giveItem(id, personId) { return this._setItem(await this.api.post(`/items/${id}/give`, { person_id: personId })); }

  async updateItem(id, data) { return this._setItem(await this.api.patch(`/items/${id}`, data)); }

  async deleteItem(id) {
    await this.api.del(`/items/${id}`);
    this.items.delete(id);
    for (const p of this.placementsOfItem(id)) this.placements.delete(p.id);
    this.emit('items');
    this.emit('placements');
    this._pruneHomes();
  }

  async uploadProfile(id, file) { return this._setItem(await this.api.upload('PUT', `/items/${id}/profile`, 'file', file)); }
  async removeProfile(id) { return this._setItem(await this.api.del(`/items/${id}/profile`)); }
  /** The server takes a limited number of photos per request: send big selections in batches. */
  async uploadImages(id, files) {
    const list = [...files];
    let item = null;
    for (let i = 0; i < list.length; i += 10) {
      item = this._setItem(await this.api.upload('POST', `/items/${id}/images`, 'files', list.slice(i, i + 10)));
    }
    return item;
  }
  async deleteImage(id, imageId) { return this._setItem(await this.api.del(`/items/${id}/images/${imageId}`)); }
  async imageAsProfile(id, imageId) { return this._setItem(await this.api.post(`/items/${id}/images/${imageId}/profile`)); }

  // ---------- containers ----------

  _forgetItem(id) {
    this.items.delete(id);
    for (const p of this.placementsOfItem(id)) this.placements.delete(p.id);
    this.emit('items');
    this.emit('placements');
    this._pruneHomes();
    return null;
  }

  _setContainer(container) {
    if (container.hidden) {
      this.containers.delete(container.id);
      for (const p of [...this.placements.values()]) if (p.container_id === container.id) this.placements.delete(p.id);
      if (this.ui.openContainerId === container.id) this.ui.openContainerId = null;
      this.emit('containers');
      this.emit('placements');
      this._pruneHomes();
      return null;
    }
    this.containers.set(container.id, container);
    this.emit('containers', container);
    return container;
  }

  async createContainer(data) { return this._setContainer(await this.api.post('/containers', data)); }
  async updateContainer(id, data) { return this._setContainer(await this.api.patch(`/containers/${id}`, data)); }
  async uploadContainerImage(id, file) { return this._setContainer(await this.api.upload('PUT', `/containers/${id}/image`, 'file', file)); }
  async removeContainerImage(id) { return this._setContainer(await this.api.del(`/containers/${id}/image`)); }

  async deleteContainer(id) {
    await this.api.del(`/containers/${id}`);
    this.containers.delete(id);
    for (const p of this.placementsOfContainer(id)) this.placements.delete(p.id);
    if (this.ui.openContainerId === id || this.ui.selectedContainer === id) this.setUi({ openContainerId: null, selectedContainer: null });
    this.emit('containers');
    this.emit('placements');
    this._pruneHomes();
  }

  // ---------- rooms

  _setRoom(room) {
    this.rooms.set(room.id, room);
    this.emit('rooms', room);
    return room;
  }

  async createRoom(data) { return this._setRoom(await this.api.post('/rooms', data)); }
  async updateRoom(id, data) { return this._setRoom(await this.api.patch(`/rooms/${id}`, data)); }
  async uploadRoomImage(id, file) { return this._setRoom(await this.api.upload('PUT', `/rooms/${id}/image`, 'file', file)); }
  async removeRoomImage(id) { return this._setRoom(await this.api.del(`/rooms/${id}/image`)); }

  async deleteRoom(id) {
    await this.api.del(`/rooms/${id}`);
    this.rooms.delete(id);
    for (const c of this.containers.values()) if (c.room_id === id) c.room_id = null;
    if (this.ui.room === id) this.setRoomFilter('all');
    this.emit('rooms');
    this.emit('containers');
  }

  /** Move a container to a room (roomId null = no room). */
  moveContainer(containerId, roomId) {
    return this.updateContainer(containerId, { room_id: roomId });
  }

  // ---------- placements ----------

  async place(itemId, containerId, quantity, location) {
    const p = await this.api.post('/placements', { item_id: itemId, container_id: containerId, quantity, location });
    this.placements.set(p.id, p);
    this.emit('placements', p);
    return p;
  }

  async updatePlacement(id, data) {
    const { placement, removed_id: removedId } = await this.api.patch(`/placements/${id}`, data);
    if (removedId) this.placements.delete(removedId);
    this.placements.set(placement.id, placement);
    this.emit('placements', placement);
    return placement;
  }

  /** Move `quantity` of a placement to another container (all of it = a normal move). */
  async splitPlacement(id, containerId, quantity) {
    const { source, target, removed_id: removedId } = await this.api.post(`/placements/${id}/split`, { container_id: containerId, quantity });
    if (removedId) this.placements.delete(removedId);
    if (source) this.placements.set(source.id, source);
    this.placements.set(target.id, target);
    this.emit('placements', target);
    return target;
  }

  /** True when some of this item can be consumed (it has a quantity, and some is in stock). */
  canConsume(itemId) {
    const item = this.items.get(itemId);
    return Boolean(item) && item.quantity_type !== 'unique' && this.placementsOfItem(itemId).some((p) => p.quantity > 0);
  }

  /** True when this item can be restocked (it has a quantity and is stored somewhere, even at 0). */
  canRestock(itemId) {
    const item = this.items.get(itemId);
    return Boolean(item) && item.quantity_type !== 'unique' && this.placementsOfItem(itemId).some((p) => this.containers.has(p.container_id));
  }

  /** Total quantity of an item, and the part in the current scope (selected container / room). */
  quantityHere(itemId) {
    const all = this.placementsOfItem(itemId);
    const total = all.reduce((s, p) => s + p.quantity, 0);
    const scope = this.currentScope();
    let mine = null;
    if (scope.containerId != null) mine = all.filter((p) => p.container_id === scope.containerId);
    else if (scope.roomId != null) mine = all.filter((p) => (this.containers.get(p.container_id)?.room_id ?? null) === scope.roomId);
    else if (scope.noRoom) mine = all.filter((p) => this.containers.has(p.container_id) && this.containers.get(p.container_id).room_id == null);
    const here = mine ? mine.reduce((s, p) => s + p.quantity, 0) : total;
    return { here, total };
  }

  async removePlacement(id) {
    await this.api.del(`/placements/${id}`);
    this.placements.delete(id);
    this.emit('placements');
  }
}

function byOrder(a, b) {
  return (a.position ?? 0) - (b.position ?? 0) || byName(a, b);
}

function byName(a, b) {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id - b.id;
}

const ROOM_KEY = 'mystock.room';

function loadRoomFilter() {
  const v = localStorage.getItem(ROOM_KEY);
  if (v === null || v === 'all' || v === 'none') return v ?? 'all';
  const n = Number(v);
  return Number.isInteger(n) ? n : 'all';
}

export const ITEM_VIEWS = ['large', 'normal', 'compact', 'list'];
const READ_KEY = 'mystock.readOnly';
/** Everyday mode (true) unless this device chose Setup (default from CONFIG.readOnlyByDefault). */
export const loadReadOnly = () => {
  const v = localStorage.getItem(READ_KEY);
  if (v === '1' || v === '0') return v === '1';
  return CONFIG.readOnlyByDefault !== false;
};

/** Item display of someone who has not chosen one (config.js). Each person's choice is in person.prefs.view. */
export function loadView() {
  localStorage.removeItem('mystock.view');   // before 1.35 the display was per device
  return ITEM_VIEWS.includes(CONFIG.itemView) ? CONFIG.itemView : 'normal';
}

/** Lower case, without accents: "Étagère" -> "etagere". */
export function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
