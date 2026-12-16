import { CONFIG } from './config.js';
import { animator } from './core/Animator.js';
import { Api } from './core/Api.js';
import { Component } from './core/Component.js';
import { h, icon } from './core/dom.js';
import { t } from './core/i18n.js';
import { DragManager } from './core/DragManager.js';
import { Store } from './core/Store.js';
import { Theme } from './core/Theme.js';
import { IconButton, Toast } from './ui/controls.js';
import { ConfirmDialog, QuantityDialog } from './ui/dialogs.js';
import { ContainerEditor, ItemEditor } from './ui/editors.js';
import { LoginView } from './ui/LoginView.js';
import { ContainerDrawer, ContainerPanel, ItemGrid, TopBar, TrashZone } from './ui/panels.js';
import { RoomBar, RoomEditor } from './ui/rooms.js';
import { ViewDial } from './ui/ViewDial.js';
import { ItemViewer } from './ui/ItemViewer.js';
import { textOn } from './core/colors.js';
import { DEFAULT_SEARCH, SearchView } from './ui/SearchView.js';
import { SettingsPanel } from './ui/SettingsPanel.js';
import { Thumb } from './ui/Thumb.js';
import { DebugPanel, reloadIfStale } from './ui/DebugPanel.js';

/** The logged-in screen: top bar, containers, items, drawer, trash and add button. */
class MainView extends Component {
  render() {
    const { ctx } = this.props;
    this.topbar = this.adopt(new TopBar({ ctx }));
    this.rooms = this.adopt(new RoomBar({ ctx }));
    this.containers = this.adopt(new ContainerPanel({ ctx }));
    this.grid = this.adopt(new ItemGrid({ ctx }));
    this.drawer = this.adopt(new ContainerDrawer({ ctx }));
    this.trash = this.adopt(new TrashZone({ ctx }));
    this.fab = this.adopt(new IconButton({ icon: 'add', variant: 'accent', size: 'xxl', label: t('newItem'), captionSide: true, className: 'fab', onClick: () => ctx.app.editItem(null) }));
    this.dial = this.adopt(new ViewDial({ ctx }));
    this.fabStack = h('div', { class: 'fab-stack' }, this.dial, this.fab);
    for (const evt of ['ui', 'rooms']) this.watch(ctx.store, evt, () => this.floodRoomColor());
    return h('div', { class: 'main-view' },
      this.topbar,
      this.rooms,
      h('div', { class: 'main-body' }, this.containers, h('div', { class: 'content' }, this.grid, this.drawer)),
      this.trash, this.fabStack);
  }

  /** The selected room's color tints the screen, so you always know which room you are in. */
  floodRoomColor() {
    const { store } = this.props.ctx;
    const f = store.ui.room;
    const room = typeof f === 'number' ? store.rooms.get(f) : null;
    const el = this.element;
    el.classList.toggle('in-room', Boolean(room));
    if (room) {
      el.style.setProperty('--room', room.color);
      el.style.setProperty('--on-room', textOn(room.color));
    } else {
      el.style.removeProperty('--room');
      el.style.removeProperty('--on-room');
    }
  }

  onMount() {
    this.rooms.refresh();
    this.floodRoomColor();
    this.containers.refresh();
    this.grid.refresh();
    animator.play(this.topbar.element, 'fadeIn');
    animator.play(this.fabStack, 'popIn', { delay: 200 });
  }
}

/** Application controller: owns services, switches screens, and implements user actions. */
export class App {
  constructor(root) {
    this.root = root;
    this.api = new Api(CONFIG.apiBase);
    this.store = new Store(this.api);
    this.drag = new DragManager();
    this.theme = new Theme(animator);
    this.ctx = { app: this, api: this.api, store: this.store, drag: this.drag, theme: this.theme };
    this.view = null;
    this.lastSearch = { ...DEFAULT_SEARCH };
    this.store.on('ui', (patch) => { if (patch && 'readOnly' in patch) this.applyReadOnly(); });
  }

  async start() {
    this.theme.load();
    // Drop the cache-busting parameter added by a forced reload, then make sure
    // this browser isn't running older files than the server.
    if (new URL(location.href).searchParams.has('r')) {
      const url = new URL(location.href);
      url.searchParams.delete('r');
      history.replaceState(null, '', url);
    }
    reloadIfStale(this.api);
    this.api.on('unauthorized', () => this.showLogin());
    try {
      await this.api.get('/auth/me');
      await this.showMain();
    } catch (err) {
      if (err.status === 401) this.showLogin();
      else this.showOffline();
    }
  }

  async setView(view) {
    const old = this.view;
    this.view = view;
    if (old) await old.unmount({ animate: 'fadeOut' });
    view.mount(this.root, { animate: 'fadeIn' });
  }

  showLogin() {
    if (this.view instanceof LoginView) return;
    this.store.clear();
    this.setView(new LoginView({ api: this.api, onSuccess: () => this.showMain(), onDebug: () => this.openDebug() }));
  }

  showOffline() {
    const view = new (class extends Component {
      render() {
        const retry = this.adopt(new IconButton({ icon: 'refresh', variant: 'primary', size: 'xl', label: t('retry'), onClick: () => location.reload() }));
        return h('main', { class: 'login-view' }, h('div', { class: 'login-card' }, h('div', { class: 'login-badge login-error' }, icon('cloud_off')), h('div', { class: 'login-text login-text-error ui-label' }, t('offline')), retry));
      }
    })();
    this.setView(view);
  }

  async showMain() {
    try {
      await this.store.load();
    } catch (err) {
      if (err.status !== 401) this.showOffline();
      return;
    }
    await this.setView(new MainView({ ctx: this.ctx }));
    this.applyReadOnly();
  }

  /** Run a store promise, showing an error toast if it fails. */
  async run(promise) {
    try {
      return await promise;
    } catch (err) {
      this.showError(err);
      return undefined;
    }
  }

  showError(err) {
    console.error(err);
    if (err.status === 401) return;
    const iconName = { 0: 'cloud_off', 409: 'qr_code_2', 413: 'hide_image', 415: 'hide_image', 404: 'search_off' }[err.status] ?? 'error';
    const key = `err.${err.status}`;
    const text = t(key) !== key ? t(key) : `${t('error')} ${err.status ?? ''}`.trim();
    Toast.show(iconName, { variant: 'accent', text });
  }

  // ---------- actions ----------

  editItem(id) {
    const item = id ? this.store.items.get(id) : null;
    if (this.store.ui.readOnly) {
      return item ? new ItemViewer({ ctx: this.ctx, item, className: 'viewer-sheet' }).open() : null;
    }
    return new ItemEditor({ ctx: this.ctx, item, className: 'editor-sheet' }).open();
  }

  editContainer(id) {
    if (this.store.ui.readOnly) return null;
    const container = id ? this.store.containers.get(id) : null;
    return new ContainerEditor({ ctx: this.ctx, container, className: 'editor-sheet' }).open();
  }

  /**
   * Open the explorer. Without argument it restores the last search; with a
   * scope ({ roomId } / { containerId } / { text }) it starts from that.
   */
  openSearch(initial = null) {
    const state = initial
      ? { ...DEFAULT_SEARCH, size: this.lastSearch.size, ...initial }
      : { ...this.lastSearch, text: this.store.ui.search || this.lastSearch.text };
    return SearchView.open(this.ctx, state);
  }

  editRoom(id) {
    if (this.store.ui.readOnly) return null;
    const room = id ? this.store.rooms.get(id) : null;
    return new RoomEditor({ ctx: this.ctx, room, className: 'editor-sheet' }).open();
  }

  /** Move a container into a room (roomId null = out of any room). */
  async moveContainerToRoom(containerId, roomId) {
    if (this.store.ui.readOnly) return null;
    const container = this.store.containers.get(containerId);
    if (!container || (container.room_id ?? null) === roomId) return;
    const moved = await this.run(this.store.moveContainer(containerId, roomId));
    if (!moved) return;
    this.view?.rooms?.tab(roomId)?.celebrate();
    const room = this.store.rooms.get(roomId);
    Toast.show(room ? room.icon : 'location_off', { text: room ? t('movedTo', { room: room.name }) : t('noRoom') });
  }

  toggleContainer(id) {
    const next = id && this.store.ui.openContainerId !== id ? id : null;
    this.store.setUi({ openContainerId: next });
  }

  /** Switch between full editing (create, change, move, delete) and read only. */
  toggleReadOnly() {
    const on = !this.store.ui.readOnly;
    this.store.setReadOnly(on);
    Toast.show(on ? 'visibility' : 'edit', { text: on ? t('readModeOn') : t('editModeOn') });
  }

  /** Apply the mode: body class (hides editing controls) and drag on/off. */
  applyReadOnly() {
    const on = Boolean(this.store.ui.readOnly);
    document.body.classList.toggle('read-only', on);
    this.drag.disabled = on;
    const btn = this.view?.topbar?.modeBtn;
    if (btn) {
      btn.setIcon(on ? 'visibility' : 'edit');
      btn.setCaption?.(on ? t('modeRead') : t('modeEdit'));
      btn.element.setAttribute('aria-pressed', String(on));
      btn.element.title = on ? t('modeRead') : t('modeEdit');
    }
  }

  openDebug() {
    return DebugPanel.open(this.ctx);
  }

  openSettings() {
    return new SettingsPanel({ theme: this.theme, api: this.api, className: 'settings-sheet' }).open();
  }

  dropOnContainer(payload, containerId) {
    if (this.store.ui.readOnly) return null;
    if (payload.type === 'item') return this.assignItem(payload.id, containerId);
    if (payload.type === 'placement') return this.movePlacement(payload.id, containerId);
    return null;
  }

  async assignItem(itemId, containerId) {
    const item = this.store.items.get(itemId);
    const container = this.store.containers.get(containerId);
    if (!item || !container) return;
    const existing = this.store.placementsOfItem(itemId).find((p) => p.container_id === containerId);
    const answer = await QuantityDialog.ask({ ctx: this.ctx, item, container, location: existing?.location ?? '' });
    if (!answer) return;
    const placed = await this.run(this.store.place(itemId, containerId, answer.quantity, answer.location));
    if (placed) this.celebrate(containerId);
  }

  async movePlacement(placementId, containerId) {
    const p = this.store.placements.get(placementId);
    if (!p || p.container_id === containerId) return;
    const moved = await this.run(this.store.updatePlacement(placementId, { container_id: containerId }));
    if (moved) this.celebrate(containerId);
  }

  celebrate(containerId) {
    this.view?.containers?.card(containerId)?.celebrate();
    Toast.show('check_circle', { text: t('stored') });
  }

  /** Delete whatever was dropped on the trash (after an icon confirmation). Returns true if deleted. */
  async trash(payload) {
    if (this.store.ui.readOnly) return false;
    const { store, ctx } = this;
    let preview;
    let action;
    let iconName = 'delete';
    let text = '';
    let confirmLabel = t('delete');
    if (payload.type === 'item') {
      const item = store.items.get(payload.id);
      if (!item) return false;
      preview = new Thumb({ ctx, item, size: 'xl' }).element;
      text = t('deleteItemQ');
      action = () => store.deleteItem(payload.id);
    } else if (payload.type === 'container') {
      const container = store.containers.get(payload.id);
      if (!container) return false;
      preview = new Thumb({ ctx, container, size: 'xl' }).element;
      text = t('deleteContainerQ');
      action = () => store.deleteContainer(payload.id);
    } else if (payload.type === 'room') {
      const room = store.rooms.get(payload.id);
      if (!room) return false;
      preview = new Thumb({ ctx, room, size: 'xl' }).element;
      text = t('deleteRoomQ', { n: store.containersOfRoom(room.id).length });
      action = () => store.deleteRoom(payload.id);
    } else if (payload.type === 'placement') {
      const p = store.placements.get(payload.id);
      if (!p) return false;
      preview = h('div', { class: 'confirm-pair' },
        new Thumb({ ctx, item: store.items.get(p.item_id), size: 'l' }).element,
        icon('link_off'),
        new Thumb({ ctx, container: store.containers.get(p.container_id), size: 'l' }).element);
      iconName = 'link_off';
      text = t('removeQ');
      confirmLabel = t('remove');
      action = () => store.removePlacement(payload.id);
    } else {
      return false;
    }
    if (!(await ConfirmDialog.ask({ icon: iconName, preview, text, confirmLabel }))) return false;
    const ok = await this.run(action().then(() => true));
    if (ok) Toast.show(iconName, { variant: 'accent', text: payload.type === 'placement' ? t('remove') : t('deleted') });
    return Boolean(ok);
  }

  async logout() {
    const ok = await ConfirmDialog.ask({ icon: 'logout', variant: 'accent', text: t('logoutQ'), confirmLabel: t('logout') });
    if (!ok) return;
    try { await this.api.post('/auth/logout'); } catch { /* already logged out */ }
    this.showLogin();
  }
}
