import { CONFIG } from './config.js';
import { animator } from './core/Animator.js';
import { Api } from './core/Api.js';
import { Component } from './core/Component.js';
import { h, icon } from './core/dom.js';
import { t } from './core/i18n.js';
import { DragManager } from './core/DragManager.js';
import { ITEM_VIEWS, Store, loadView } from './core/Store.js';
import { Theme } from './core/Theme.js';
import { IconButton, Toast } from './ui/controls.js';
import { ConfirmDialog, ConsumeDialog, MoveDialog, QuantityDialog, qtyLabel } from './ui/dialogs.js';
import { ContainerEditor, ContainerMenu, ItemEditor, ItemMenu } from './ui/editors.js';
import { LoginView } from './ui/LoginView.js';
import { ContainerDrawer, ContainerPanel, floodRoomColor, ItemGrid, TopBar, TrashZone } from './ui/panels.js';
import { RoomBar, RoomEditor, RoomMenu } from './ui/rooms.js';
import { ViewDial } from './ui/ViewDial.js';
import { ItemViewer } from './ui/ItemViewer.js';
import { PersonMenu, PersonView, ProfileMenu, askMyPin, errCode } from './ui/PersonView.js';
import { chooseNewPin } from './ui/Keypad.js';
import { ChoicePicker } from './ui/ChoicePicker.js';
import { TidyPage } from './ui/TidyPage.js';
import { DEFAULT_SEARCH, SearchView } from './ui/SearchView.js';
import { SettingsPanel } from './ui/SettingsPanel.js';
import { Thumb } from './ui/Thumb.js';
import { Modal } from './ui/Modal.js';
import { DebugPanel, reloadIfStale } from './ui/DebugPanel.js';
import { UserNotice } from './ui/UserNotice.js';
import { Tooltip } from './ui/Tooltip.js';
import { osk } from './ui/OnScreenKeyboard.js';
import { Modes, describeGestures } from './core/Modes.js';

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
    floodRoomColor(this.element, this.props.ctx.store);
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
    this.modes = new Modes(this.store);
    this.ctx = { app: this, api: this.api, store: this.store, drag: this.drag, theme: this.theme, modes: this.modes };
    this.view = null;
    this.lastSearch = { ...DEFAULT_SEARCH };
    this.store.on('ui', (patch) => { if (patch && 'readOnly' in patch) this.applyReadOnly(); });
    // Display style and interface colors belong to the person, saved on the server.
    this.store.onViewChange = (view) => this.savePrefs({ view });
    this.theme.onChange = (palette) => this.savePrefs({ palette });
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
    // Invitation link from an email: …/#code=ABCD-EFGH. The code sits after "#" so it is never
    // sent to the server (no trace in its logs); it is removed from the address bar at once.
    const invite = /(?:^#|&)code=([A-Za-z0-9-]{8,12})/.exec(location.hash);
    if (invite) {
      this.inviteCode = invite[1];
      history.replaceState(null, '', location.pathname + location.search);
    }
    reloadIfStale(this.api);
    // The app's own keyboard on touch screens (instead of the system keyboard).
    osk.install();
    // Custom tooltips for the whole page: data-tip, plus what each gesture does in the current mode.
    Tooltip.install({ sources: [{ selector: '[data-gestures]', lines: (el) => describeGestures(this.modes, el) }] });
    // Waiting cursor when the server takes a moment (not for quick requests: no flicker).
    let busyTimer = null;
    this.api.on('busy', (busy) => {
      clearTimeout(busyTimer);
      if (busy) busyTimer = setTimeout(() => document.body.classList.add('is-busy'), 400);
      else document.body.classList.remove('is-busy');
    });
    this.api.on('unauthorized', () => this.showLogin());
    this.api.on('personRequired', () => this.showPersons());
    try {
      const me = await this.api.get('/auth/me');
      if (me.person) await this.showMain();
      else this.showPersons();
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
    const initialCode = this.inviteCode;
    this.inviteCode = null;                // used once
    this.setView(new LoginView({ api: this.api, initialCode, onSuccess: () => this.showPersons(), onDebug: () => this.openDebug() }));
  }

  /** "Who are you?" (after the device code, or when switching person). */
  showPersons() {
    if (this.view instanceof PersonView) return;
    Modal.stack.slice().forEach((m) => m.close(null));
    this.store.clear();
    this.applyPrefs(null);
    this.setView(new PersonView({ ctx: this.ctx }));
    UserNotice.ensure();          // rules of use, once per browser, right after logging in
  }

  // ---------- current person ----------

  openPersonMenu() {
    return PersonMenu.open(this.ctx);
  }

  async switchPerson() {
    await this.flushPrefs();
    try { await this.api.post('/persons/release'); } catch (err) { this.showError(err); return; }
    this.showPersons();
  }

  /** "My profile": name, picture, color, personal code, delete; each in its own small sheet. */
  editMe() {
    return ProfileMenu.open(this.ctx);
  }

  /** My photo (instead of my icon). Resolves true when saved. */
  async uploadMyImage(file) {
    try {
      const saved = await this.api.upload('PUT', '/persons/me/image', 'file', file);
      await this.refreshMe(saved);
      Toast.show('check_circle', { text: t('saved') });
      return true;
    } catch (err) { this.showError(err); return false; }
  }

  async removeMyImage({ quiet = false } = {}) {
    try {
      const saved = await this.api.del('/persons/me/image');
      await this.refreshMe(saved);
      if (!quiet) Toast.show('check_circle', { text: t('saved') });
      return true;
    } catch (err) { this.showError(err); return false; }
  }

  /** Change my name / icon / color. Resolves true when saved. */
  async updateMe(data) {
    try {
      const saved = await this.api.patch('/persons/me', data);
      await this.refreshMe(saved);
      Toast.show('check_circle', { text: t('saved') });
      return true;
    } catch (err) { this.showError(err); return false; }
  }

  /** Use a person's display style and colors (null = the defaults of config.js). */
  applyPrefs(person) {
    const prefs = person?.prefs ?? {};
    this.theme.usePalette(prefs.palette ?? null);
    const view = ITEM_VIEWS.includes(prefs.view) ? prefs.view : loadView();
    if (view !== this.store.ui.view) this.store.setUi({ view });
  }

  /** Save display preferences of the current person (grouped: colors change many times a second). */
  savePrefs(patch) {
    if (!this.store.me) return;
    this.pendingPrefs = { ...this.pendingPrefs, ...patch };
    clearTimeout(this.prefsTimer);
    this.prefsTimer = setTimeout(() => this.flushPrefs(), 600);
  }

  /** Send the preferences still waiting (also before switching person). */
  async flushPrefs() {
    clearTimeout(this.prefsTimer);
    const prefs = this.pendingPrefs;
    if (!prefs) return;
    this.pendingPrefs = null;
    try {
      const saved = await this.api.patch('/persons/me', { prefs });
      this.store.persons?.set(saved.id, saved);
      if (this.store.me?.id === saved.id) this.store.me = saved;
    } catch (err) { this.showError(err); }
  }

  async refreshMe(person) {
    this.store.persons.set(person.id, person);
    this.store.me = person;
    this.store.emit('me', person);
  }

  /** Set or change my PIN (the current one is asked first). */
  async changePin() {
    const current = await askMyPin(this.ctx, t('currentPin'));
    if (current === null) return;
    const chosen = await chooseNewPin();
    if (!chosen) return;
    try {
      const p = await this.api.request('PUT', '/persons/me/pin', { json: { current_pin: current || null, pin: chosen.pin, pin_mode: chosen.mode } });
      await this.refreshMe(p);
      Toast.show('lock', { text: t('pinSaved') });
    } catch (err) { this.pinError(err); }
  }

  async removePin() {
    const current = await askMyPin(this.ctx, t('removePin'));
    if (current === null) return;
    try {
      const p = await this.api.request('PUT', '/persons/me/pin', { json: { current_pin: current, pin: null } });
      await this.refreshMe(p);
      Toast.show('lock_open', { text: t('pinRemoved') });
    } catch (err) { this.pinError(err); }
  }

  async deleteMe() {
    let stats = { private_items: 0, private_containers: 0 };
    try { stats = await this.api.get('/persons/me/stats'); } catch { /* shown as 0 */ }
    const ok = await ConfirmDialog.ask({
      icon: 'person_remove', variant: 'accent', confirmLabel: t('delete'),
      text: t('deleteProfileQ', { items: stats.private_items, containers: stats.private_containers }),
    });
    if (!ok) return false;
    const pin = await askMyPin(this.ctx, t('deleteProfile'));
    if (pin === null) return false;
    try {
      await this.api.post('/persons/me/delete', { pin: pin || null });
      Toast.show('person_remove', { text: t('profileDeleted') });
      this.showPersons();
      return true;
    } catch (err) { this.pinError(err); return false; }
  }

  pinError(err) {
    const code = errCode(err);
    if (code === 'wrong_pin') Toast.show('lock', { variant: 'accent', text: t('wrongPin', { n: err.detail.tries_left }) });
    else if (code === 'pin_locked') Toast.show('lock_clock', { variant: 'accent', text: t('pinLocked', { s: err.detail.retry_after }) });
    else this.showError(err);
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
    this.applyPrefs(this.store.me);
    await this.setView(new MainView({ ctx: this.ctx }));
    this.applyReadOnly();
    UserNotice.ensure();          // devices already logged in before the notice existed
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
    const byCode = typeof err.detail === 'string' ? `err.${err.detail}` : null;
    const key = byCode && t(byCode) !== byCode ? byCode : `err.${err.status}`;
    const text = t(key) !== key ? t(key) : `${t('error')} ${err.status ?? ''}`.trim();
    Toast.show(iconName, { variant: 'accent', text });
  }

  // ---------- actions ----------

  editItem(id) {
    const item = id ? this.store.items.get(id) : null;
    if (!this.modes.can('edit')) {
      return item ? new ItemViewer({ ctx: this.ctx, item, className: 'viewer-sheet' }).open() : null;
    }
    // New: everything on one sheet. Existing: a menu of small sheets.
    return item ? ItemMenu.open(this.ctx, item.id) : new ItemEditor({ ctx: this.ctx, item: null, className: 'editor-sheet' }).open();
  }

  /** See an item (read only), whatever the mode. */
  viewItem(id) {
    const item = this.store.items.get(id);
    return item ? new ItemViewer({ ctx: this.ctx, item, className: 'viewer-sheet' }).open() : null;
  }

  editContainer(id) {
    if (this.store.containers.get(id)?.loose) return null; // the room's loose spot follows the room
    if (!this.modes.can('edit')) return null;
    const container = id ? this.store.containers.get(id) : null;
    return container ? ContainerMenu.open(this.ctx, container.id) : new ContainerEditor({ ctx: this.ctx, container: null, className: 'editor-sheet' }).open();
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
    if (!this.modes.can('edit')) return null;
    const room = id ? this.store.rooms.get(id) : null;
    return room ? RoomMenu.open(this.ctx, room.id) : new RoomEditor({ ctx: this.ctx, room: null, className: 'editor-sheet' }).open();
  }

  /** Move a container into a room (roomId null = out of any room). */
  async moveContainerToRoom(containerId, roomId) {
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
    this.store.setUi({ openContainerId: next, ...(next ? { selectedContainer: next } : {}) });
  }

  /**
   * Tap on a container of the side list: select it (the grid shows only its items);
   * tapping the selected one opens / closes its detail panel. null = "All".
   */
  selectContainer(id) {
    const { ui } = this.store;
    if (id == null) { this.store.setUi({ selectedContainer: null, openContainerId: null }); return; }
    if (ui.selectedContainer === id) {
      if (this.view instanceof MainView) this.toggleContainer(id);   // the detail drawer is on the main screen only
      return;
    }
    // Keep the detail panel open when it already is, on the newly selected container.
    this.store.setUi({ selectedContainer: id, ...(ui.openContainerId ? { openContainerId: id } : {}) });
  }

  /**
   * Switch between the two modes. "Setup" (readOnly false): create, change, delete everything.
   * "Everyday" (readOnly true): only what daily life needs: find, look, move, put away,
   * consume, restock. (Stored as `readOnly` for compatibility with existing devices.)
   */
  toggleReadOnly() {
    this.modes.toggle();
    const mode = this.modes.current;
    Toast.show(mode.icon, { text: t(mode.toast) });
  }

  /** Apply the mode: body classes (CSS hides what the mode can't do) and the mode button. */
  applyReadOnly() {
    const { modes } = this;
    document.body.dataset.mode = modes.id;
    document.body.classList.toggle('read-only', !modes.can('edit'));   // hides the editing controls
    // Setup mode can't be missed: strong color inverted, "EDIT MODE" all around the screen.
    const editing = modes.id === 'setup';
    this.theme.setInverted(editing);
    document.documentElement.classList.toggle('edit-mode', editing);
    if (editing && !this.editFrame) this.editFrame = editModeFrame();
    const btn = this.view?.topbar?.modeBtn;
    if (btn) {
      btn.setIcon(modes.current.icon);                 // the button shows the current mode
      btn.setCaption?.(t(modes.current.label));
      btn.element.setAttribute('aria-pressed', String(modes.id === 'everyday'));
      btn.setTip(t(modes.other.switchTo));             // its tooltip says what a click does
    }
  }

  /**
   * Open the put-away page (its own screen, with a back button), on the room and container
   * selected on the main screen (the explorers share the selection). view: 'todo' or 'places'.
   */
  openTidy(view = 'todo') {
    if (this.view instanceof TidyPage) { this.view.setView(view); return this.view; }
    const page = new TidyPage({ ctx: this.ctx, view });
    this.setView(page);
    return page;
  }

  /** Back from the put-away page to the main screen (same room, same selection: kept in the store). */
  async closeTidy() {
    if (!(this.view instanceof TidyPage)) return;
    await this.setView(new MainView({ ctx: this.ctx }));
    this.applyReadOnly();
  }

  openDebug() {
    return DebugPanel.open(this.ctx);
  }

  openSettings() {
    return new SettingsPanel({ theme: this.theme, api: this.api, className: 'person-menu-sheet settings-sheet' }).open();
  }

  /**
   * Drop on a container. Moving, and storing an item that is in no place yet, are allowed in
   * Everyday mode; giving an already stored item one more place needs Setup.
   */
  async dropOnContainer(payload, containerId) {
    // A private container only holds its owner's own items (they become private there).
    const target = this.store.containers.get(containerId);
    const itemId = payload.type === 'item' ? payload.id : payload.type === 'placement' ? this.store.placements.get(payload.id)?.item_id : null;
    const item = this.store.items.get(itemId);
    if (target?.private && item && item.owner_id !== target.owner_id) {
      Toast.show('lock', { variant: 'accent', text: t('err.private_container_own_items') });
      return null;
    }
    if (payload.type === 'item') {
      const src = await this.sourcePlacement(payload.id, containerId, payload.from);
      if (src === undefined) return null;
      if (src) return this.movePlacement(src.id, containerId);
      // Stored nowhere yet: this brings it into the house (Everyday too). Else: one more place (Setup).
      const action = this.store.placementsOfItem(payload.id).length ? 'item.addPlace' : 'item.place';
      if (!this.modes.allows(action)) { Toast.show(this.modes.current.icon, { variant: 'accent', text: t('readOnlyNoAdd') }); return null; }
      return this.assignItem(payload.id, containerId);
    }
    if (payload.type === 'placement') return this.movePlacement(payload.id, containerId);
    return null;
  }

  /**
   * Which placement an item dragged from the grid moves: the one in the selected container;
   * in Everyday mode, its only placement, or the one the user picks. null = add (Setup),
   * undefined = cancelled.
   */
  async sourcePlacement(itemId, targetId, from) {
    const { store } = this;
    const all = store.placementsOfItem(itemId).filter((p) => p.container_id !== targetId);
    // The container selected when the drag started (the view may have switched room since).
    const selected = from !== undefined ? from : store.selectedContainer();
    if (selected != null) return all.find((p) => p.container_id === selected) ?? null;
    if (this.modes.can('create') || all.length === 0) return null;   // Setup: a drop adds a new place
    if (all.length === 1) return all[0];
    const pid = await ChoicePicker.ask({
      question: t('moveFromWhere'), questionIcon: 'move_up',
      groups: [{ choices: all.map((p) => {
        const c = store.containers.get(p.container_id);
        return { value: p.id, thumb: new Thumb({ ctx: this.ctx, container: c, size: 'l' }).element, name: c.name, sub: p.location || null };
      }) }],
    });
    return pid === undefined ? undefined : store.placements.get(pid);
  }

  /**
   * Drop on a room tab: containers change room; items and placements go loose in the room.
   * On "No room" (roomId null) they go to the spot of things in the house but in no room.
   */
  async dropOnRoom(payload, roomId) {
    if (payload.type === 'container') return this.moveContainerToRoom(payload.id, roomId);
    const spot = await this.run(this.store.looseContainer(roomId, t('noRoom')));
    if (!spot) return null;
    await this.dropOnContainer(payload, spot.id);
    this.view?.rooms?.tab(roomId)?.celebrate();
    return null;
  }

  async assignItem(itemId, containerId) {
    const item = this.store.items.get(itemId);
    const container = this.store.containers.get(containerId);
    if (!item || !container) return;
    // A unique item is in one place: dropping it elsewhere moves it.
    const already = item.quantity_type === 'unique' ? this.store.placementsOfItem(itemId)[0] : null;
    if (already) return this.movePlacement(already.id, containerId);
    const existing = this.store.placementsOfItem(itemId).find((p) => p.container_id === containerId);
    const answer = await QuantityDialog.ask({ ctx: this.ctx, item, container, location: existing?.location ?? '' });
    if (!answer) return;
    const placed = await this.run(this.store.place(itemId, containerId, answer.quantity, answer.location));
    if (placed) this.celebrate(containerId);
  }

  async movePlacement(placementId, containerId) {
    const p = this.store.placements.get(placementId);
    if (!p || p.container_id === containerId) return;
    const item = this.store.items.get(p.item_id);
    // Something with a quantity (more than one piece, or any weight/length): ask how much to move.
    const many = item && item.quantity_type !== 'unique' && (item.quantity_type === 'count' ? p.quantity > 1 : p.quantity > 0);
    if (many) {
      const { total } = this.store.quantityHere(item.id);
      const qty = await MoveDialog.ask({ ctx: this.ctx, item, placement: p, container: this.store.containers.get(containerId), total });
      if (qty == null) return;
      if (qty < p.quantity) {
        const moved = await this.run(this.store.splitPlacement(placementId, containerId, qty));
        if (moved) this.celebrate(containerId);
        return;
      }
    }
    const moved = await this.run(this.store.updatePlacement(placementId, { container_id: containerId }));
    if (moved) this.celebrate(containerId);
  }

  /** Consume: a quantity is used up and removed from the stock (allowed in Everyday mode too). */
  async consumeItem(itemId) {
    const item = this.store.items.get(itemId);
    if (!this.store.canConsume(itemId)) return null;
    const answer = await ConsumeDialog.ask({ ctx: this.ctx, item });
    if (!answer) return null;
    const p = await this.run(this.store.updatePlacement(answer.placementId, { delta: -answer.quantity }));
    if (p) {
      const left = this.store.quantityHere(itemId).total;
      Toast.show('remove_shopping_cart', { text: t('consumed', { qty: qtyLabel(answer.quantity, item), left: qtyLabel(left, item) }) });
    }
    return p ?? null;
  }

  /** Restock, the mirror of consume: a quantity is added to the stock (Everyday mode too). */
  async restockItem(itemId) {
    const item = this.store.items.get(itemId);
    if (!this.store.canRestock(itemId)) return null;
    const answer = await ConsumeDialog.ask({ ctx: this.ctx, item, mode: 'restock' });
    if (!answer) return null;
    const p = await this.run(this.store.updatePlacement(answer.placementId, { delta: answer.quantity }));
    if (p) {
      const total = this.store.quantityHere(itemId).total;
      Toast.show('add_shopping_cart', { text: t('restocked', { qty: qtyLabel(answer.quantity, item), total: qtyLabel(total, item) }) });
    }
    return p ?? null;
  }

  celebrate(containerId) {
    this.view?.containers?.card(containerId)?.celebrate();
    Toast.show('check_circle', { text: t('stored') });
  }

  /** Delete whatever was dropped on the trash (after an icon confirmation). Returns true if deleted. */
  async trash(payload) {
    if (!this.modes.can('delete')) return false;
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
}

/**
 * The frame of Setup mode: four 8 px strips along the edges of the screen, "EDIT MODE" repeated
 * in alternating colors. Above everything, never in the way of a tap. Built once, shown by CSS.
 */
function editModeFrame() {
  const strip = (side) => {
    const el = document.createElement('div');
    el.className = `edit-frame-strip edit-frame-${side}`;
    for (let i = 0; i < 80; i++) {
      const s = document.createElement('span');
      s.className = i % 2 ? 'edit-frame-b' : 'edit-frame-a';
      s.textContent = 'EDIT MODE';
      el.appendChild(s);
    }
    return el;
  };
  const frame = document.createElement('div');
  frame.className = 'edit-frame';
  frame.setAttribute('aria-hidden', 'true');
  for (const side of ['top', 'right', 'bottom', 'left']) frame.appendChild(strip(side));
  document.body.appendChild(frame);
  return frame;
}
