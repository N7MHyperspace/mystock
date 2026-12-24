import { EventBus } from '../core/EventBus.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { ChoicePicker } from './ChoicePicker.js';
import { SegmentedControl } from './controls.js';
import { ConfirmDialog } from './dialogs.js';
import { FieldSheet, MenuSheet, SubMenu, editIcon, editText } from './MenuSheet.js';
import { avatar } from './PersonView.js';

/**
 * How "Who are you?" is arranged: groups of people (a heading each) and links between two
 * people (an icon between their tiles). Only looks, no rights. Opened by a hidden gesture on
 * that screen (5 taps on the question), so it is not in the way of everyday use.
 */

export const GROUP_ICONS = ['groups', 'family_restroom', 'home', 'diversity_3', 'favorite', 'house', 'apartment', 'work', 'school', 'sports_soccer', 'pets', 'star'];
export const LINK_ICONS = ['favorite', 'link', 'family_restroom', 'child_care', 'handshake', 'diversity_1', 'volunteer_activism', 'star', 'pets', 'all_inclusive'];

/** The people and the layout, shared by the open sheets; 'change' after each save. */
class LayoutState extends EventBus {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.persons = [];
    this.groups = [];
    this.links = [];
  }

  async load() {
    const [persons, layout] = await Promise.all([this.ctx.api.get('/persons'), this.ctx.api.get('/person-layout')]);
    this.persons = persons;
    this.set(layout);
  }

  set(layout) {
    this.groups = layout.groups;
    this.links = layout.links;
  }

  /** Run a layout call; resolves true when saved. People's groups are read again too. */
  async run(promise) {
    try {
      this.set(await promise);
      this.persons = await this.ctx.api.get('/persons');
      this.emit('change');
      return true;
    } catch (err) {
      this.ctx.app.showError(err);
      return false;
    }
  }

  person(id) { return this.persons.find((p) => p.id === id); }
  group(id) { return this.groups.find((g) => g.id === id); }
  link(id) { return this.links.find((l) => l.id === id); }
  members(groupId) { return this.persons.filter((p) => p.group_id === groupId); }
  linkName(l) { return `${this.person(l.a_id)?.name ?? '?'} & ${this.person(l.b_id)?.name ?? '?'}`; }
}

/** Open the hidden menu. onChange: the screen behind repaints after each save. */
export async function openPeopleLayout(ctx, onChange) {
  const st = new LayoutState(ctx);
  try { await st.load(); } catch (err) { ctx.app.showError(err); return; }
  const off = st.on('change', onChange);
  try {
    await new PeopleLayoutMenu({ ctx, st, className: 'person-menu-sheet' }).open();
  } finally { off(); }
}

class PeopleLayoutMenu extends MenuSheet {
  watches() { return [[this.props.st, 'change']]; }

  head() {
    return this.standardHead(h('span', { class: 'avatar avatar-l layout-badge' }, icon('diversity_3')),
      t('arrangePeople'), t('arrangePeopleSub'));
  }

  rows() {
    const { ctx, st } = this.props;
    return [
      { icon: 'groups', label: t('personGroups'), value: String(st.groups.length), cls: 'menu-main', onClick: () => groupsMenu(ctx, st) },
      { icon: 'link', label: t('personLinks'), value: String(st.links.length), onClick: () => linksMenu(ctx, st) },
      { icon: 'swap_vert', label: t('displayOrder'), onClick: () => orderSheet(ctx, st) },
      // All the groups' headings at once: hidden if any shows, else all shown.
      { icon: 'title', label: t('groupTitles'), hidden: !st.groups.length,
        toggle: st.groups.every((g) => g.show_head) ? true : st.groups.some((g) => g.show_head) ? 'mixed' : false,
        onClick: async () => {
          const show = !st.groups.some((g) => g.show_head);
          for (const g of st.groups) {
            if (g.show_head !== show && !(await st.run(ctx.api.patch(`/person-layout/groups/${g.id}`, { show_head: show })))) break;
          }
        } },
    ];
  }
}

// ---------- groups ----------

function groupsMenu(ctx, st) {
  return SubMenu.open({
    title: t('personGroups'),
    watches: [[st, 'change']],
    rows: () => [
      ...st.groups.map((g) => ({ icon: g.icon, label: g.name, value: String(st.members(g.id).length), onClick: () => groupMenu(ctx, st, g.id) })),
      { icon: 'add', label: t('newGroup'), cls: 'menu-main', onClick: () => editText(ctx, {
        title: t('newGroup'), icon: 'groups', maxLength: 60, required: true,
        save: (name) => st.run(ctx.api.post('/person-layout/groups', { name })),
      }) },
    ],
  });
}

function groupMenu(ctx, st, id) {
  const patch = (data) => st.run(ctx.api.patch(`/person-layout/groups/${id}`, data));
  const move = (delta) => {
    const ids = st.groups.map((g) => g.id);
    const i = ids.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    st.run(ctx.api.put('/person-layout/groups/order', { ids }));
  };
  return SubMenu.open({
    title: st.group(id)?.name ?? '',
    watches: [[st, 'change']],
    alive: () => Boolean(st.group(id)),
    rows: () => {
      const g = st.group(id);
      const i = st.groups.indexOf(g);
      return [
        { icon: 'badge', label: t('name'), value: g.name,
          onClick: () => editText(ctx, { title: t('name'), icon: 'badge', value: g.name, maxLength: 60, required: true, save: (name) => patch({ name }) }) },
        { icon: g.icon, label: t('icon'), onClick: () => editIcon(ctx, { icons: GROUP_ICONS, value: g.icon, save: (ic) => patch({ icon: ic }) }) },
        { icon: g.show_head ? 'title' : 'format_strikethrough', label: t('groupTitleShown'), toggle: g.show_head,
          onClick: () => patch({ show_head: !g.show_head }) },
        { icon: 'person_add', label: t('groupMembers'), value: String(st.members(id).length), cls: 'menu-main', onClick: () => membersSheet(ctx, st, id) },
        { icon: 'arrow_upward', label: t('moveUp'), hidden: i <= 0, onClick: () => move(-1) },
        { icon: 'arrow_downward', label: t('moveDown'), hidden: i >= st.groups.length - 1, onClick: () => move(1) },
        { icon: 'delete', label: t('deleteGroup'), cls: 'menu-danger', onClick: async () => {
          if (await ConfirmDialog.ask({ icon: 'delete', variant: 'accent', text: t('deleteGroupQ', { name: g.name }), confirmLabel: t('delete') })) {
            st.run(ctx.api.del(`/person-layout/groups/${id}`));
          }
        } },
      ];
    },
  });
}

/** Who is in the group: one line per person, a tap puts them in or takes them out (saved at once). */
function membersSheet(ctx, st, id) {
  return FieldSheet.open({
    title: t('groupMembers'),
    content: (sheet) => {
      const list = h('div', { class: 'layout-people' });
      const paint = () => fill(list, st.persons.map((p) => {
        const inside = p.group_id === id;
        const other = !inside && p.group_id ? st.group(p.group_id)?.name : null;
        const b = h('button', { type: 'button', class: ['layout-person', inside && 'on'], 'aria-pressed': String(inside) },
          avatar(p, 's'),
          h('span', { class: 'layout-person-text' }, h('span', { class: 'layout-person-name' }, p.name),
            other ? h('span', { class: 'layout-person-sub' }, other) : null),
          icon(inside ? 'check_circle' : 'radio_button_unchecked', 'layout-person-check'));
        b.addEventListener('click', () => st.run(ctx.api.put(`/person-layout/persons/${p.id}/group`, { group_id: inside ? null : id })));
        return b;
      }));
      paint();
      sheet.watch(st, 'change', paint);
      return [h('div', { class: 'hint ui-label' }, t('groupMembersHint')), list];
    },
  });
}

// ---------- display order ----------

/**
 * Order of the groups and of the people, as on "Who are you?": each group (then "Others")
 * with its people under it, and up / down arrows on every line. Saved at each tap.
 */
function orderSheet(ctx, st) {
  return FieldSheet.open({
    title: t('displayOrder'),
    className: 'profile-sheet order-sheet',
    content: (sheet) => {
      const list = h('div', { class: 'order-list' });
      const arrows = (onMove, first, last) => h('span', { class: 'order-arrows' },
        ...[['arrow_upward', -1, first, t('moveUp')], ['arrow_downward', 1, last, t('moveDown')]].map(([ic, d, off, label]) => {
          const b = h('button', { type: 'button', class: 'order-arrow', 'aria-label': label, disabled: off }, icon(ic));
          b.addEventListener('click', () => onMove(d));
          return b;
        }));
      const paint = () => {
        const known = new Set(st.groups.map((g) => g.id));
        const sections = [
          ...st.groups.map((g) => ({ group: g, people: st.members(g.id) })),
          { group: null, people: st.persons.filter((p) => !known.has(p.group_id)) },
        ];
        const moveGroup = (i, d) => {
          const ids = st.groups.map((g) => g.id);
          [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
          st.run(ctx.api.put('/person-layout/groups/order', { ids }));
        };
        // People: the order shown (section by section), with two neighbours of a section swapped.
        const movePerson = (s, i, d) => {
          const people = [...s.people];
          [people[i], people[i + d]] = [people[i + d], people[i]];
          const ids = sections.flatMap((x) => (x === s ? people : x.people)).map((p) => p.id);
          st.run(ctx.api.put('/person-layout/persons/order', { ids }));
        };
        const headed = st.groups.length > 0;
        fill(list, sections.filter((s) => s.group || s.people.length).map((s) => {
          const gi = s.group ? st.groups.indexOf(s.group) : -1;
          return h('div', { class: 'order-section' },
            headed ? h('div', { class: 'order-row order-group' },
              icon(s.group?.icon ?? 'person'), h('span', { class: 'order-name' }, s.group?.name ?? t('otherPeople')),
              s.group ? arrows((d) => moveGroup(gi, d), gi === 0, gi === st.groups.length - 1) : null) : null,
            ...s.people.map((p, i) => h('div', { class: 'order-row' },
              avatar(p, 's'), h('span', { class: 'order-name' }, p.name),
              arrows((d) => movePerson(s, i, d), i === 0, i === s.people.length - 1))),
            s.people.length ? null : h('div', { class: 'order-empty ui-label' }, t('groupEmpty')));
        }));
      };
      paint();
      sheet.watch(st, 'change', paint);
      return [list];
    },
  });
}

// ---------- links ----------

function linksMenu(ctx, st) {
  return SubMenu.open({
    title: t('personLinks'),
    watches: [[st, 'change']],
    rows: () => [
      ...st.links.map((l) => ({ icon: l.icon, label: st.linkName(l), onClick: () => linkMenu(ctx, st, l.id) })),
      { icon: 'add_link', label: t('newLink'), cls: 'menu-main', hidden: st.persons.length < 2, onClick: () => newLink(ctx, st) },
    ],
  });
}

function linkMenu(ctx, st, id) {
  return SubMenu.open({
    title: st.linkName(st.link(id)),
    watches: [[st, 'change']],
    alive: () => Boolean(st.link(id)),
    rows: () => {
      const l = st.link(id);
      return [
        { icon: l.icon, label: t('icon'), cls: 'menu-main',
          onClick: () => editIcon(ctx, { icons: LINK_ICONS, value: l.icon, save: (ic) => st.run(ctx.api.patch(`/person-layout/links/${id}`, { icon: ic })) }) },
        { icon: 'link_off', label: t('deleteLink'), cls: 'menu-danger', onClick: () => st.run(ctx.api.del(`/person-layout/links/${id}`)) },
      ];
    },
  });
}

/** New link: the first person, the second, then the icon. */
async function newLink(ctx, st) {
  const pick = (question, except = null) => ChoicePicker.ask({
    question, questionIcon: 'person',
    groups: [{ choices: st.persons.filter((p) => p.id !== except).map((p) => ({ value: p.id, thumb: avatar(p, 'm'), name: p.name })) }],
  });
  const a = await pick(t('linkFirst'));
  if (a == null) return;
  const b = await pick(t('linkSecond', { name: st.person(a)?.name ?? '' }), a);
  if (b == null) return;
  // The icon, with Cancel / Create: the heart is chosen already, so Create alone makes the link.
  let icons;
  await FieldSheet.open({
    title: t('linkIcon'), saveIcon: 'add_link', saveLabel: t('create'),
    content: (sheet) => {
      icons = sheet.adopt(new SegmentedControl({
        className: 'icon-picker', value: LINK_ICONS[0],
        options: LINK_ICONS.map((n) => ({ value: n, icon: n, label: n })),
      }));
      return [h('div', { class: 'layout-link-preview' }, avatar(st.person(a), 'l'), avatar(st.person(b), 'l')), icons];
    },
    onSave: () => st.run(ctx.api.post('/person-layout/links', { a, b, icon: icons.value })),
  });
}

/**
 * The people of one section of "Who are you?" in clusters: linked people side by side (a chain
 * walked from link to link), with the link's icon between two neighbours. Others alone.
 * Returns [[person, …], …] and iconBetween(x, y).
 */
export function clusters(people, links) {
  const ids = new Set(people.map((p) => p.id));
  const near = new Map(people.map((p) => [p.id, []]));
  const icons = new Map();
  for (const l of links) {
    if (!ids.has(l.a_id) || !ids.has(l.b_id)) continue;
    near.get(l.a_id).push(l.b_id);
    near.get(l.b_id).push(l.a_id);
    icons.set(`${l.a_id}-${l.b_id}`, l.icon);
  }
  const byId = new Map(people.map((p) => [p.id, p]));
  const seen = new Set();
  const out = [];
  // Start a chain at an end (a person with one link) when there is one, so the chain reads in order.
  const starts = [...people].sort((x, y) => (near.get(x.id).length === 1 ? 0 : 1) - (near.get(y.id).length === 1 ? 0 : 1));
  for (const start of people) {
    if (seen.has(start.id)) continue;
    // The component of this person, then a walk through it from an end.
    const comp = new Set([start.id]);
    const todo = [start.id];
    while (todo.length) for (const n of near.get(todo.pop())) if (!comp.has(n)) { comp.add(n); todo.push(n); }
    let cur = (starts.find((p) => comp.has(p.id) && near.get(p.id).length === 1) ?? start).id;
    const chain = [];
    while (cur != null) {
      seen.add(cur);
      chain.push(byId.get(cur));
      cur = near.get(cur).find((n) => !seen.has(n)) ?? null;
    }
    for (const id of comp) if (!seen.has(id)) { seen.add(id); chain.push(byId.get(id)); }   // branches: at the end
    out.push(chain);
  }
  const iconBetween = (x, y) => icons.get(`${Math.min(x.id, y.id)}-${Math.max(x.id, y.id)}`) ?? null;
  return { groups: out, iconBetween };
}
