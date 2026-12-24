import { CONFIG } from '../config.js';
import { animator } from '../core/Animator.js';
import { paint } from '../core/colors.js';
import { Component } from '../core/Component.js';
import { fill, h, icon, pickFiles } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { randomEntityColor } from './ColorPicker.js';
import { IconButton, SegmentedControl, TextField } from './controls.js';
import { takePhoto } from './Camera.js';
import { SecretTap } from './DebugPanel.js';
import { PinDialog } from './Keypad.js';
import { FieldSheet, MenuSheet, colorDot, editColorDirect, editText, menuRow } from './MenuSheet.js';
import { Modal } from './Modal.js';
import { clusters, openPeopleLayout } from './PeopleLayout.js';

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
      onClick: () => createPersonQuick(ctx),
    }));
    const logo = h('div', { class: 'person-logo' }, icon('inventory_2'));
    const tap = new SecretTap(logo, { onTrigger: () => ctx.app.openDebug() });
    this.addCleanup(() => tap.destroy());
    // Hidden: 5 taps on the question arrange the people (groups, links between two people).
    const question = h('h1', { class: 'person-question' }, t('whoAreYou'));
    const layoutTap = new SecretTap(question, { onTrigger: () => openPeopleLayout(ctx, () => this.load({ quiet: true })) });
    this.addCleanup(() => layoutTap.destroy());
    const el = h('main', { class: 'person-view' },
      h('div', { class: 'person-card' },
        logo,
        question,
        this.grid,
        h('div', { class: 'person-foot' }, add)));
    this.el = el;
    this.load();
    return el;
  }

  /**
   * The people: under their group's heading (groups in their order, then the people in none),
   * linked people side by side with the link's icon between them. quiet: no pop-in (repaint).
   */
  async load({ quiet = false } = {}) {
    const { ctx } = this.props;
    let persons = [];
    let layout = { groups: [], links: [] };
    try {
      [persons, layout] = await Promise.all([
        ctx.api.get('/persons'),
        ctx.api.get('/person-layout').catch(() => layout),   // only looks: never block choosing
      ]);
    } catch (err) { ctx.app.showError(err); }
    if (this._destroyed) return;
    const known = new Set(layout.groups.map((g) => g.id));
    const sections = [
      ...layout.groups.map((g) => ({ group: g, people: persons.filter((p) => p.group_id === g.id) })),
      { group: null, people: persons.filter((p) => !known.has(p.group_id)) },
    ].filter((s) => s.people.length);
    const headed = sections.some((s) => s.group);
    // A group's heading (title and line) can be hidden; "Others" has one only if a group shows its own.
    const anyHead = sections.some((s) => s.group?.show_head !== false && s.group);
    const nodes = sections.map((s) => {
      const { groups, iconBetween } = clusters(s.people, layout.links);
      const items = groups.map((chain) => {
        if (chain.length === 1) return this.tile(chain[0]);
        const parts = [];
        chain.forEach((p, i) => {
          if (i) {
            const ic = iconBetween(chain[i - 1], p);
            parts.push(h('span', { class: ['person-link', !ic && 'person-link-none'] }, ic ? icon(ic) : null));
          }
          parts.push(this.tile(p));
        });
        return h('div', { class: 'person-cluster' }, parts);
      });
      if (!headed) return items;
      const showHead = s.group ? s.group.show_head !== false : anyHead;
      return h('section', { class: ['person-section', !showHead && 'person-section-bare'] },
        showHead ? h('div', { class: 'person-section-head' }, icon(s.group?.icon ?? 'person'), h('span', {}, s.group?.name ?? t('otherPeople'))) : null,
        h('div', { class: 'person-section-tiles' }, items));
    }).flat();
    fill(this.grid, ...nodes);
    // Many people: smaller tiles, so more fit before the list scrolls.
    this.grid.classList.toggle('person-grid-many', persons.length > 6);
    this.grid.classList.toggle('person-grid-lots', persons.length > 15);
    this.grid.classList.toggle('person-grid-headed', headed);
    // Only the first ones pop in: dozens of animations are too much for a weak tablet.
    if (!quiet) animator.stagger([...this.grid.querySelectorAll('.person-tile')].slice(0, 12), 'popIn');
  }

  /** One person's tile: a tap chooses them (PIN asked when they have one). */
  tile(p) {
    const { ctx } = this.props;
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
  }
}

/** Head of the person sheets: avatar, name, PIN state, close button. */
function personHead(sheet, me) {
  return sheet.standardHead(avatar(me, 'xl'), me?.name,
    [icon(me?.has_pin ? 'lock' : 'lock_open'), me?.has_pin ? t('pinProtected') : t('noPin')]);
}

/** Menu of the current person (avatar button of the main screen): my profile, settings, switch person. */
export class PersonMenu extends MenuSheet {
  static open(ctx) { return new PersonMenu({ ctx, className: 'person-menu-sheet' }).open(); }

  head() { return personHead(this, this.props.ctx.store.me); }

  rows() {
    const { app } = this.props.ctx;
    const go = (fn) => async () => { await this.close(null); fn(); };
    return [
      { icon: 'account_circle', label: t('myProfile'), onClick: go(() => app.editMe()), cls: 'menu-main' },
      // Only the person's colors are there now (the device's settings are in the app information).
      { icon: 'palette', label: t('settings'), hidden: !CONFIG.allowPaletteEditing, onClick: go(() => app.openSettings()) },
      { icon: 'switch_account', label: t('switchPerson'), onClick: go(() => app.switchPerson()) },
    ];
  }
}

/**
 * "My profile": one row per thing (name, picture, color, personal code, delete), each opening
 * its own small sheet, so there is never everything at once. Values repaint after each change.
 */
export class ProfileMenu extends MenuSheet {
  static open(ctx) { return new ProfileMenu({ ctx, className: 'person-menu-sheet' }).open(); }

  watches() { return [[this.props.ctx.store, 'me']]; }
  alive() { return Boolean(this.props.ctx.store.me); }
  head() { return personHead(this, this.props.ctx.store.me); }

  rows() {
    const { ctx } = this.props;
    const { app } = ctx;
    const me = ctx.store.me;
    return [
      { icon: 'badge', label: t('name'), value: me.name,
        onClick: () => editText(ctx, { title: t('name'), icon: 'badge', value: me.name, maxLength: 60, required: true, save: (name) => app.updateMe({ name }) }) },
      { icon: 'face', label: t('picture'), value: avatar(me, 's'), onClick: () => PictureDialog.ask(ctx) },
      { icon: 'palette', label: t('color'), value: colorDot(me.color),
        onClick: () => editColorDirect(ctx, { value: me.color, save: (color) => app.updateMe({ color }) }) },
      { icon: me.has_pin ? 'lock' : 'lock_open', label: t('privatePin'), value: me.has_pin ? t('on') : t('off'), onClick: () => pinSheet(ctx) },
      { icon: 'person_remove', label: t('deleteProfile'), cls: 'menu-danger', onClick: async () => { if (await app.deleteMe()) this.close(null); } },
    ];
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
function pinSheet(ctx) {
  const me = ctx.store.me;
  const { app } = ctx;
  return FieldSheet.open({
    title: t('privatePin'),
    content: (sheet) => {
      const go = (fn) => async () => { await sheet.close(null); fn(); };
      return [
        h('div', { class: 'hint ui-label' }, t('pinHint')),
        h('div', { class: 'menu-rows' },
          menuRow(sheet, { icon: me?.has_pin ? 'password' : 'lock', label: me?.has_pin ? t('changePin') : t('setPin'), onClick: go(() => app.changePin()), cls: 'menu-main' }),
          me?.has_pin ? menuRow(sheet, { icon: 'lock_open', label: t('removePin'), onClick: go(() => app.removePin()), cls: 'menu-danger' }) : null),
      ];
    },
  });
}

/** Ask my current PIN (when I have one). Resolves the PIN, '' when I have none, or null if cancelled. */
export async function askMyPin(ctx, title) {
  const me = ctx.store.me;
  if (!me?.has_pin) return '';
  return PinDialog.ask({ title, head: avatar(me, 'l'), subtitle: t('enterYourPin'), mode: me.pin_mode || 'numeric' });
}


/**
 * New person, quickly: a name (with an icon and a color picked at random), then the main
 * screen opens with "My profile" on top, for the picture, color and personal code.
 */
export async function createPersonQuick(ctx) {
  let field;
  let created = null;
  const ok = await FieldSheet.open({
    title: t('newPerson'), saveIcon: 'person_add', saveLabel: t('create'),
    content: (sheet) => {
      field = sheet.adopt(new TextField({ icon: 'badge', label: t('name'), maxLength: 60, onEnter: () => sheet.save() }));
      return [field, h('div', { class: 'hint ui-label' }, t('newPersonHint'))];
    },
    focus: () => field,
    onSave: async () => {
      if (!field.value) { field.invalid(); return false; }
      try {
        created = await ctx.api.post('/persons', {
          name: field.value, icon: PERSON_ICONS[Math.floor(Math.random() * PERSON_ICONS.length)], color: randomEntityColor(),
        });
      } catch (err) {
        ctx.app.showError(err);
        return false;
      }
      return true;
    },
  });
  if (!ok || !created) return;
  await ctx.app.showMain();
  if (ctx.store.me) ProfileMenu.open(ctx);
}
