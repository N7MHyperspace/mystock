import { CONFIG } from '../config.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { SegmentedControl } from './controls.js';

/**
 * Public / Private choice for an item or a container, with the rule explained:
 *  - public: everybody sees it;
 *  - private: only its owner sees it. Anyone may make a public thing private (it then
 *    disappears for them unless they own it); only the owner can make it public again.
 */
export class VisibilityControl extends Component {
  render() {
    const { ctx, entity } = this.props;
    this.value = entity ? Boolean(entity.private) : Boolean(CONFIG.defaultPrivate);
    this.initial = this.value;
    this.hint = h('div', { class: 'visibility-hint ui-label' });
    this.control = this.adopt(new SegmentedControl({
      className: 'segmented-big segmented-visibility',
      value: this.value ? 'private' : 'public',
      options: [
        { value: 'public', icon: 'public', label: t('public'), caption: t('public') },
        { value: 'private', icon: 'lock', label: t('private'), caption: t('private') },
      ],
      onChange: (v) => { this.value = v === 'private'; this.paintHint(); },
    }));
    const owner = entity?.owner_id != null ? ctx.store.personName(entity.owner_id) : null;
    this.owner = owner;
    this.notMine = entity && !ctx.store.isMine(entity);
    // An item of the common pool is for everyone: it can't be private.
    this.common = this.props.kind === 'item' && Boolean(entity) && entity.owner_id == null;
    // In a private container, an item is private and can't be made public until moved out.
    this.locked = this.props.kind === 'item' && Boolean(entity) && ctx.store.inPrivateContainer(entity.id);
    if (this.common || this.locked) this.control.element.hidden = true;
    this.el = h('div', { class: 'visibility' }, this.control, this.hint);
    this.paintHint();
    return this.el;
  }

  /** True when saving will make it disappear for me (private, owned by someone else). */
  get hidesForMe() {
    return this.value && !this.initial && this.notMine;
  }

  get changed() {
    return this.value !== this.initial;
  }

  paintHint() {
    if (this.locked) {
      fill(this.hint, icon('lock'), h('span', {}, t('inPrivateContainerHint')));
      return;
    }
    if (this.common) {
      fill(this.hint, icon('diversity_3'), h('span', {}, t('commonNoPrivate')));
      return;
    }
    let ic = this.value ? 'lock' : 'public';
    let text = this.value ? t('privateHint') : t('publicHint');
    if (this.hidesForMe) { ic = 'warning'; text = t('privateOtherHint', { name: this.owner ?? '?' }); }
    if (this.owner && !this.hidesForMe) text += ` · ${t('ownedBy', { name: this.owner })}`;
    fill(this.hint, icon(ic), h('span', {}, text));
    this.hint.classList.toggle('warn', this.hidesForMe);
  }
}
