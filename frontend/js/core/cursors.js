/**
 * Custom mouse cursors, drawn as SVG in the interface palette (white outline, so they stay visible
 * on any background). Theme.js turns them into CSS variables (--cur-default, --cur-pointer…);
 * each keeps the system cursor as a fallback, and the stylesheets only use the variables.
 * Data URLs are allowed by the Content-Security-Policy (img-src data:).
 */

const OUT = '#ffffff';

const svg = (body, size = 32) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${body}</svg>`;
const url = (body, x, y, fallback) => `url("data:image/svg+xml,${encodeURIComponent(svg(body))}") ${x} ${y}, ${fallback}`;

/** Classic arrow, tip at (3, 2). */
const arrow = (fill) => `<path d="M3 2 L3 24 L8.6 18.6 L12.3 27.2 L16.6 25.4 L12.9 16.9 L20.6 16.9 Z" fill="${fill}" stroke="${OUT}" stroke-width="1.7" stroke-linejoin="round"/>`;

/** Round badge at the bottom right of the arrow, with a white symbol inside. */
const badge = (fill, symbol) => `<circle cx="23" cy="23" r="7.5" fill="${fill}" stroke="${OUT}" stroke-width="1.7"/>${symbol}`;

/** A dot "held" in the hand while dragging, centered (hotspot 16, 16). */
const held = (fill, symbol = '<circle cx="16" cy="16" r="3" fill="#fff"/>') =>
  `<circle cx="16" cy="16" r="10" fill="${fill}" stroke="${OUT}" stroke-width="2.2"/>${symbol}`;

/** White stroke attributes for the symbols drawn inside badges. */
const W = (width = 2) => `stroke="#fff" stroke-width="${width}" stroke-linecap="round" fill="none"`;

/**
 * CSS custom properties for every cursor state, in the given palette colors.
 *   c1 primary (normal), c2 secondary (draggable, drop here, busy), c3 accent (clickable, forbidden)
 */
export function cursorVars({ c1, c2, c3 }) {
  return {
    '--cur-default': url(arrow(c1), 3, 2, 'default'),
    '--cur-pointer': url(arrow(c3), 3, 2, 'pointer'),
    // Draggable: arrow + "move" badge (four arrows).
    '--cur-grab': url(arrow(c1) + badge(c2, `<path d="M23 18.2v9.6M18.2 23h9.6M21.4 19.8L23 18.2l1.6 1.6M21.4 26.2L23 27.8l1.6-1.6M19.8 21.4L18.2 23l1.6 1.6M26.2 21.4L27.8 23l-1.6 1.6" ${W(1.5)} stroke-linejoin="round"/>`), 3, 2, 'grab'),
    // Dragging: the held dot; over a place that accepts it: "+" on the secondary color.
    '--cur-grabbing': url(held(c1), 16, 16, 'grabbing'),
    '--cur-copy': url(held(c2, `<path d="M16 11v10M11 16h10" ${W(2.6)}/>`), 16, 16, 'copy'),
    '--cur-not-allowed': url(arrow(c1) + badge(c3, `<path d="M19.6 26.4l6.8-6.8" ${W()}/>`), 3, 2, 'not-allowed'),
    // Waiting for the server (still usable): arrow + hourglass.
    '--cur-progress': url(arrow(c1) + badge(c2, '<path d="M20 19h6l-3 4 3 4h-6l3-4z" fill="#fff"/>'), 3, 2, 'progress'),
    // Text: I-beam with a white halo.
    '--cur-text': url(
      `<path d="M11.5 5h9M11.5 27h9M16 5v22" stroke="${OUT}" stroke-width="5" stroke-linecap="round" fill="none"/>`
      + `<path d="M11.5 5h9M11.5 27h9M16 5v22" stroke="${c1}" stroke-width="2.2" stroke-linecap="round" fill="none"/>`, 16, 16, 'text'),
    // Zoom on pictures: magnifier with a "+".
    '--cur-zoom-in': url(
      `<path d="M19 19l8 8" stroke="${OUT}" stroke-width="7" stroke-linecap="round"/>`
      + `<path d="M19 19l8 8" stroke="${c1}" stroke-width="4" stroke-linecap="round"/>`
      + `<circle cx="13" cy="13" r="9" fill="${OUT}"/><circle cx="13" cy="13" r="7.5" fill="#fff" stroke="${c1}" stroke-width="2.6"/>`
      + `<path d="M13 9.5v7M9.5 13h7" stroke="${c1}" stroke-width="2.2" stroke-linecap="round"/>`, 13, 13, 'zoom-in'),
  };
}

/** System cursors, used when custom cursors are off. */
export const SYSTEM_CURSORS = {
  '--cur-default': 'default', '--cur-pointer': 'pointer', '--cur-grab': 'grab', '--cur-grabbing': 'grabbing',
  '--cur-copy': 'copy', '--cur-not-allowed': 'not-allowed', '--cur-progress': 'progress', '--cur-text': 'text', '--cur-zoom-in': 'zoom-in',
};
