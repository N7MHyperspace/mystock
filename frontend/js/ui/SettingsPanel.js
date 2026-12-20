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
import { colorDot, FieldSheet, MenuSheet, SubMenu } from './MenuSheet.js';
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
 * Settings menu (device and person): one row per group, so nothing shows all at once.
 *  - Colors: the interface colors (per person) and Reset.
 *  - Graphics: animations and the blurred background of popups (per device: a slow tablet
 *    can turn them off).
 *  - On-screen keyboard (per device).
 */
export class SettingsPanel extends MenuSheet {
  head() {
    return this.standardHead(h('div', { class: 'menu-icon' }, icon('settings')), t('settings'));
  }

  rows() {
    const { theme } = this.props;
    const onOff = (on) => t(on ? 'stateOn' : 'stateOff');
    return [
      CONFIG.allowPaletteEditing ? {
        icon: 'palette', label: t('uiColors'),
        value: h('span', { class: 'menu-colors' }, PALETTE_KEYS.map((k) => colorDot(theme.palette[k]))),
        onClick: () => this.openColors(),
      } : null,
      {
        icon: 'auto_awesome', label: t('graphics'),
        value: `${t('animations')} ${onOff(animator.config.enabled)} · ${t('blur')} ${onOff(theme.blur)}`,
        onClick: () => this.openGraphics(),
      },
      {
        icon: osk.enabled ? 'keyboard' : 'keyboard_off', label: t('keyboard'), value: onOff(osk.enabled),
        onClick: () => { osk.setEnabled(!osk.enabled); this.refresh(); },
      },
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

  /** Graphics: animations and blur, each a row that switches it on / off. */
  async openGraphics() {
    const { theme } = this.props;
    const onOff = (on) => t(on ? 'stateOn' : 'stateOff');
    const sub = new SubMenu({
      className: 'person-menu-sheet', title: t('graphics'),
      rows: () => [
        { icon: animator.config.enabled ? 'animation' : 'motion_photos_off', label: t('animations'), value: onOff(animator.config.enabled),
          onClick: () => { theme.setMotion(!animator.config.enabled); sub.refresh(); } },
        { icon: theme.blur ? 'blur_on' : 'blur_off', label: t('blur'), value: onOff(theme.blur),
          onClick: () => { theme.setBlur(!theme.blur); sub.refresh(); } },
      ],
    });
    await sub.open();
    this.refresh();
  }
}
