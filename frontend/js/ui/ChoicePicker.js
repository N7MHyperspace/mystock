import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { fill, h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { normalizeText } from '../core/Store.js';
import { IconButton, TextField } from './controls.js';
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
    const el = h('button', { type: 'button', class: 'answer-box', 'aria-haspopup': 'dialog' },
      h('div', { class: 'answer-question ui-label' }, icon(questionIcon), question),
      h('div', { class: 'answer-main' },
        this.thumbHost,
        h('div', { class: 'answer-text' }, this.valueEl, this.subEl),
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
    this.el.setAttribute('aria-label', `${this.props.question} ${name}`);
  }
}

/**
 * Full sheet of big choice tiles.
 *   groups: [{ title?, titleIcon?, choices: [choice] }]
 *   choice: { value, thumb, name, count?, sub?, children?, cls? (extra class of its tile) }
 * A choice with `children` (a list of choices) is a box that opens, like a folder: its content
 * replaces the tiles, and a breadcrumb at the top ("All rooms › Kitchen") goes back up.
 * rootLabel / rootIcon name the top of the breadcrumb. The sheet opens in the box holding the
 * current `value`. The search looks through every level and shows the path of each result.
 * Resolves with the chosen value, or undefined if dismissed.
 */
export class ChoicePicker extends Modal {
  static ask(props) {
    return new ChoicePicker({ ...props, className: 'choice-sheet' }).open()
      .then((r) => (r && 'value' in r ? r.value : undefined));
  }

  buildContent() {
    const { question, questionIcon, groups, value } = this.props;
    this.path = [];                       // the boxes opened, from the top
    this.query = '';
    // Every final choice with its path (for the search), and whether the sheet is a tree.
    this.leaves = [];
    const walk = (choices, trail) => {
      for (const c of choices) {
        if (c.children) walk(c.children, [...trail, c]);
        else this.leaves.push({ choice: c, trail, text: normalizeText(`${c.name} ${c.sub ?? ''} ${trail.map((x) => x.name).join(' ')}`) });
      }
    };
    for (const g of groups) walk(g.choices, []);
    this.isTree = groups.some((g) => g.choices.some((c) => c.children));
    // Start inside the box that holds the current answer.
    const found = this.leaves.find((l) => l.choice.value === value);
    if (found) this.path = [...found.trail];

    if (this.isTree || this.leaves.length > 8) this.sheet.classList.add('choice-large');
    this.crumbs = h('nav', { class: 'choice-crumbs', 'aria-label': t('where') });
    this.body = h('div', { class: 'choice-body' });
    const filter = this.leaves.length > 8 ? this.adopt(new TextField({
      icon: 'search', label: t('search'), className: 'choice-filter', maxLength: 60,
      onInput: (v) => { this.query = v; this.paint(); },
    })) : null;
    this.emptyEl = h('div', { class: 'empty-state', hidden: true }, icon('search_off'), h('div', { class: 'empty-text ui-label' }, t('noMatch')));
    this.paint();
    // Side: question, search and where we are (on top on tall screens, a column on the left
    // of the tiles on wide ones, see CSS).
    return [
      h('div', { class: 'choice-side' },
        h('div', { class: 'choice-head' },
          h('div', { class: 'choice-title' }, icon(questionIcon), question),
          this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
        filter,
        this.crumbs),
      h('div', { class: 'choice-main' }, this.body, this.emptyEl),
    ];
  }

  /** True when `choice` is the answer, or a box that holds it. */
  holdsValue(choice) {
    const { value } = this.props;
    if (choice.value === value && !choice.children) return true;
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
    animator.stagger([...this.body.querySelectorAll('.choice-tile')].slice(0, 24), 'popIn');
  }

  goTo(depth) {
    this.path = this.path.slice(0, depth);
    this.paint();
  }

  paint() {
    const { groups, rootLabel, rootIcon } = this.props;
    // Each paint moves the choices' thumbs into new tiles (the old tiles are dropped).
    const words = normalizeText(this.query).split(/\s+/).filter(Boolean);
    let sections;
    if (words.length) {
      // Search: every matching final choice, whatever its level, with its path.
      const hits = this.leaves.filter((l) => words.every((w) => l.text.includes(w)));
      sections = hits.length ? [h('div', { class: 'choice-grid' }, hits.map((l) => this.tile(l.choice,
        [l.choice.sub, l.trail.map((x) => x.name).join(' › ')].filter(Boolean).join(' · '))))] : [];
      this.emptyEl.hidden = hits.length > 0;
    } else if (this.path.length) {
      const box = this.path[this.path.length - 1];
      sections = [h('div', { class: 'choice-grid' }, box.children.map((c) => this.tile(c)))];
      this.emptyEl.hidden = true;
    } else {
      sections = groups.filter((g) => g.choices.length).map((g) => h('section', { class: 'choice-group' },
        g.title ? h('div', { class: 'section-icon' }, icon(g.titleIcon ?? 'folder'), h('span', { class: 'ui-label' }, g.title)) : null,
        h('div', { class: 'choice-grid' }, g.choices.map((c) => this.tile(c)))));
      this.emptyEl.hidden = true;
    }
    fill(this.body, ...sections);

    // Breadcrumb: top › opened boxes (each goes back there). Hidden when not a tree or searching.
    this.crumbs.hidden = !this.isTree || words.length > 0;
    if (!this.crumbs.hidden) {
      const crumb = (label, iconName, depth) => {
        const last = depth === this.path.length;
        const b = h('button', { type: 'button', class: ['choice-crumb', last && 'current'], 'aria-current': last ? 'location' : null },
          iconName ? icon(iconName) : null, h('span', {}, label));
        if (!last) this.listen(b, 'click', () => this.goTo(depth));
        return b;
      };
      const parts = [crumb(rootLabel ?? t('house'), rootIcon ?? 'home', 0)];
      this.path.forEach((box, i) => parts.push(h('span', { class: 'choice-crumb-sep' }, icon('chevron_right')), crumb(box.name, null, i + 1)));
      fill(this.crumbs, ...parts);
    }
  }

  onOpen() {
    const active = this.body.querySelector('.choice-tile.active, .choice-tile.holds-active');
    active?.scrollIntoView({ block: 'nearest' });
    animator.stagger([...this.body.querySelectorAll('.choice-tile')].slice(0, 24), 'popIn');
  }
}
