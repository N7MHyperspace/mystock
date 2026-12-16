import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { PALETTE_KEYS } from '../core/Theme.js';
import { IconButton } from './controls.js';
import { Modal } from './Modal.js';

/** Big round swatch wrapping a native color picker. */
class ColorSwatch extends Component {
  render() {
    const { theme, key, index } = this.props;
    this.input = h('input', { type: 'color', class: 'swatch-input', 'aria-label': key });
    this.input.value = theme.palette[key];
    this.listen(this.input, 'input', () => theme.set(key, this.input.value));
    this.listen(this.input, 'change', () => animator.play(this.element, 'pulse'));
    return h('label', { class: `swatch bg-c${index + 1}` }, this.input, icon('colorize'));
  }

  sync() {
    this.input.value = this.props.theme.palette[this.props.key];
  }
}

/** Palette (3 colors), motion on/off, reset to config.js values. */
export class SettingsPanel extends Modal {
  buildContent() {
    const { theme } = this.props;
    this.swatches = PALETTE_KEYS.map((key, index) => this.adopt(new ColorSwatch({ theme, key, index })));
    const motion = this.adopt(new IconButton({
      icon: animator.config.enabled ? 'animation' : 'motion_photos_off',
      variant: 'secondary', size: 'xl', label: 'animations',
      onClick: (_, btn) => {
        theme.setMotion(!animator.config.enabled);
        btn.setIcon(animator.config.enabled ? 'animation' : 'motion_photos_off');
      },
    }));
    const reset = this.adopt(new IconButton({
      icon: 'restart_alt', variant: 'secondary', size: 'xl', label: 'reset colors',
      onClick: () => { theme.reset(); this.swatches.forEach((s) => s.sync()); this.swatches.forEach((s, i) => animator.play(s.element, 'pulse', { delay: i * 60 })); },
    }));
    return [
      CONFIG.allowPaletteEditing ? h('div', { class: 'swatches' }, this.swatches) : null,
      h('div', { class: 'sheet-actions' }, motion, CONFIG.allowPaletteEditing ? reset : null,
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: 'close', onClick: () => this.close() }))),
    ];
  }
}
