import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ColorPicker, randomEntityColor } from './ColorPicker.js';
import { IconButton, SegmentedControl, TextField, Toast } from './controls.js';
import { SecretTap } from './DebugPanel.js';
import { PinDialog, chooseNewPin } from './Keypad.js';
import { Modal } from './Modal.js';

export const PERSON_ICONS = ['person', 'face', 'face_3', 'face_6', 'child_care', 'elderly', 'pets', 'star', 'favorite', 'sports_esports', 'school', 'engineering'];

/** Round avatar of a person: their icon on their color. */
export function avatar(person, size = 'm') {
  const el = h('span', { class: ['avatar', `avatar-${size}`] }, icon(person?.icon || 'person'));
  return paint(el, person?.color || '#757575');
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

/** Full screen "Who are you?": one big tile per person, and "new person". */
export class PersonView extends Component {
  render() {
    const { ctx } = this.props;
    this.grid = h('div', { class: 'person-grid' });
    const logout = this.adopt(new IconButton({ icon: 'logout', variant: 'ghost', size: 'm', label: t('logoutDevice'), captionSide: true, onClick: () => ctx.app.logout() }));
    const logo = h('div', { class: 'person-logo' }, icon('inventory_2'));
    const tap = new SecretTap(logo, { onTrigger: () => ctx.app.openDebug() });
    this.addCleanup(() => tap.destroy());
    const el = h('main', { class: 'person-view' },
      h('div', { class: 'person-card' },
        logo,
        h('h1', { class: 'person-question' }, t('whoAreYou')),
        this.grid,
        h('div', { class: 'person-foot' }, logout)));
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
    const add = h('button', { type: 'button', class: 'person-tile person-add' },
      h('span', { class: 'avatar avatar-xl avatar-add' }, icon('person_add')), h('span', { class: 'person-name' }, t('newPerson')));
    add.addEventListener('click', async () => {
      const created = await new PersonEditor({ ctx, className: 'editor-sheet' }).open();
      if (created) ctx.app.showMain();
    });
    fill(this.grid, ...tiles, add);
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

/** Menu of the current person: switch person, my profile, my PIN, delete my profile, log out the device. */
export class PersonMenu extends Modal {
  static open(ctx) { return new PersonMenu({ ctx, className: 'person-menu-sheet' }).open(); }

  buildContent() {
    const { ctx } = this.props;
    const me = ctx.store.me;
    const row = (ic, text, onClick, cls = '') => {
      const b = h('button', { type: 'button', class: ['menu-row', cls] }, icon(ic), h('span', {}, text), icon('chevron_right', 'menu-chevron'));
      this.listen(b, 'click', async () => { await this.close(null); onClick(); });
      return b;
    };
    return [
      h('div', { class: 'menu-head' }, avatar(me, 'xl'),
        h('div', { class: 'menu-who' }, h('div', { class: 'menu-name' }, me?.name ?? ''),
          h('div', { class: 'menu-sub ui-label' }, icon(me?.has_pin ? 'lock' : 'lock_open'), me?.has_pin ? t('pinProtected') : t('noPin'))),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      h('div', { class: 'menu-rows' },
        row('switch_account', t('switchPerson'), () => ctx.app.switchPerson(), 'menu-main'),
        row('edit', t('myProfile'), () => ctx.app.editMe()),
        row(me?.has_pin ? 'password' : 'lock', me?.has_pin ? t('changePin') : t('setPin'), () => ctx.app.changePin()),
        me?.has_pin ? row('lock_open', t('removePin'), () => ctx.app.removePin()) : null,
        row('person_remove', t('deleteProfile'), () => ctx.app.deleteMe(), 'menu-danger'),
        row('logout', t('logoutDevice'), () => ctx.app.logout(), 'menu-danger')),
    ];
  }
}

/** Ask my current PIN (when I have one). Resolves the PIN, '' when I have none, or null if cancelled. */
export async function askMyPin(ctx, title) {
  const me = ctx.store.me;
  if (!me?.has_pin) return '';
  return PinDialog.ask({ title, head: avatar(me, 'l'), subtitle: t('enterYourPin'), mode: me.pin_mode || 'numeric' });
}

