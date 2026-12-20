import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { fill, h, icon, pickFiles } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ColorPicker, randomEntityColor } from './ColorPicker.js';
import { IconButton, SegmentedControl, TextField, Toast } from './controls.js';
import { takePhoto } from './Camera.js';
import { SecretTap } from './DebugPanel.js';
import { PinDialog, chooseNewPin } from './Keypad.js';
import { ColorDialog } from './ColorDialog.js';
import { Modal } from './Modal.js';

export const PERSON_ICONS = ['person', 'face', 'face_3', 'face_6', 'child_care', 'elderly', 'pets', 'star', 'favorite', 'sports_esports', 'school', 'engineering'];

/** Round avatar of a person: their photo, or their icon on their color. */
export function avatar(person, size = 'm') {
  const el = h('span', { class: ['avatar', `avatar-${size}`] }, icon(person?.icon || 'person'));
  paint(el, person?.color || '#757575');
  if (person?.image) {
    // ?v= the file name: a new photo gets a new URL, the old one stays cached for good.
    const img = h('img', { class: 'avatar-photo', alt: '', draggable: 'false',
      src: `${CONFIG.apiBase}/persons/${person.id}/image?v=${encodeURIComponent(person.image)}` });
    img.addEventListener('error', () => img.remove());   // photo gone: the icon shows again
    el.appendChild(img);
    el.classList.add('has-photo');
  }
  return el;
}

/** Error code of an API error ({code} objects or plain strings). */
export const errCode = (err) => (typeof err.detail === 'object' ? err.detail?.code : err.detail);

/**
 * Ask the PIN of `person` (if any) and select them on this device.
 * Returns true when selected.
 */
export async function selectPerson(ctx, person) {
  const { api } = ctx;
  if (!person.has_pin) {
    await api.post(`/persons/${person.id}/select`, {});
    return true;
  }
  const ok = await PinDialog.ask({
    title: person.name,
    head: avatar(person, 'l'),
    subtitle: t('enterYourPin'),
    mode: person.pin_mode || 'numeric',
    check: async (pin) => {
      try {
        await api.post(`/persons/${person.id}/select`, { pin });
        return null;
      } catch (err) {
        const code = errCode(err);
        if (code === 'wrong_pin') return t('wrongPin', { n: err.detail.tries_left });
        if (code === 'pin_locked') return t('pinLocked', { s: err.detail.retry_after });
        return t('error');
      }
    },
  });
  return Boolean(ok);
}

/** Full screen "Who are you?": one big tile per person, and a small "new person" button below. */
export class PersonView extends Component {
  render() {
    const { ctx } = this.props;
    this.grid = h('div', { class: 'person-grid' });
    // No "log out the device" anywhere in the app: devices are logged out only from the server
    // (server/access-code.sh --remove-device). Adding a person is a small button, the people come first.
    const add = this.adopt(new IconButton({
      icon: 'person_add', variant: 'ghost', size: 'm', label: t('newPerson'), captionSide: true,
      onClick: async () => {
        const created = await new PersonEditor({ ctx, className: 'editor-sheet' }).open();
        if (created) ctx.app.showMain();
      },
    }));
    const logo = h('div', { class: 'person-logo' }, icon('inventory_2'));
    const tap = new SecretTap(logo, { onTrigger: () => ctx.app.openDebug() });
    this.addCleanup(() => tap.destroy());
    const el = h('main', { class: 'person-view' },
      h('div', { class: 'person-card' },
        logo,
        h('h1', { class: 'person-question' }, t('whoAreYou')),
        this.grid,
        h('div', { class: 'person-foot' }, add)));
    this.el = el;
    this.load();
    return el;
  }

  async load() {
    const { ctx } = this.props;
    let persons = [];
    try { persons = await ctx.api.get('/persons'); } catch (err) { ctx.app.showError(err); }
    const tiles = persons.map((p) => {
      const tile = h('button', { type: 'button', class: 'person-tile' },
        avatar(p, 'xl'),
        h('span', { class: 'person-name' }, p.name),
        p.has_pin ? h('span', { class: 'person-lock', 'data-tip': t('pinProtected') }, icon(p.pin_mode === 'alnum' ? 'password' : 'lock')) : null);
      tile.addEventListener('click', async () => {
        animator.play(tile, 'press');
        try {
          if (await selectPerson(ctx, p)) ctx.app.showMain();
        } catch (err) { ctx.app.showError(err); }
      });
      return tile;
    });
    fill(this.grid, ...tiles);
    animator.stagger([...this.grid.children], 'popIn');
  }
}

/** Create a person (name, icon, color, optional PIN) or edit mine (name, icon, color). */
export class PersonEditor extends Modal {
  buildContent() {
    const { person } = this.props;
    this.iconName = person?.icon ?? 'person';
    this.color = person?.color ?? randomEntityColor();
    this.preview = h('span', { class: 'avatar avatar-xl' }, icon(this.iconName));
    this.name = this.adopt(new TextField({ icon: 'badge', label: t('name'), value: person?.name ?? '', maxLength: 60 }));
    this.colorControl = this.adopt(new ColorPicker({ value: this.color, onChange: (v) => { this.color = v; this.paintPreview(); } }));
    this.iconControl = this.adopt(new SegmentedControl({
      className: 'icon-picker', value: this.iconName,
      options: PERSON_ICONS.map((n) => ({ value: n, icon: n, label: n })),
      onChange: (v) => { this.iconName = v; this.paintPreview(); },
    }));
    const label = (ic, key) => h('div', { class: 'section-icon' }, icon(ic), h('span', { class: 'ui-label' }, t(key)));
    const nodes = [
      h('div', { class: 'editor-hero' }, this.preview, h('div', { class: 'editor-fields' }, this.name)),
      label('interests', 'icon'), this.iconControl,
      label('palette', 'color'), this.colorControl,
    ];
    if (!person) {
      // New person: optional private PIN.
      this.pinMode = 'none';
      this.pinControl = this.adopt(new SegmentedControl({
        className: 'segmented-big', value: 'none',
        options: [
          { value: 'none', icon: 'lock_open', label: t('noPin'), caption: t('noPin') },
          { value: 'numeric', icon: 'dialpad', label: t('pinNumeric'), caption: t('pinNumeric') },
          { value: 'alnum', icon: 'keyboard', label: t('pinAlnum'), caption: t('pinAlnum') },
        ],
        onChange: (v) => { this.pinMode = v; },
      }));
      nodes.push(label('lock', 'privatePin'), this.pinControl, h('div', { class: 'hint ui-label' }, t('pinHint')));
    }
    this.saveBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: person ? t('save') : t('create'), onClick: () => this.save() }));
    nodes.push(h('div', { class: 'sheet-actions' },
      this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
      this.saveBtn));
    this.paintPreview();
    return nodes;
  }

  onOpen() { if (!this.props.person) setTimeout(() => this.name.focus(), 50); }

  paintPreview() {
    paint(this.preview, this.color);
    this.preview.firstChild.textContent = this.iconName;
  }

  async save() {
    const { ctx, person } = this.props;
    if (!this.name.value) return this.name.invalid();
    const data = { name: this.name.value, icon: this.iconName, color: this.color };
    if (!person && this.pinMode !== 'none') {
      const chosen = await chooseNewPin({ mode: this.pinMode });
      if (!chosen) return;
      Object.assign(data, { pin: chosen.pin, pin_mode: chosen.mode });
    }
    this.saveBtn.setDisabled(true);
    try {
      const saved = person ? await ctx.api.patch('/persons/me', data) : await ctx.api.post('/persons', data);
      this.close(saved);
      Toast.show('check_circle', { text: t('saved') });
    } catch (err) {
      this.saveBtn.setDisabled(false);
      ctx.app.showError(err);
    }
  }
}

/** A row of a menu sheet: icon, text, optional value on the right (text or element), chevron. */
function menuRow(sheet, ic, text, onClick, { cls = '', value = null } = {}) {
  const b = h('button', { type: 'button', class: ['menu-row', cls] },
    icon(ic), h('span', {}, text), value != null ? h('span', { class: 'menu-value' }, value) : null, icon('chevron_right', 'menu-chevron'));
  sheet.listen(b, 'click', () => onClick(b));
  return b;
}

/** Head of the person sheets: avatar, name, PIN state, close button. */
function menuHead(sheet, me) {
  return h('div', { class: 'menu-head' }, avatar(me, 'xl'),
    h('div', { class: 'menu-who' }, h('div', { class: 'menu-name' }, me?.name ?? ''),
      h('div', { class: 'menu-sub ui-label' }, icon(me?.has_pin ? 'lock' : 'lock_open'), me?.has_pin ? t('pinProtected') : t('noPin'))),
    sheet.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => sheet.close(null) })));
}

/** Menu of the current person (avatar button of the main screen): my profile, settings, switch person. */
export class PersonMenu extends Modal {
  static open(ctx) { return new PersonMenu({ ctx, className: 'person-menu-sheet' }).open(); }

  buildContent() {
    const { ctx } = this.props;
    const go = (fn) => async () => { await this.close(null); fn(); };
    return [
      menuHead(this, ctx.store.me),
      h('div', { class: 'menu-rows' },
        menuRow(this, 'account_circle', t('myProfile'), go(() => ctx.app.editMe()), { cls: 'menu-main' }),
        menuRow(this, 'palette', t('settings'), go(() => ctx.app.openSettings())),
        menuRow(this, 'switch_account', t('switchPerson'), go(() => ctx.app.switchPerson()))),
    ];
  }
}

/**
 * "My profile": one row per thing (name, picture, color, personal code, delete), each opening
 * its own small sheet, so there is never everything at once. The sheet stays open and shows the
 * new values after each change.
 */
export class ProfileMenu extends Modal {
  static open(ctx) { return new ProfileMenu({ ctx, className: 'person-menu-sheet' }).open(); }

  buildContent() {
    this.body = h('div', { class: 'profile-body' });
    this.watch(this.props.ctx.store, 'me', () => this.paint());
    this.paint();
    return [this.body];
  }

  paint() {
    const { ctx } = this.props;
    const me = ctx.store.me;
    if (!me) return;
    const app = ctx.app;
    const swatch = paint(h('span', { class: 'menu-color' }), me.color);
    fill(this.body,
      menuHead(this, me),
      h('div', { class: 'menu-rows' },
        menuRow(this, 'badge', t('name'), () => NameDialog.ask(ctx), { value: me.name }),
        menuRow(this, 'face', t('picture'), () => PictureDialog.ask(ctx), { value: avatar(me, 's') }),
        menuRow(this, 'palette', t('color'), async () => {
          const hex = await ColorDialog.ask({ value: me.color, title: t('color') });
          if (hex && hex !== me.color) await app.updateMe({ color: hex });
        }, { value: swatch }),
        menuRow(this, me.has_pin ? 'lock' : 'lock_open', t('privatePin'), () => PinMenu.ask(ctx), { value: me.has_pin ? t('on') : t('off') }),
        menuRow(this, 'person_remove', t('deleteProfile'), async () => {
          if (await app.deleteMe()) this.close(null);
        }, { cls: 'menu-danger' })));
  }
}

/** Small sheet: my name. */
class NameDialog extends Modal {
  static ask(ctx) { return new NameDialog({ ctx, className: 'profile-sheet' }).open(); }

  buildContent() {
    const me = this.props.ctx.store.me;
    this.name = this.adopt(new TextField({ icon: 'badge', label: t('name'), value: me?.name ?? '', maxLength: 60, onEnter: () => this.save() }));
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, t('name'))),
      this.name,
      h('div', { class: 'sheet-actions' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('save'), onClick: () => this.save() }))),
    ];
  }

  onOpen() { setTimeout(() => this.name.focus(), 50); }

  async save() {
    if (!this.name.value) return this.name.invalid();
    if (this.name.value !== this.props.ctx.store.me?.name && !(await this.props.ctx.app.updateMe({ name: this.name.value }))) return;
    this.close(true);
  }
}

/**
 * Small sheet: my picture. My own photo (camera or image file, cropped square by the server),
 * or one of the icons on my color. Each choice is saved at once; an icon replaces the photo.
 */
class PictureDialog extends Modal {
  static ask(ctx) { return new PictureDialog({ ctx, className: 'profile-sheet' }).open(); }

  buildContent() {
    const { ctx } = this.props;
    const me = ctx.store.me;
    const app = ctx.app;
    const upload = async (file) => { if (file && await app.uploadMyImage(file)) this.close(true); };
    const photoButtons = [
      this.adopt(new IconButton({ icon: 'photo_camera', variant: 'primary', size: 'l', label: t('takePhoto'), captionSide: true,
        onClick: async () => upload(await takePhoto()) })),
      this.adopt(new IconButton({ icon: 'image', variant: 'secondary', size: 'l', label: t('chooseImage'), captionSide: true,
        onClick: async () => { const [file] = await pickFiles(); await upload(file); } })),
      me?.image ? this.adopt(new IconButton({ icon: 'hide_image', variant: 'ghost', size: 'l', label: t('removePhoto'), captionSide: true,
        onClick: async () => { if (await app.removeMyImage()) this.close(true); } })) : null,
    ];
    const picker = this.adopt(new SegmentedControl({
      className: 'icon-picker', value: me?.image ? null : (me?.icon ?? 'person'),
      options: PERSON_ICONS.map((n) => ({ value: n, icon: n, label: n })),
      onChange: async (v) => {
        if (me?.image && !(await app.removeMyImage({ quiet: true }))) return;
        if (await app.updateMe({ icon: v })) this.close(true);
      },
    }));
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, t('picture')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      h('div', { class: 'picture-preview' }, avatar(me, 'xl')),
      h('div', { class: 'picture-actions' }, photoButtons),
      h('div', { class: 'section-icon' }, icon('interests'), h('span', { class: 'ui-label' }, t('orAnIcon'))),
      picker,
    ];
  }
}

/** Small sheet: my personal code (add, or change / remove). */
class PinMenu extends Modal {
  static ask(ctx) { return new PinMenu({ ctx, className: 'profile-sheet' }).open(); }

  buildContent() {
    const { ctx } = this.props;
    const me = ctx.store.me;
    const go = (fn) => async () => { await this.close(null); fn(); };
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, t('privatePin')),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      h('div', { class: 'hint ui-label' }, t('pinHint')),
      h('div', { class: 'menu-rows' },
        menuRow(this, me?.has_pin ? 'password' : 'lock', me?.has_pin ? t('changePin') : t('setPin'), go(() => ctx.app.changePin()), { cls: 'menu-main' }),
        me?.has_pin ? menuRow(this, 'lock_open', t('removePin'), go(() => ctx.app.removePin()), { cls: 'menu-danger' }) : null),
    ];
  }
}

/** Ask my current PIN (when I have one). Resolves the PIN, '' when I have none, or null if cancelled. */
export async function askMyPin(ctx, title) {
  const me = ctx.store.me;
  if (!me?.has_pin) return '';
  return PinDialog.ask({ title, head: avatar(me, 'l'), subtitle: t('enterYourPin'), mode: me.pin_mode || 'numeric' });
}

