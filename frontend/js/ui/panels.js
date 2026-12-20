import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { MODES } from '../core/Modes.js';
import { ContainerCard, ItemCard, PlacementRow } from './cards.js';
import { IconButton, TextField } from './controls.js';
import { SecretTap } from './DebugPanel.js';
import { avatar } from './PersonView.js';
import { KeyedList } from './KeyedList.js';
import { Thumb } from './Thumb.js';
import { Lightbox } from './dialogs.js';
import { parseHex, textOn, toRgbList } from '../core/colors.js';

/** Top bar: logo, search, put away, mode, person (its menu has the profile and the settings). */
export class TopBar extends Component {
  render() {
    const { ctx } = this.props;
    this.search = this.adopt(new TextField({
      icon: 'search', label: t('search'), className: 'search-field', maxLength: 100,
      onInput: (v) => ctx.store.setUi({ search: v }),
      onEnter: (v) => ctx.app.openSearch({ text: v }),
    }));
    this.clearBtn = this.adopt(new IconButton({
      icon: 'close', variant: 'ghost-light', size: 's', label: t('clearSearch'), caption: false, className: 'search-clear',
      onClick: () => { this.search.input.value = ''; ctx.store.setUi({ search: '' }); this.search.focus(); },
    }));
    this.watch(ctx.store, 'ui', () => { this.clearBtn.element.hidden = !ctx.store.ui.search; });
    this.clearBtn.element.hidden = true;
    // 5 taps on the logo within 3 s opens the debug panel.
    const logo = h('div', { class: 'logo', 'aria-label': t('app') }, icon('inventory_2'));
    // Who is using the app: avatar + name, opens the person menu.
    this.personBtn = h('button', { type: 'button', class: 'person-btn' });
    this.listen(this.personBtn, 'click', () => ctx.app.openPersonMenu());
    const paintPerson = () => {
      const me = ctx.store.me;
      fill(this.personBtn, avatar(me, 's'), h('span', { class: 'person-btn-name' }, me?.name ?? ''));
      this.personBtn.setAttribute('aria-label', `${t('person')}: ${me?.name ?? ''}`);
      this.personBtn.dataset.tip = t('personMenuTip');
    };
    this.watch(ctx.store, 'me', paintPerson);
    // Badge on "Put away": how many items / containers are not at their recommended place.
    this.tidyBadge = h('span', { class: 'btn-badge', hidden: true });
    const paintTidy = () => {
      if (!this.tidyBtn) return;
      if (!this.tidyBadge.isConnected) this.tidyBtn.element.appendChild(this.tidyBadge);
      const n = ctx.store.toPutAwayIn('all');
      if (String(n) !== this.tidyBadge.textContent && n > 0 && !this.tidyBadge.hidden) animator.play(this.tidyBadge, 'pulse');
      this.tidyBadge.textContent = String(n);
      this.tidyBadge.hidden = n === 0;
    };
    for (const evt of ['homes', 'placements', 'items', 'containers', 'rooms', 'loaded']) this.watch(ctx.store, evt, paintTidy);
    queueMicrotask(paintTidy);
    this.watch(ctx.store, 'loaded', paintPerson);
    paintPerson();
    const tap = new SecretTap(logo, { onTrigger: () => ctx.app.openDebug() });
    this.addCleanup(() => tap.destroy());
    return h('header', { class: 'topbar' },
      logo,
      h('div', { class: 'logo-text' }, t('app')),
      h('div', { class: 'search-wrap' }, this.search, this.clearBtn),
      this.adopt(new IconButton({ icon: 'manage_search', variant: 'ghost-light', size: 'l', label: t('explore'), className: 'explore-btn', onClick: () => ctx.app.openSearch() })),
      h('div', { class: 'topbar-actions' },
        this.tidyBtn = this.adopt(new IconButton({ icon: 'move_down', variant: 'ghost-light', size: 'l', label: t('tidyBtn'), className: 'tidy-btn', onClick: () => ctx.app.openTidy() })),
        this.modeBtn = this.adopt(new IconButton({ icon: MODES.setup.icon, variant: 'ghost-light', size: 'l', label: t(MODES.setup.label), className: 'mode-btn', onClick: () => ctx.app.toggleReadOnly() })),
        this.personBtn,
      ));
  }
}

/**
 * The selected room's color tints a screen (main screen, put-away page), so you always know
 * which room you are in.
 */
export function floodRoomColor(el, store) {
  const f = store.ui.room;
  const room = typeof f === 'number' ? store.rooms.get(f) : null;
  el.classList.toggle('in-room', Boolean(room));
  if (room) {
    el.style.setProperty('--room', room.color);
    if (parseHex(room.color)) el.style.setProperty('--room-rgb', toRgbList(parseHex(room.color)));
    el.style.setProperty('--on-room', textOn(room.color));
  } else {
    el.style.removeProperty('--room');
    el.style.removeProperty('--room-rgb');
    el.style.removeProperty('--on-room');
  }
}

/**
 * Column of container tiles + "new container" tile.
 * countOf (optional): { container(c), all() } -> the numbers on the tiles (default: items).
 * browseOnly: the tiles only select (no new container, no detail, no drag and drop): put-away page.
 */
export class ContainerPanel extends Component {
  render() {
    const { ctx, browseOnly = false } = this.props;
    this.listEl = h('div', { class: 'container-list' });
    const add = this.adopt(new IconButton({
      icon: 'add_box', variant: 'dashed', size: 'xl', label: t('newContainer'), className: 'container-add',
      onClick: () => ctx.app.editContainer(null),
    }));
    this.list = new KeyedList(this.listEl, {
      create: (c) => new ContainerCard({ ctx, container: c, countOf: this.props.countOf?.container, browseOnly }),
      update: (card, c) => card.update(c),
    });
    this.addCleanup(() => this.list.destroy());
    // "All": every container of the current room (the default selection).
    this.allName = h('div', { class: 'card-name' });
    this.allCount = h('span', { class: 'count-badge' });
    this.allCard = h('div', { class: 'container-card container-all', tabindex: '0', role: 'button' },
      h('div', { class: 'thumb thumb-l' }, icon('select_all')), this.allName, this.allCount);
    this.listen(this.allCard, 'click', () => { animator.play(this.allCard, 'press'); ctx.app.selectContainer(null); });
    this.listen(this.allCard, 'keydown', (e) => { if (e.key === 'Enter') ctx.app.selectContainer(null); });
    const refresh = () => this.refresh();
    for (const evt of ['containers', 'placements', 'ui', 'rooms', 'items']) this.watch(ctx.store, evt, refresh);
    return h('nav', { class: 'container-panel' }, this.allCard, this.listEl, browseOnly ? null : add);
  }

  refresh() {
    const { store } = this.props.ctx;
    this.list.sync(store.visibleContainers());
    const f = store.ui.room;
    // "No room" isn't a room: its tile gathers everything that is in no room.
    this.allName.textContent = f === 'all' ? t('allContainers') : f === 'none' ? t('allNoRoom') : t('wholeRoom');
    const scope = f === 'none' ? { noRoom: true } : typeof f === 'number' ? { roomId: f } : {};
    // The badge counts items, unless the screen gives its own count (e.g. things to put away).
    const n = this.props.countOf?.all ? this.props.countOf.all() : store.searchItems(scope).length;
    this.allCount.textContent = n;
    this.allCount.hidden = n === 0;
    this.allCard.classList.toggle('active', store.selectedContainer() == null);
    this.allCard.setAttribute('aria-pressed', String(store.selectedContainer() == null));
  }

  card(id) {
    return this.list.get(id);
  }
}

/** Grid of item cards, filtered by the search. */
export class ItemGrid extends Component {
  render() {
    const { ctx } = this.props;
    this.gridEl = h('div', { class: 'item-grid' });
    this.applyView(false);
    this.emptyText = h('div', { class: 'empty-text ui-label' });
    this.emptyIntro = h('div', { class: 'empty-intro ui-label', hidden: true }, t('asAContainer'));
    // The room speaks when it is shown whole ("whole room" selected).
    this.moodFace = h('span', { class: 'mood-face' }, icon('sentiment_satisfied'));
    this.moodText = h('div', { class: 'mood-text' });
    this.mood = h('button', { type: 'button', class: 'room-mood', hidden: true }, this.moodFace,
      h('div', { class: 'mood-bubble' }, h('div', { class: 'mood-intro ui-label' }, t('asARoom')), this.moodText));
    this.listen(this.mood, 'click', () => { animator.play(this.moodFace, 'bounce'); if (this.lastMood?.mess) ctx.app.openTidy(); });   // on this room (shared selection)
    this.empty = h('div', { class: 'empty-state' }, this.emptyIntro, icon('inventory'), this.emptyText);
    this.list = new KeyedList(this.gridEl, {
      create: (item) => new ItemCard({ ctx, item }),
      update: (card, item) => card.update(item),
    });
    this.addCleanup(() => this.list.destroy());
    const refresh = () => this.refresh();
    for (const evt of ['items', 'placements', 'containers', 'ui']) this.watch(ctx.store, evt, refresh);
    this.watch(ctx.store, 'ui', (patch) => { if (patch && 'view' in patch) this.applyView(true); });
    for (const evt of ['homes', 'rooms']) this.watch(ctx.store, evt, refresh);
    return h('section', { class: 'item-area' }, this.mood, this.gridEl, this.empty);
  }

  /** Switch the display mode; cards glide to their new place and size. */
  applyView(animate) {
    const view = this.props.ctx.store.ui.view;
    const apply = () => { this.gridEl.className = `item-grid view-${view}`; };
    if (animate) animator.flip([...this.gridEl.children], apply);
    else apply();
  }

  refresh() {
    const { store } = this.props.ctx;
    const items = store.visibleItems();
    this.list.sync(items);
    const showEmpty = items.length === 0;
    if (showEmpty !== !this.empty.hidden) {
      this.empty.hidden = !showEmpty;
      if (showEmpty) animator.play(this.empty, 'popIn');
    }
    // An empty container is a little sad.
    const sad = !store.ui.search && store.selectedContainer() != null;
    const roomId = typeof store.ui.room === 'number' && store.selectedContainer() == null ? store.ui.room : null;
    const emptyRoom = !store.ui.search && roomId != null;
    this.emptyIntro.hidden = !sad && !emptyRoom;
    this.emptyIntro.textContent = emptyRoom ? t('asARoom') : t('asAContainer');
    this.empty.children[1].textContent = store.ui.search ? 'search_off' : (sad || emptyRoom) ? 'sentiment_dissatisfied' : 'inventory';
    this.paintMood(roomId, showEmpty);
    this.emptyText.textContent = store.ui.search ? t('noResults') : store.selectedContainer() != null ? t('emptyContainer') : emptyRoom ? t('mood_empty') : t('noItems');
  }
  /** Emotional speech bubble of the room shown whole (hidden otherwise, and when the empty screen speaks). */
  paintMood(roomId, emptyShown) {
    const { store } = this.props.ctx;
    const show = roomId != null && !emptyShown && !store.ui.search;
    this.mood.hidden = !show;
    if (!show) { this.lastMood = null; return; }
    const m = store.roomMood(roomId);
    const faces = { tidy: 'sentiment_very_satisfied', content: 'sentiment_satisfied', meh: 'sentiment_neutral', messy: 'sentiment_stressed', empty: 'sentiment_dissatisfied' };
    const changed = this.lastMood?.mood !== m.mood || this.lastRoom !== roomId;
    this.moodFace.firstChild.textContent = faces[m.mood];
    this.moodText.textContent = t(`mood_${m.mood}`, { n: m.items, k: m.mess });
    this.mood.className = `room-mood mood-${m.mood}`;
    this.mood.dataset.tip = m.mess ? t('moodTip') : '';
    const room = store.rooms.get(roomId);
    this.moodFace.style.background = room?.color ?? '';
    this.moodFace.style.color = room ? textOn(room.color) : '';
    if (changed) animator.play(this.moodFace, m.mood === 'messy' ? 'wiggle' : m.mood === 'tidy' ? 'bounce' : 'popIn');
    this.lastMood = m;
    this.lastRoom = roomId;
  }

}

/** Slide-in panel listing the contents of the open container. Also a drop target. */
export class ContainerDrawer extends Component {
  render() {
    const { ctx } = this.props;
    this.header = h('div', { class: 'drawer-header' });
    this.rowsEl = h('div', { class: 'drawer-rows' });
    this.dropHint = h('div', { class: 'drawer-drop' }, icon('move_to_inbox'), h('span', { class: 'ui-label' }, t('dropHere')));
    this.list = new KeyedList(this.rowsEl, {
      create: (p) => new PlacementRow({ ctx, placement: p, mode: 'container' }),
      update: (row, p) => row.update(p),
      enter: 'slideUp',
    });
    this.addCleanup(() => this.list.destroy());
    this.addCleanup(() => (this.headerParts ?? []).forEach((c) => c.destroy()));
    const el = h('aside', { class: 'drawer', hidden: true }, this.header,
      h('div', { class: 'drawer-body' }, this.rowsEl, this.dropHint));
    this.addCleanup(ctx.drag.dropTarget(el, {
      accepts: (p) => this.containerId && (p.type === 'item'
        || (p.type === 'placement' && ctx.store.placements.get(p.id)?.container_id !== this.containerId)),
      onDrop: (p) => ctx.app.dropOnContainer(p, this.containerId),
    }));
    this.watch(ctx.store, 'ui', (patch) => { if (patch && 'openContainerId' in patch) this.show(ctx.store.ui.openContainerId); });
    for (const evt of ['placements', 'items']) this.watch(ctx.store, evt, () => this.refreshRows());
    this.watch(ctx.store, 'containers', () => this.containerId && this.renderHeader());
    this.watch(ctx.store, 'rooms', () => this.containerId && this.renderHeader());
    return el;
  }

  async show(id) {
    const el = this.element;
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    if (!id) {
      if (el.hidden || !this.containerId) return;
      this.containerId = null;
      await animator.play(el, mobile ? 'slideOutBottom' : 'slideOutRight', { fill: 'forwards' });
      if (!this.containerId) {
        el.hidden = true;
        // Remove the held "slid out" end state so the next opening stays visible.
        el.getAnimations().forEach((a) => a.cancel());
      }
      return;
    }
    const wasOpen = Boolean(this.containerId);
    if (this.containerId !== id) {
      this.list.destroy();
      this.rowsEl.replaceChildren();
    }
    this.containerId = id;
    this.renderHeader();
    this.refreshRows();
    el.hidden = false;
    animator.play(el, wasOpen ? 'fadeIn' : (mobile ? 'slideInBottom' : 'slideInRight'));
  }

  renderHeader() {
    const { ctx } = this.props;
    const c = ctx.store.containers.get(this.containerId);
    if (!c) return;
    for (const comp of this.headerParts ?? []) comp.destroy();
    this.headerParts = [
      new Thumb({ ctx, container: c, size: 'l' }),
      new IconButton({ icon: 'edit', variant: 'secondary', size: 'l', label: t('edit'), className: 'drawer-edit', onClick: () => ctx.app.editContainer(c.id) }),
      new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => ctx.app.toggleContainer(null) }),
      new IconButton({ icon: 'photo_library', variant: 'secondary', size: 'l', label: t('explore'), onClick: () => ctx.app.openSearch({ containerId: c.id }) }),
    ];
    const [thumb, edit, close, explore] = this.headerParts;
    const room = ctx.store.rooms.get(c.room_id);
    const roomLine = h('div', { class: 'drawer-room ui-label' }, icon(room ? room.icon : 'location_off'), room ? room.name : t('noRoom'));
    fill(this.header, thumb.element,
      h('div', { class: 'drawer-heading' }, h('div', { class: 'drawer-title' }, c.name), roomLine),
      explore.element, edit.element, close.element);
    if (c.image) {
      // Tap the picture to see it big.
      thumb.element.classList.add('zoomable');
      thumb.element.addEventListener('click', () => Lightbox.show([ctx.api.fileUrl(c.image)]));
    }
    this.header.className = c.loose ? 'drawer-header drawer-loose' : 'drawer-header';
    this.header.style.borderBottomColor = c.color;
  }

  refreshRows() {
    if (!this.containerId) return;
    const rows = this.props.ctx.store.placementsOfContainer(this.containerId)
      .filter((p) => this.props.ctx.store.items.has(p.item_id));
    this.list.sync(rows);
    this.dropHint.classList.toggle('drawer-drop-big', rows.length === 0);
  }
}

/** Round trash target that rises from the bottom while something is dragged. */
export class TrashZone extends Component {
  render() {
    const { ctx } = this.props;
    const el = h('div', { class: 'trash-zone', 'aria-label': t('delete') }, icon('delete'), h('span', { class: 'ui-label' }, t('delete')));
    this.addCleanup(ctx.drag.dropTarget(el, {
      accepts: () => ctx.modes.can('delete'),
      onDrop: (p) => ctx.app.trash(p),
    }));
    this.watch(ctx.drag, 'start', () => animator.play(el, 'slideUp'));
    return el;
  }
}
