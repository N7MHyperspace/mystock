import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { PALETTE_KEYS } from '../core/Theme.js';

/** Label of a palette color ("surface" is also a quantity type, so it has its own key). */
const paletteLabel = (key) => (key === 'surface' ? 'paletteSurface' : key);
import { IconButton } from './controls.js';
import { ColorDialog } from './ColorDialog.js';
import { colorDot, FieldSheet, MenuSheet } from './MenuSheet.js';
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

/**
 * Settings of the person: the interface colors and Reset. The settings of the device
 * (animations, blur, on-screen keyboard) are in the app information menu (DebugPanel).
 */
export class SettingsPanel extends MenuSheet {
  head() {
    return this.standardHead(h('div', { class: 'menu-icon' }, icon('settings')), t('settings'));
  }

  rows() {
    const { theme } = this.props;
    return [
      CONFIG.allowPaletteEditing ? {
        icon: 'palette', label: t('uiColors'),
        value: h('span', { class: 'menu-colors' }, PALETTE_KEYS.map((k) => colorDot(theme.palette[k]))),
        onClick: () => this.openColors(),
      } : null,
    ];
  }

  refresh() {
    super.refresh();
    if (!this.versionLine) {
      this.versionLine = h('div', { class: 'version-line selectable' },
        icon('info'), h('span', {}, `MyStock ${formatVersion(APP_VERSION, APP_BUILD)}`));
      this.props.api?.get('/version').then((server) => {
        if (!isMismatch(server)) return;
        this.versionLine.append(icon('sync_problem'), h('span', {}, `server ${formatVersion(server.version, server.build)}`));
        this.versionLine.classList.add('version-warning');
      }).catch(() => {});
    }
    this.body?.appendChild(this.versionLine);
  }

  /** The interface colors: one swatch each (live preview), and Reset. */
  async openColors() {
    const { theme } = this.props;
    await FieldSheet.open({
      title: t('uiColors'),
      className: 'profile-sheet settings-colors-sheet',
      content: (sheet) => {
        const swatches = PALETTE_KEYS.map((key, index) => sheet.adopt(new ColorSwatch({ theme, key, index })));
        const reset = sheet.adopt(new IconButton({
          icon: 'restart_alt', variant: 'secondary', size: 'l', label: t('reset'), captionSide: true,
          onClick: () => { theme.reset(); swatches.forEach((s, i) => animator.play(s.element, 'pulse', { delay: i * 60 })); },
        }));
        return [h('div', { class: 'swatches' }, swatches), h('div', { class: 'settings-reset' }, reset)];
      },
    });
    this.refresh();
  }
}
