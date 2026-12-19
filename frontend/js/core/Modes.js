import { CONFIG } from '../config.js';
import { t } from './i18n.js';

/**
 * The two ways of using MyStock, described as data.
 *
 *  - Everyday: what daily life needs (find, look, move, put away, consume, restock).
 *  - Setup: everything, including creating, changing and deleting items, containers, rooms.
 *
 * A mode is a set of capabilities. Code never asks "which mode?": it asks `modes.can('edit')`.
 * Elements declare their gestures with the actions they may do (see `gestures()`); the first
 * action the current mode allows is the one that happens, and the tooltip is written from it.
 * Adding a mode or moving a capability is a change here only.
 */
export const CAPABILITIES = ['find', 'view', 'move', 'consume', 'select', 'edit', 'create', 'delete'];

export const MODES = {
  everyday: { icon: CONFIG.modeIcons.everyday, label: 'modeEveryday', switchTo: 'switchToEveryday', toast: 'everydayModeOn',
    caps: ['find', 'view', 'move', 'consume', 'select'] },
  setup: { icon: CONFIG.modeIcons.setup, label: 'modeSetup', switchTo: 'switchToSetup', toast: 'setupModeOn',
    caps: CAPABILITIES },
};

/** What an element can do. `cap` = the capability it needs, `text` = i18n key of its description. */
export const ACTIONS = {
  'item.edit': { cap: 'edit', text: 'actItemEdit' },
  'item.view': { cap: 'view', text: 'actItemView' },
  'item.move': { cap: 'move', text: 'actItemMove' },
  // An item stored nowhere is not in the house yet: its first place is a move into the house.
  'item.place': { cap: 'move', text: 'actItemPlace' },
  // Another place for an item already stored somewhere (part of it here, part there).
  'item.addPlace': { cap: 'create', text: 'actItemAddPlace' },
  'container.select': { cap: 'select', text: 'actContainerSelect' },
  'container.detail': { cap: 'view', text: 'actContainerDetail' },
  'container.move': { cap: 'move', text: 'actContainerMove' },
  // Put-away page: a card is "this thing belongs there"; tapping it changes that.
  'home.edit': { cap: 'edit', text: 'actHomeEdit' },
  'containerHome.edit': { cap: 'edit', text: 'actContainerHomeEdit' },
  'room.edit': { cap: 'edit', text: 'actRoomEdit' },
  'room.delete': { cap: 'delete', text: 'actRoomDelete' },
};

/** Words for each gesture, in the order they are listed in a tooltip. */
const GESTURES = { click: 'gestClick', clickAgain: 'gestClickAgain', drag: 'gestDrag' };

/** The current mode of the device, and what it allows. One instance, in `ctx.modes`. */
export class Modes {
  constructor(store) { this.store = store; }

  /** 'everyday' or 'setup' (stored as the device's `readOnly` flag, kept for existing devices). */
  get id() { return this.store.ui.readOnly ? 'everyday' : 'setup'; }
  get current() { return MODES[this.id]; }
  get other() { return MODES[this.id === 'everyday' ? 'setup' : 'everyday']; }

  can(cap) { return this.current.caps.includes(cap); }

  /** True when the current mode allows the action (a name of ACTIONS). */
  allows(action) { return this.can(ACTIONS[action].cap); }

  /** First action of the list the current mode allows (or null). */
  pick(actions) {
    return (actions ?? []).find((name) => this.can(ACTIONS[name].cap)) ?? null;
  }

  toggle() { this.store.setReadOnly(this.id === 'setup'); }
}

const specs = new WeakMap();

/**
 * Declare what an element does: `{ click: ['item.edit', 'item.view'], drag: ['item.move'] }`.
 * A value may be a function returning the list (when it depends on the element's state).
 * Read back by the tooltip (`describeGestures`) and by the handlers (`gestureAction`).
 */
export function gestures(el, spec) {
  specs.set(el, spec);
  el.dataset.gestures = '';
  return el;
}

/** The action a gesture of `el` does now (null = nothing in this mode). */
export function gestureAction(modes, el, gesture) {
  const list = specs.get(el)?.[gesture];
  return modes.pick(typeof list === 'function' ? list() : list);
}

/** Tooltip lines for `el` in the current mode: "Click: see the item", "Drag: put it elsewhere". */
export function describeGestures(modes, el) {
  if (!specs.has(el)) return [];
  return Object.keys(GESTURES)
    .map((g) => [g, gestureAction(modes, el, g)])
    .filter(([, action]) => action)
    .map(([g, action]) => t('gestureLine', { gesture: t(GESTURES[g]), action: t(ACTIONS[action].text) }));
}
