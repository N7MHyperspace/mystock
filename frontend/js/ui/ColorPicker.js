import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { paint, parseHex } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ColorDialog } from './ColorDialog.js';

/** A random color from the presets, for new containers and rooms. */
export function randomEntityColor() {
  const list = CONFIG.entityColors;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Free color choice for items, containers and rooms (independent of the UI palette):
 * a grid of preset swatches, "Other…" (the app's color dialog) and optionally "None".
 */
export class ColorPicker extends Component {
  render() {
    const { allowNone = false } = this.props;
    this.value = this.props.value ? this.props.value.toUpperCase() : null;
    this.swatches = new Map();
    const el = h('div', { class: 'color-picker', role: 'radiogroup', 'aria-label': t('color') });

    if (allowNone) {
      const none = h('button', { type: 'button', class: 'color-swatch color-none', role: 'radio', 'aria-label': t('noColor'), 'data-tip': t('noColor') },
        icon('format_color_reset'));
      this.listen(none, 'click', () => this.choose(null, none));
      this.swatches.set(null, none);
      el.appendChild(none);
    }
    for (const hex of CONFIG.entityColors.map((c) => c.toUpperCase())) {
      const sw = paint(h('button', { type: 'button', class: 'color-swatch', role: 'radio', 'aria-label': hex, 'data-tip': hex }, icon('check')), hex);
      this.listen(sw, 'click', () => this.choose(hex, sw));
      this.swatches.set(hex, sw);
      el.appendChild(sw);
    }
    // "Other…": any color, in the app's color dialog.
    this.custom = h('button', { type: 'button', class: 'color-swatch color-custom', 'aria-label': t('customColor'), 'data-tip': t('customColor') }, icon('colorize'));
    this.listen(this.custom, 'click', async () => {
      const hex = await ColorDialog.ask({ value: this.value ?? undefined });
      if (hex) this.choose(hex, this.custom);
    });
    el.appendChild(this.custom);

    this.el = el;
    this.sync();
    return el;
  }

  choose(hex, swatch, animate = true) {
    this.value = hex;
    this.sync();
    if (animate) animator.play(swatch, 'pulse', { duration: 'fast' });
    this.props.onChange?.(hex);
  }

  sync() {
    let matched = false;
    for (const [hex, sw] of this.swatches) {
      const on = hex === this.value;
      matched = matched || on;
      sw.classList.toggle('active', on);
      sw.setAttribute('aria-checked', String(on));
    }
    // A color outside the presets is shown on the "Other…" swatch.
    const custom = !matched && parseHex(this.value);
    this.custom.classList.toggle('active', Boolean(custom));
    if (custom) {
      paint(this.custom, this.value);
      this.custom.firstChild.textContent = 'check';
    } else {
      paint(this.custom, null);
      this.custom.firstChild.textContent = 'colorize';
    }
  }
}

