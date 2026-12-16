import { CONFIG } from '../config.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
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
    let ic = this.value ? 'lock' : 'public';
    let text = this.value ? t('privateHint') : t('publicHint');
    if (this.hidesForMe) { ic = 'warning'; text = t('privateOtherHint', { name: this.owner ?? '?' }); }
    if (this.owner && !this.hidesForMe) text += ` · ${t('ownedBy', { name: this.owner })}`;
    this.hint.replaceChildren(icon(ic), h('span', {}, text));
    this.hint.classList.toggle('warn', this.hidesForMe);
  }
}
