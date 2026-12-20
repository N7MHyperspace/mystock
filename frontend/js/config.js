/**
 * MyStock web client configuration.
 * Edit this file to change the palette, the API location or the animation feel.
 */
export const CONFIG = Object.freeze({
  /** Where the FastAPI server is reachable. '/api' when nginx proxies it on the same host. */
  apiBase: '/api',

  /** Interface language: 'auto' (browser language), 'fr' or 'en'. */
  language: 'auto',

  /** Default display of the items: 'large' | 'normal' | 'compact' | 'list' (each device remembers its choice). */
  itemView: 'normal',

  /** Show a word next to every icon. false = icons only. */
  showLabels: true,

  /**
   * The interface palette: 4 colors, and only these, for buttons, bars and panels.
   *  primary   – bars, main buttons, text tint
   *  secondary – tints, page background, secondary buttons
   *  accent    – highlights, drop targets, destructive actions
   *  surface   – background of the graphic elements (cards, panels, sheets), so they stand out
   * Items, containers and rooms have their own free colors (entityColors below).
   */
  palette: {
    primary: '#264653',
    secondary: '#2A9D8F',
    accent: '#E76F51',
    surface: '#FFFFFF',
  },

  /** Tooltips: how long (ms) the mouse must rest on something before its tooltip shows. */
  tooltipDelay: 450,

  /** Mouse cursors drawn in the palette colors (false = the system cursors). */
  customCursors: true,

  /**
   * The app's own on-screen keyboard (big keys) instead of the phone/tablet keyboard.
   * 'auto' = on for touch screens without a mouse; true / false = always / never.
   * Each device can change it in the settings panel.
   */
  onScreenKeyboard: 'auto',

  /** Version of the user notice: raise it to show the notice again to every browser. */
  userNoticeVersion: 4,

  /** Holding a dragged item over a room tab this long (ms) opens the room. */
  dragOpenRoomDelay: 700,

  /** The dragged item always looks the same, whatever the display: this card style, this wide (px). */
  dragGhostView: 'compact',

  /** Icon of the tag on items stored nowhere (not in the house yet). */
  unplacedIcon: 'move_to_inbox',
  dragGhostWidth: 120,

  /** Quantity type preselected for a new item: 'unique', 'count', 'weight', 'length', 'volume' or 'surface'. */
  defaultQuantityType: 'unique',

  /** Start in Everyday mode on devices that never chose a mode (false = Setup). One tap switches. */
  readOnlyByDefault: true,

  /** Icons of the two modes: Everyday (readOnly) and Setup. */
  modeIcons: { everyday: 'front_hand', setup: 'construction' },

  /** New items and containers are private (only their owner sees them) instead of public. */
  defaultPrivate: false,

  /** Colors offered for items, containers and rooms (any other color can be picked too). */
  entityColors: [
    '#E53935', '#D81B60', '#8E24AA', '#5E35B1', '#3949AB', '#1E88E5',
    '#039BE5', '#00ACC1', '#00897B', '#43A047', '#7CB342', '#C0CA33',
    '#FDD835', '#FFB300', '#FB8C00', '#F4511E', '#6D4C41', '#757575',
    '#546E7A', '#264653', '#2A9D8F', '#E9C46A', '#F4A261', '#E76F51',
  ],

  /** Let users override the palette from the settings panel (stored in the browser). */
  allowPaletteEditing: true,

  /** Global animation system settings (see js/core/Animator.js). */
  animation: {
    enabled: true,
    durations: { fast: 140, normal: 260, slow: 420 },
    easings: {
      standard: 'cubic-bezier(.2, .8, .2, 1)',
      spring: 'cubic-bezier(.34, 1.56, .64, 1)',
      exit: 'cubic-bezier(.4, 0, 1, 1)',
    },
    stagger: 22,
  },

  /** Drag and drop. On touch screens, hold an element briefly to pick it up. */
  drag: {
    mouseThreshold: 6,
    touchHoldMs: 260,
  },

  /** Icons offered for containers (Google Material Symbols names). */
  containerIcons: [
    'inventory_2', 'package_2', 'shelves', 'kitchen', 'garage', 'warehouse',
    'archive', 'inbox', 'folder', 'work', 'backpack', 'luggage',
    'shopping_basket', 'home_repair_service', 'construction', 'handyman', 'checkroom', 'restaurant',
    'science', 'pets', 'sports_esports', 'desk', 'bed', 'chair',
  ],

  /** Icons offered for rooms. */
  roomIcons: [
    'living', 'kitchen', 'bed', 'bathtub', 'garage', 'desk',
    'weekend', 'chair', 'local_laundry_service', 'child_care', 'stairs', 'roofing',
    'yard', 'deck', 'warehouse', 'store', 'cottage', 'door_front',
  ],

  /** Icon shown for each quantity type. */
  quantityIcons: { unique: 'looks_one', count: 'tag', weight: 'scale', length: 'straighten', volume: 'water_drop', surface: 'square_foot' },
});
