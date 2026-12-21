import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { normalizeText } from '../core/Store.js';
import { IconButton, SegmentedControl, TextField } from './controls.js';
import { Modal } from './Modal.js';

/**
 * Answer box for a question ("Where?", "In which container?"): shows the
 * current answer big; tapping it opens a ChoicePicker to change it.
 */
export class AnswerBox extends Component {
  render() {
    const { question, questionIcon, onOpen } = this.props;
    this.thumbHost = h('div', { class: 'answer-thumb' });
    this.valueEl = h('div', { class: 'answer-value' });
    this.subEl = h('div', { class: 'answer-sub' });
    // One compact line: picture, question (small) over the answer, chevron.
    const el = h('button', { type: 'button', class: 'answer-box', 'aria-haspopup': 'dialog', 'data-icon': questionIcon },
      h('div', { class: 'answer-main' },
        this.thumbHost,
        h('div', { class: 'answer-text' }, h('div', { class: 'answer-question' }, question), this.valueEl, this.subEl),
        h('span', { class: 'answer-chevron' }, icon('expand_more'))));
    this.listen(el, 'click', () => { animator.play(el, 'press'); onOpen(); });
    this.el = el;
    return el;
  }

  /** answer: { thumb: Element, name, sub } */
  set({ thumb, name, sub }) {
    this.element; // render lazily first: set() can be called before the box is in the page
    fill(this.thumbHost, thumb);
    this.valueEl.textContent = name;
    this.subEl.textContent = sub ?? '';
    this.subEl.hidden = !sub;
    this.el.setAttribute('aria-label', `${this.props.question} ${name}`);
  }
}

/**
 * Full sheet of big choice tiles.
 *   groups: [{ title?, titleIcon?, cls?, choices: [choice] }]
 *   choice: { value, thumb, name, count?, sub?, children?, cls? (extra class of its tile) }
 * A box with `pick` (a value) is chosen by opening it: closing the sheet then answers `pick`
 * (a room: open it, then close, or take one of its containers).
 * A choice with `children` (a list of choices) is a box that opens, like a folder: its content
 * replaces the tiles, and a breadcrumb at the top ("All rooms › Kitchen") goes back up.
 * rootLabel / rootIcon name the top of the breadcrumb. The sheet opens in the box holding the
 * current `value`. The search looks through every level and shows the path of each result.
 * tabs (instead of groups): [{ label, icon, groups }]: several ways to look at the same
 * choices (rooms then their containers / all the containers), switched at the top.
 * Resolves with the chosen value, or undefined if dismissed.
 */
export class ChoicePicker extends Modal {
  /**
   * anchor (optional): the element the choice is for (the box, the row). With few choices
   * (8 at most, no boxes to open), they show as a list right over it (ChoicePopover) instead
   * of a sheet.
   */
  static ask(props) {
    const leaves = props.tabs ? [] : props.groups.flatMap((g) => g.choices);
    const Kind = props.anchor && !props.tabs && leaves.length <= POPOVER_MAX && !leaves.some((c) => c.children) ? ChoicePopover : ChoicePicker;
    return new Kind({ ...props, choices: leaves, className: Kind === ChoicePopover ? 'choice-popover' : 'choice-sheet' }).open()
      .then((r) => (r && 'value' in r ? r.value : undefined));
  }

  buildContent() {
    const { question, questionIcon, tabs } = this.props;
    this.query = '';
    this.useGroups(tabs ? tabs[this.props.tab ?? 0].groups : this.props.groups);
    const many = tabs || this.isTree || this.leaves.length > 8;
    if (many) this.sheet.classList.add('choice-large');
    this.crumbs = h('nav', { class: 'choice-crumbs', 'aria-label': t('where') });
    this.body = h('div', { class: 'choice-body' });
    const filter = many ? this.adopt(new TextField({
      icon: 'search', label: t('search'), className: 'choice-filter', maxLength: 60,
      onInput: (v) => { this.query = v; this.paint(); },
    })) : null;
    const tabBar = tabs ? this.adopt(new SegmentedControl({
      className: 'segmented-filter choice-tabs', value: this.props.tab ?? 0,
      options: tabs.map((tb, i) => ({ value: i, icon: tb.icon, label: tb.label, caption: tb.label })),
      onChange: (i) => { this.useGroups(tabs[i].groups); this.paint(); this.body.scrollTop = 0; },
    })) : null;
    this.emptyEl = h('div', { class: 'empty-state', hidden: true }, icon('search_off'), h('div', { class: 'empty-text ui-label' }, t('noMatch')));
    this.paint();
    // Side: question, ways to look, search (on top on tall screens, a column on the left
    // of the tiles on wide ones, see CSS).
    return [
      h('div', { class: 'choice-side' },
        h('div', { class: 'choice-head' },
          h('div', { class: 'choice-title' }, icon(questionIcon), question),
          this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
        tabBar,
        filter),
      // Where we are, right above the tiles it is about.
      h('div', { class: 'choice-main' }, this.crumbs, this.body, this.emptyEl),
    ];
  }

  /** The choices shown (a tab's, or the props'): every final choice with its path (for the search). */
  useGroups(groups) {
    const { value } = this.props;
    this.groups = groups;
    this.path = [];                       // the boxes opened, from the top
    this.leaves = [];
    // The group's title counts too (a container is found by its room's name).
    const walk = (choices, trail, group) => {
      for (const c of choices) {
        if (c.children) walk(c.children, [...trail, c], group);
        else this.leaves.push({ choice: c, trail, group, text: normalizeText(`${c.name} ${c.sub ?? ''} ${group ?? ''} ${trail.map((x) => x.name).join(' ')}`) });
      }
    };
    for (const g of groups) walk(g.choices, [], g.title);
    this.isTree = groups.some((g) => g.choices.some((c) => c.children));
    // Start inside the box that holds the current answer.
    const found = this.leaves.find((l) => l.choice.value === value);
    if (found) this.path = [...found.trail];
  }

  /** The value chosen by the boxes opened (the deepest with `pick`), or undefined. */
  get picked() {
    for (let i = this.path.length - 1; i >= 0; i--) if (this.path[i].pick !== undefined) return this.path[i].pick;
    return undefined;
  }

  /** Closing (button, outside, Escape) inside a box with `pick` answers it. */
  close(result = null) {
    if (result == null && this.picked !== undefined) result = { value: this.picked };
    return super.close(result);
  }

  /** True when `choice` is the answer, or a box that holds it. */
  holdsValue(choice) {
    const { value } = this.props;
    if (choice.value === value && !choice.children) return true;
    if (choice.pick !== undefined && choice.pick === value) return true;
    return Boolean(choice.children?.some((c) => this.holdsValue(c)));
  }

  tile(c, sub = c.sub) {
    const isBox = Boolean(c.children);
    const active = this.holdsValue(c);
    const tile = h('button', {
      type: 'button', class: ['choice-tile', c.cls, isBox && 'choice-box', active && (isBox ? 'holds-active' : 'active')],
      'aria-pressed': isBox ? null : String(active), 'aria-expanded': isBox ? 'false' : null,
    },
      c.thumb,
      h('span', { class: 'choice-name' }, c.name),
      sub ? h('span', { class: 'choice-sub' }, sub) : null,
      c.count != null ? h('span', { class: 'choice-count' }, icon('category'), String(c.count)) : null,
      isBox ? h('span', { class: 'choice-open' }, icon('chevron_right'), String(c.children.length)) : null,
      active && !isBox ? h('span', { class: 'choice-check' }, icon('check_circle')) : null);
    this.listen(tile, 'click', () => {
      animator.play(tile, 'press');
      if (isBox) this.openBox(c);
      else this.close({ value: c.value });
    });
    return tile;
  }

  openBox(box) {
    this.path.push(box);
    this.paint();
    if (box.pick !== undefined) animator.play(this.crumbs, 'pulse');
    animator.stagger([...this.body.querySelectorAll('.choice-tile')].slice(0, 24), 'popIn');
  }

  goTo(depth) {
    this.path = this.path.slice(0, depth);
    this.paint();
  }

  paint() {
    const { rootLabel, rootIcon } = this.props;
    const { groups } = this;
    // Each paint moves the choices' thumbs into new tiles (the old tiles are dropped).
    const words = normalizeText(this.query).split(/\s+/).filter(Boolean);
    let sections;
    if (words.length) {
      // Search: every matching final choice, whatever its level, with its path.
      const hits = this.leaves.filter((l) => words.every((w) => l.text.includes(w)));
      sections = hits.length ? [h('div', { class: 'choice-grid' }, hits.map((l) => this.tile(l.choice,
        [...new Set([l.choice.sub, l.group, l.trail.map((x) => x.name).join(' › ')].filter(Boolean))].join(' · '))))] : [];
      this.emptyEl.hidden = hits.length > 0;
    } else if (this.path.length) {
      const box = this.path[this.path.length - 1];
      sections = [h('div', { class: 'choice-grid' }, box.children.map((c) => this.tile(c)))];
      this.emptyEl.hidden = true;
    } else {
      sections = groups.filter((g) => g.choices.length).map((g) => h('section', { class: ['choice-group', g.cls] },
        g.title ? h('div', { class: 'section-icon' }, icon(g.titleIcon ?? 'folder'), h('span', { class: 'ui-label' }, g.title)) : null,
        h('div', { class: 'choice-grid' }, g.choices.map((c) => this.tile(c)))));
      this.emptyEl.hidden = true;
    }
    fill(this.body, ...sections);

    // Breadcrumb: top › opened boxes (each goes back there). Only once a box is open (at the top
    // it would just say where we already are), and not while searching.
    this.crumbs.hidden = !this.isTree || words.length > 0 || this.path.length === 0;
    if (!this.crumbs.hidden) {
      const crumb = (label, iconName, depth) => {
        const last = depth === this.path.length;
        const b = h('button', { type: 'button', class: ['choice-crumb', last && 'current'], 'aria-current': last ? 'location' : null },
          iconName ? icon(iconName) : null, h('span', {}, label));
        if (!last) this.listen(b, 'click', () => this.goTo(depth));
        return b;
      };
      const parts = [crumb(rootLabel ?? t('allRooms'), rootIcon ?? 'arrow_back', 0)];
      this.path.forEach((box, i) => parts.push(h('span', { class: 'choice-crumb-sep' }, icon('chevron_right')), crumb(box.name, null, i + 1)));
      if (this.picked !== undefined) {
        parts.push(h('span', { class: 'choice-picked' }, icon('check_circle'), t('boxPickedHint')));
      }
      fill(this.crumbs, ...parts);
    }
  }

  onOpen() {
    const active = this.body.querySelector('.choice-tile.active, .choice-tile.holds-active');
    active?.scrollIntoView({ block: 'nearest' });
    animator.stagger([...this.body.querySelectorAll('.choice-tile')].slice(0, 24), 'popIn');
  }
}

/** Most choices a ChoicePopover shows; more go to the full sheet. */
export const POPOVER_MAX = 8;

/**
 * Few choices: a list that opens right over the element it is for (same place, same width at
 * least), like a menu unrolling from it; a tap picks, a tap outside or Escape cancels.
 * Props: { anchor, choices: [{ value, thumb?, icon?, name, sub? }], value }.
 * Resolves (through ChoicePicker.ask) with { value } or null.
 */
export class ChoicePopover extends Modal {
  buildContent() {
    const { choices, value } = this.props;
    this.sheetIn = 'popoverIn';
    this.sheetOut = 'fadeOut';
    this.sheet.setAttribute('role', 'listbox');
    return choices.map((c) => {
      const active = c.value === value;
      const b = h('button', { type: 'button', role: 'option', 'aria-selected': String(active), class: ['popover-option', active && 'active'] },
        h('span', { class: 'popover-thumb' }, c.thumb ?? icon(c.icon ?? 'radio_button_unchecked')),
        h('span', { class: 'popover-text' }, h('span', { class: 'popover-name' }, c.name), c.sub ? h('span', { class: 'popover-sub' }, c.sub) : null),
        active ? icon('check_circle', 'popover-check') : null);
      this.listen(b, 'click', () => this.close({ value: c.value }));
      return b;
    });
  }

  onOpen() {
    this.element.classList.add('popover-backdrop');
    this.place();
    this.listen(window, 'resize', () => this.place());
    // Again once the anchor's press animation is over (its box is scaled down meanwhile).
    const timer = setTimeout(() => { if (!this._closing) this.place(); }, 200);
    this.addCleanup(() => clearTimeout(timer));
    (this.sheet.querySelector('.popover-option.active') ?? this.sheet.querySelector('.popover-option'))?.focus({ preventScroll: true });
  }

  /** Over the anchor: same left and top, at least its width; moved up if it would go off screen. */
  place() {
    const r = this.props.anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = this.element.clientHeight || window.innerHeight;   // the backdrop stops above the keyboard
    const width = Math.min(Math.max(r.width, 260), vw - 16);
    const s = this.sheet.style;
    s.width = `${width}px`;
    s.maxHeight = `${vh - 16}px`;
    s.left = `${Math.max(8, Math.min(r.left, vw - width - 8))}px`;
    const h0 = this.sheet.offsetHeight;
    s.top = `${Math.max(8, Math.min(r.top, vh - h0 - 8))}px`;
  }
}
