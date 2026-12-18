/**
 * Tiny element factory used by every component.
 *   h('button', { class: 'btn', on: { click }, dataset: { id: 1 } }, icon('add'))
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    switch (key) {
      case 'class':
        el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
        break;
      case 'style':
        // CSSOM, not the style attribute: allowed by the Content-Security-Policy (style-src 'self').
        if (typeof value === 'object') Object.assign(el.style, value); else el.style.cssText = value;
        break;
      case 'on':
        for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
        break;
      case 'dataset':
        Object.assign(el.dataset, value);
        break;
      case 'props':
        Object.assign(el, value);
        break;
      default:
        el.setAttribute(key, value === true ? '' : value);
    }
  }
  append(el, children);
  return el;
}

/**
 * Replace the children of an element. Unlike the native replaceChildren(), null / undefined /
 * false are skipped (the native one would insert the text "null"), arrays are flattened and
 * components are accepted.
 */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) el.appendChild(child);
    else if (child?.element instanceof Node) el.appendChild(child.element);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

/** A Google Material Symbols icon. */
export function icon(name, extraClass = '') {
  return h('span', { class: ['icon', extraClass], 'aria-hidden': 'true' }, name);
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Ask the user for image files using a hidden file input. */
export function pickFiles({ multiple = false, accept = 'image/*', capture = null } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, ...(multiple ? { multiple: true } : {}), ...(capture ? { capture } : {}), style: { display: 'none' } });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); }, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/** Format a quantity: counts as integers, weights/lengths with up to 3 decimals. */
export function formatQty(value, type) {
  const n = Number(value) || 0;
  if (type === 'count') return String(Math.round(n));
  return String(Math.round(n * 1000) / 1000);
}

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}
