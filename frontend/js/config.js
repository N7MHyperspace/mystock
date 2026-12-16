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
   * The 3-color palette. Every color on the page is derived from these three.
   *  primary   – bars, main buttons, text tint
   *  secondary – surfaces, backgrounds, secondary buttons
   *  accent    – highlights, drop targets, destructive actions
   */
  palette: {
    primary: '#264653',
    secondary: '#2A9D8F',
    accent: '#E76F51',
  },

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
  quantityIcons: { count: 'tag', weight: 'scale', length: 'straighten' },
});
