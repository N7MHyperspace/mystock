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
    this.containers = new Map();
    this.placements = new Map();
    this.units = { count: ['pcs'], weight: ['g', 'kg'], length: ['cm', 'm'] };
    this.ui = { search: '', openContainerId: null };
  }

  // ---------- loading ----------

  async load() {
    const state = await this.api.get('/state');
    this.items = new Map(state.items.map((i) => [i.id, i]));
    this.containers = new Map(state.containers.map((c) => [c.id, c]));
    this.placements = new Map(state.placements.map((p) => [p.id, p]));
    this.units = state.units;
    for (const evt of ['items', 'containers', 'placements', 'loaded']) this.emit(evt);
  }

  clear() {
    this.items.clear();
    this.containers.clear();
    this.placements.clear();
    this.ui = { search: '', openContainerId: null };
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

  sortedContainers() {
    return [...this.containers.values()].sort(byName);
  }

  visibleItems() {
    const q = this.ui.search.trim().toLowerCase();
    const all = [...this.items.values()].sort(byName);
    if (!q) return all;
    return all.filter((i) =>
      [i.name, i.identifier, i.description].some((v) => v?.toLowerCase().includes(q)));
  }

  // ---------- ui state ----------

  setUi(patch) {
    Object.assign(this.ui, patch);
    this.emit('ui', patch);
  }

  // ---------- items ----------

  _setItem(item) {
    this.items.set(item.id, item);
    this.emit('items', item);
    return item;
  }

  async createItem(data) { return this._setItem(await this.api.post('/items', data)); }
  async updateItem(id, data) { return this._setItem(await this.api.patch(`/items/${id}`, data)); }

  async deleteItem(id) {
    await this.api.del(`/items/${id}`);
    this.items.delete(id);
    for (const p of this.placementsOfItem(id)) this.placements.delete(p.id);
    this.emit('items');
    this.emit('placements');
  }

  async uploadProfile(id, file) { return this._setItem(await this.api.upload('PUT', `/items/${id}/profile`, 'file', file)); }
  async removeProfile(id) { return this._setItem(await this.api.del(`/items/${id}/profile`)); }
  async uploadImages(id, files) { return this._setItem(await this.api.upload('POST', `/items/${id}/images`, 'files', files)); }
  async deleteImage(id, imageId) { return this._setItem(await this.api.del(`/items/${id}/images/${imageId}`)); }
  async imageAsProfile(id, imageId) { return this._setItem(await this.api.post(`/items/${id}/images/${imageId}/profile`)); }

  // ---------- containers ----------

  _setContainer(container) {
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
    if (this.ui.openContainerId === id) this.setUi({ openContainerId: null });
    this.emit('containers');
    this.emit('placements');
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

  async removePlacement(id) {
    await this.api.del(`/placements/${id}`);
    this.placements.delete(id);
    this.emit('placements');
  }
}

function byName(a, b) {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id - b.id;
}
