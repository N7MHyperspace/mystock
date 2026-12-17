import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ChoicePicker } from './ChoicePicker.js';
import { Toast } from './controls.js';
import { ConfirmDialog } from './dialogs.js';
import { avatar } from './PersonView.js';

/** Common pool avatar. */
export function commonAvatar(size = 'l') {
  return h('span', { class: ['avatar', `avatar-${size}`, 'avatar-common'] }, icon('diversity_3'));
}

/** Who owns an item: avatar + name, or the common pool. */
export function ownerChip(store, item) {
  const owner = item.owner_id != null ? store.persons.get(item.owner_id) : null;
  return h('span', { class: 'owner-chip' },
    owner ? avatar(owner, 's') : commonAvatar('s'),
    h('span', {}, owner ? owner.name : t('commonPool')));
}

/** Can I give this item? Its owner can; anyone can give / take an item of the common pool. */
export function canGive(store, item) {
  return item.owner_id == null || item.owner_id === store.me?.id;
}

/**
 * Give an item to someone or put it in the common pool. A private item given to someone else
 * becomes theirs only and disappears for me (asked first). Resolves true when done.
 */
export async function giveItem(ctx, item) {
  const { store, app } = ctx;
  const choices = [...store.persons.values()]
    .filter((p) => p.id !== item.owner_id)
    .map((p) => ({ value: p.id, thumb: avatar(p, 'l'), name: p.id === store.me?.id ? `${p.name} (${t('me')})` : p.name }));
  if (item.owner_id != null) choices.push({ value: 'common', thumb: commonAvatar('l'), name: t('commonPool'), sub: t('commonPoolHint') });
  const value = await ChoicePicker.ask({ question: t('giveTo'), questionIcon: 'volunteer_activism', groups: [{ choices }] });
  if (value === undefined) return false;
  const personId = value === 'common' ? null : value;
  const to = personId == null ? t('commonPool') : store.persons.get(personId)?.name ?? '?';
  if (item.private && personId != null && personId !== store.me?.id) {
    const ok = await ConfirmDialog.ask({ icon: 'lock', variant: 'accent', text: t('givePrivateQ', { name: to }), confirmLabel: t('give') });
    if (!ok) return false;
  }
  const res = await app.run(store.giveItem(item.id, personId));
  if (res === undefined) return false;
  Toast.show(personId == null ? 'diversity_3' : 'volunteer_activism', { text: personId == null ? t('putInCommon') : t('givenTo', { name: to }) });
  return true;
}
