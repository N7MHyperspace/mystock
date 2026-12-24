import { animator } from '../core/Animator.js';
import { h, icon, fill } from '../core/dom.js';
import { paint } from '../core/colors.js';
import { t } from '../core/i18n.js';
import { ChoicePicker, POPOVER_MAX } from './ChoicePicker.js';
import { ColorDialog } from './ColorDialog.js';
import { ColorPicker } from './ColorPicker.js';
import { IconButton, SegmentedControl, TextField, Toast } from './controls.js';
import { ImageDrop } from './ImageDrop.js';
import { Modal } from './Modal.js';

/**
 * Menus made of small sheets, so a form never shows everything at once.
 *
 *   MenuSheet   the main sheet: a head (picture, name…), one row per thing (icon, label,
 *               current value, chevron) and actions at the bottom. Subclasses implement
 *               head(), rows(), actions() and watches(); the sheet repaints by itself when
 *               a watched store event fires, so the values are always up to date.
 *   SubMenu     a menu inside a menu (a group of rows), with a back button: SubMenu.open({
 *               title, rows: () => […], watches, alive }).
 *   FieldSheet  a small sheet opened from a row: a title, any content, and either
 *               Cancel / Save (onSave) or a single Done button (content that saves live).
 *   edit*()     ready-made small sheets: text, choice, icon, color, picture. Each calls
 *               save(value) and resolves true once saved.
 *
 * Used by "My profile" (PersonView.js) and the item / container / room menus.
 */
export class MenuSheet extends Modal {
  buildContent() {
    this.body = h('div', { class: 'menu-body' });
    // sideActions: the actions get their own space beside the sheet (Modal aside).
    if (this.props.sideActions) this.aside = h('div', {});
    this._painted = [];
    for (const [emitter, events] of this.watches()) {
      for (const evt of [].concat(events)) this.watch(emitter, evt, () => this.refresh());
    }
    this.refresh();
    return [this.body];
  }

  /** [[emitter, event or events], …] that make the sheet repaint. */
  watches() { return []; }
  /** Node at the top (use this.part() for components). */
  head() { return null; }
  /** Rows: { icon, label, value, onClick, cls, hidden } (null / hidden ones are skipped). */
  rows() { return []; }
  /** Nodes under the rows (buttons). */
  actions() { return []; }
  /** False when the thing edited is gone (deleted, made invisible): the sheet closes. */
  alive() { return true; }

  /** A component owned by the current painting (destroyed at the next repaint). */
  part(component) {
    this._painted.push(this.adopt(component));
    return component;
  }

  refresh() {
    if (this._closing) return;
    if (!this.alive()) { this.close(null); return; }
    for (const c of this._painted.splice(0)) this.release(c);
    const rows = this.rows().filter((r) => r && !r.hidden).map((r) => menuRow(this, r));
    const actions = this.actions().filter(Boolean);
    if (this.aside) {
      fill(this.body, this.head(), h('div', { class: 'menu-rows' }, rows));
      fill(this.aside, actions);
      this.aside.hidden = actions.length === 0;
    } else {
      fill(this.body,
        this.head(),
        h('div', { class: 'menu-rows' }, rows),
        actions.length ? h('div', { class: 'sheet-actions' }, actions) : null);
    }
  }

  /** Standard head: picture, title, subtitle, close button. */
  standardHead(picture, title, subtitle = null) {
    return h('div', { class: 'menu-head' }, picture,
      h('div', { class: 'menu-who' }, h('div', { class: 'menu-name' }, title ?? ''),
        subtitle ? h('div', { class: 'menu-sub ui-label' }, subtitle) : null),
      this.part(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) })));
  }

  /** Action button for actions(): big and round under the rows, a labelled pill beside the sheet. */
  action(iconName, label, onClick, variant = 'secondary') {
    return this.part(this.props.sideActions
      ? new IconButton({ icon: iconName, variant, size: 'l', label, captionSide: true, onClick })
      : new IconButton({ icon: iconName, variant, size: 'xl', label, onClick }));
  }
}

/** A group of rows opened from a menu row; repaints and closes with the same rules as its parent. */
export class SubMenu extends MenuSheet {
  static open(props) {
    return new SubMenu({ className: 'person-menu-sheet', ...props }).open();
  }

  watches() { return this.props.watches ?? []; }
  alive() { return this.props.alive ? this.props.alive() : true; }
  rows() { return this.props.rows(); }

  head() {
    return h('div', { class: 'menu-head submenu-head' },
      this.part(new IconButton({ icon: 'arrow_back', variant: 'ghost', size: 'l', label: t('back'), onClick: () => this.close(null) })),
      h('div', { class: 'menu-who' }, h('div', { class: 'menu-name' }, this.props.title)));
  }
}

/**
 * One row of a menu: icon, text, optional value (text or element) on the right, chevron.
 * toggle (true / false / 'mixed'): an on / off switch instead of the value and chevron; a tap
 * on the row flips it (onClick does the change).
 */
export function menuRow(owner, { icon: ic, label, value = null, onClick, cls = '', toggle }) {
  if (toggle !== undefined) {
    const on = toggle === true;
    const b = h('button', { type: 'button', class: ['menu-row', 'menu-toggle', cls], role: 'switch',
      'aria-checked': toggle === 'mixed' ? 'mixed' : String(on) },
      icon(ic), h('span', {}, label),
      h('span', { class: ['toggle-switch', on && 'on', toggle === 'mixed' && 'mixed'] }, h('span', { class: 'toggle-knob' })));
    owner.listen(b, 'click', () => onClick?.(b));
    return b;
  }
  const b = h('button', { type: 'button', class: ['menu-row', cls] },
    icon(ic), h('span', {}, label),
    value != null && value !== '' ? h('span', { class: 'menu-value' }, value) : null,
    icon('chevron_right', 'menu-chevron'));
  owner.listen(b, 'click', () => onClick?.(b));
  return b;
}

/** Short text for a row value: first line, cut. */
export function shortText(text, max = 28) {
  const line = String(text ?? '').split('\n')[0].trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** A round color dot for a row value (dashed when no color). */
export function colorDot(hex) {
  return paint(h('span', { class: ['menu-color', !hex && 'menu-color-none'] }), hex);
}

/**
 * Small sheet. FieldSheet.open({ title, content: (sheet) => nodes, onSave, focus }) (focus: a component, or a function returning one).
 * With onSave: Cancel / Save; onSave() returning false keeps the sheet open (invalid, error).
 * Without: a single Done button, for content that saves by itself.
 * bare: no title, and Close instead of Done, the content's own buttons beside it: for a sheet
 * that is only a button or two (owner: Give / Close).
 */
export class FieldSheet extends Modal {
  static open(props) {
    return new FieldSheet({ className: 'profile-sheet', ...props }).open();
  }

  buildContent() {
    const { title, content, onSave, bare } = this.props;
    const nodes = [].concat(content(this) ?? []);
    if (bare) {
      const close = this.adopt(new IconButton({ icon: 'close', variant: 'secondary', size: 'l', label: t('close'), captionSide: true, onClick: () => this.close(true) }));
      return [h('div', { class: 'sheet-actions bare-actions' }, ...nodes, close)];
    }
    const actions = onSave
      ? [this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'xl', label: t('cancel'), onClick: () => this.close(null) })),
        this.saveBtn = this.adopt(new IconButton({ icon: this.props.saveIcon ?? 'check', variant: 'primary', size: 'xl', label: this.props.saveLabel ?? t('save'), onClick: () => this.save() }))]
      : [this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('done'), onClick: () => this.close(true) }))];
    return [
      h('div', { class: 'pin-head' }, h('div', { class: 'pin-title' }, title),
        onSave ? null : this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(true) }))),
      ...nodes,
      h('div', { class: 'sheet-actions' }, actions),
    ];
  }

  onOpen() {
    const { focus } = this.props;
    const target = typeof focus === 'function' ? focus() : focus;
    if (target) setTimeout(() => target.focus(), 50);
  }

  async save() {
    if (this.saving) return;
    this.saving = true;
    this.saveBtn.setDisabled(true);
    let ok = false;
    try { ok = (await this.props.onSave(this)) !== false; } finally {
      this.saving = false;
      if (!this._closing) this.saveBtn.setDisabled(false);
    }
    if (ok) this.close(true);
  }
}

/** Run a save; shows "Saved" or the error. Resolves true when saved. */
export async function saving(ctx, promise) {
  try {
    await promise;
    Toast.show('check_circle', { text: t('saved') });
    return true;
  } catch (err) {
    ctx.app.showError(err);
    return false;
  }
}

/**
 * Text (one line or multi-line). required: refuses an empty text.
 * Multi-line text gets a real editor: the sheet takes all the height above the keyboard
 * (or the window) and the text box fills it, with ruled lines, and scrolls inside.
 */
export function editText(ctx, { title, icon: ic = 'edit', value = '', multiline = false, maxLength = 200, required = false, className = '', save }) {
  let field;
  return FieldSheet.open({
    title,
    className: multiline ? 'text-sheet' : 'profile-sheet',
    content: (sheet) => {
      field = sheet.adopt(new TextField({
        icon: multiline ? null : ic, label: title, value: value ?? '', multiline, maxLength,
        className: [className, multiline && 'text-editor'].filter(Boolean).join(' '),
        grow: multiline ? false : undefined, onEnter: () => sheet.save(),
      }));
      return [field];
    },
    focus: () => field,
    onSave: async () => {
      const v = field.value;
      if (required && !v) { field.invalid(); return false; }
      if (v === (value ?? '')) return true;
      return save(v, field);
    },
  });
}

/** One choice among options ({ value, icon, label }): a tap saves. */
export async function editChoice(ctx, { title, options, value, className = 'segmented-big', anchor = null, save }) {
  // Few options and the row they are for: a list right over the row (ChoicePopover).
  if (anchor && options.length <= POPOVER_MAX) {
    const v = await ChoicePicker.ask({ anchor, value, groups: [{ choices: options.map((o) => ({ value: o.value, icon: o.icon, name: o.label })) }] });
    return v === undefined ? false : save(v);
  }
  return FieldSheet.open({
    title,
    content: (sheet) => [sheet.adopt(new SegmentedControl({
      className, value,
      options: options.map((o) => ({ caption: o.label, ...o })),
      onChange: async (v) => { if (await save(v)) sheet.close(true); },
    }))],
  });
}

/** An icon among names, on a color: a tap saves. */
export function editIcon(ctx, { title = t('icon'), icons, value, save }) {
  return editChoice(ctx, { title, value, className: 'icon-picker', options: icons.map((n) => ({ value: n, icon: n, label: n, caption: undefined })), save });
}

/** A free color (presets, "Other…" = color dialog, optionally "None"): a tap saves. */
export function editColor(ctx, { title = t('color'), value, allowNone = false, save }) {
  return FieldSheet.open({
    title,
    content: (sheet) => [sheet.adopt(new ColorPicker({
      value, allowNone,
      onChange: async (v) => { if (await save(v)) sheet.close(true); },
    }))],
  });
}

/** Same as editColor, straight to the color dialog (no presets sheet in between). */
export async function editColorDirect(ctx, { title = t('color'), value, save }) {
  const hex = await ColorDialog.ask({ value, title });
  return hex && hex !== value ? save(hex) : false;
}

/** A picture: camera, file, drop; remove. Each change saves at once. */
export function editImage(ctx, { title = t('photo'), src, shape = 'square', emptyIcon = 'add_photo_alternate', upload, remove }) {
  return FieldSheet.open({
    title,
    content: (sheet) => {
      const drop = sheet.adopt(new ImageDrop({
        shape, src, emptyIcon,
        onFile: async (file) => { if (!(await upload(file))) drop.setSrc(src); else animator.play(drop.element, 'success'); },
        onClear: async () => { if (!(await remove())) drop.setSrc(src); },
      }));
      return [h('div', { class: 'picture-preview' }, drop)];
    },
  });
}
