import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { PALETTE_KEYS } from '../core/Theme.js';

/** Label of a palette color ("surface" is also a quantity type, so it has its own key). */
const paletteLabel = (key) => (key === 'surface' ? 'paletteSurface' : key);
import { IconButton } from './controls.js';
import { osk } from './OnScreenKeyboard.js';
import { ColorDialog } from './ColorDialog.js';
import { Modal } from './Modal.js';
import { APP_BUILD, APP_VERSION } from '../version.js';
import { formatVersion, isMismatch } from './DebugPanel.js';

/** Big round swatch of an interface color; opens the color dialog (live preview of the whole app). */
class ColorSwatch extends Component {
  render() {
    const { theme, key, index } = this.props;
    const button = h('button', { type: 'button', class: `swatch bg-c${index + 1}`, 'aria-label': t(paletteLabel(key)) }, icon('colorize'));
    this.listen(button, 'click', async () => {
      const hex = await ColorDialog.ask({
        value: theme.palette[key], title: t(paletteLabel(key)),
        onInput: (v) => theme.set(key, v),
      });
      if (hex) { theme.set(key, hex); animator.play(this.element, 'pulse'); }
    });
    return h('div', { class: 'swatch-wrap' }, button, h('span', { class: 'ui-label' }, t(paletteLabel(key))));
  }

  sync() {}
}

/** Palette (3 colors), motion on/off, reset to config.js values. */
export class SettingsPanel extends Modal {
  buildContent() {
    const { theme } = this.props;
    this.swatches = PALETTE_KEYS.map((key, index) => this.adopt(new ColorSwatch({ theme, key, index })));
    const motion = this.adopt(new IconButton({
      icon: animator.config.enabled ? 'animation' : 'motion_photos_off',
      variant: 'secondary', size: 'xl', label: t('animations'),
      onClick: (_, btn) => {
        theme.setMotion(!animator.config.enabled);
        btn.setIcon(animator.config.enabled ? 'animation' : 'motion_photos_off');
      },
    }));
    // On-screen keyboard, per device (this tablet / this computer).
    const keyboard = this.adopt(new IconButton({
      icon: osk.enabled ? 'keyboard' : 'keyboard_off',
      variant: 'secondary', size: 'xl', label: t('keyboard'),
      onClick: (_, btn) => {
        osk.setEnabled(!osk.enabled);
        btn.setIcon(osk.enabled ? 'keyboard' : 'keyboard_off');
      },
    }));
    const reset = this.adopt(new IconButton({
      icon: 'restart_alt', variant: 'secondary', size: 'xl', label: t('reset'),
      onClick: () => { theme.reset(); this.swatches.forEach((s) => s.sync()); this.swatches.forEach((s, i) => animator.play(s.element, 'pulse', { delay: i * 60 })); },
    }));
    this.versionLine = h('div', { class: 'version-line selectable' },
      icon('info'), h('span', {}, `MyStock ${formatVersion(APP_VERSION, APP_BUILD)}`));
    this.props.api?.get('/version').then((server) => {
      if (!isMismatch(server)) return;
      this.versionLine.append(icon('sync_problem'), h('span', {}, `server ${formatVersion(server.version, server.build)}`));
      this.versionLine.classList.add('version-warning');
    }).catch(() => {});
    return [
      CONFIG.allowPaletteEditing ? h('div', { class: 'section-icon' }, icon('palette'), h('span', { class: 'ui-label' }, t('uiColors'))) : null,
      CONFIG.allowPaletteEditing ? h('div', { class: 'swatches' }, this.swatches) : null,
      h('div', { class: 'sheet-actions' }, motion, keyboard, CONFIG.allowPaletteEditing ? reset : null,
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('close'), onClick: () => this.close() }))),
      this.versionLine,
    ];
  }
}
