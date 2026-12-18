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

/**
 * Hands, built from rounded shapes: a thick white pass under the colored pass makes one outlined
 * silhouette. Pointing = clickable, open = can be dragged, closed = dragging.
 */
const OPEN_HAND = [
  '<rect x="9.6" y="4.6" width="4" height="14" rx="2"/>',
  '<rect x="14" y="3" width="4" height="15" rx="2"/>',
  '<rect x="18.4" y="4.2" width="4" height="14" rx="2"/>',
  '<rect x="22.8" y="7.4" width="3.6" height="11" rx="1.8"/>',
  '<rect x="9.6" y="13" width="16.8" height="14.4" rx="5.5"/>',
  '<rect x="4.4" y="13.4" width="4" height="10" rx="2" transform="rotate(-38 6.4 18.4)"/>',
];
const CLOSED_HAND = [
  '<rect x="9.4" y="9" width="4.2" height="7.5" rx="2.1"/>',
  '<rect x="13.8" y="8" width="4.2" height="8.5" rx="2.1"/>',
  '<rect x="18.2" y="8.6" width="4.2" height="8" rx="2.1"/>',
  '<rect x="22.6" y="10.4" width="3.8" height="6.6" rx="1.9"/>',
  '<rect x="9.4" y="12.5" width="17" height="14" rx="5.5"/>',
  '<rect x="5.6" y="14.6" width="9" height="4.4" rx="2.2"/>',
];
/** Pointing hand (index finger up): something to click. Hotspot on the fingertip (13, 2). */
const POINTING_HAND = [
  '<rect x="10.8" y="2" width="4.4" height="17" rx="2.2"/>',
  '<rect x="15.4" y="11.2" width="4.2" height="7.4" rx="2.1"/>',
  '<rect x="19.8" y="12.2" width="4.2" height="6.8" rx="2.1"/>',
  '<rect x="24.2" y="13.8" width="3.8" height="5.6" rx="1.9"/>',
  '<rect x="10.8" y="14.4" width="17.2" height="13.4" rx="5.5"/>',
  '<rect x="5.4" y="15.4" width="4.2" height="9.4" rx="2.1" transform="rotate(-36 7.5 20.1)"/>',
];
const SEP_POINT = '<path d="M15.4 13.4v3.4M19.8 14v2.8M24.2 15.4v2.4" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".55"/>';
const SEP_OPEN = '<path d="M13.8 13.5v3M18.2 13.5v3M22.6 13.5v3" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".55"/>';
const SEP_CLOSED = '<path d="M13.7 10.2v4.6M18.1 9.6v5.2M22.5 11v4" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".55"/>';
const hand = (shapes, fill, separators) =>
  shapes.map((x) => x.replace('/>', ` fill="${OUT}" stroke="${OUT}" stroke-width="3.2" stroke-linejoin="round"/>`)).join('')
  + shapes.map((x) => x.replace('/>', ` fill="${fill}"/>`)).join('') + separators;

/** White stroke attributes for the symbols drawn inside badges. */
const W = (width = 2) => `stroke="#fff" stroke-width="${width}" stroke-linecap="round" fill="none"`;

/**
 * CSS custom properties for every cursor state, in the given palette colors.
 *   c1 primary (arrow, hands), c2 secondary (drop here, busy), c3 accent (forbidden)
 */
export function cursorVars({ c1, c2, c3 }) {
  return {
    '--cur-default': url(arrow(c1), 3, 2, 'default'),
    '--cur-pointer': url(hand(POINTING_HAND, c1, SEP_POINT), 13, 2, 'pointer'),
    // Draggable: open hand. Dragging: closed hand, in the secondary color over a place that accepts it.
    '--cur-grab': url(hand(OPEN_HAND, c1, SEP_OPEN), 16, 12, 'grab'),
    '--cur-grabbing': url(hand(CLOSED_HAND, c1, SEP_CLOSED), 16, 14, 'grabbing'),
    '--cur-copy': url(hand(CLOSED_HAND, c2, SEP_CLOSED), 16, 14, 'copy'),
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
