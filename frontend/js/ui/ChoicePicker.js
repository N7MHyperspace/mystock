import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';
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
    this.thumbHost.replaceChildren(thumb);
    this.valueEl.textContent = name;
    this.subEl.textContent = sub ?? '';
    this.el.setAttribute('aria-label', `${this.props.question} ${name}`);
  }
}

/**
 * Full sheet of big choice tiles. groups: [{ title?, titleIcon?, choices: [{ value, thumb, name, count, sub? }] }]
 * Resolves with the chosen value, or undefined if dismissed.
 */
export class ChoicePicker extends Modal {
  static ask(props) {
    return new ChoicePicker({ ...props, className: 'choice-sheet' }).open()
      .then((r) => (r && 'value' in r ? r.value : undefined));
  }

  buildContent() {
    const { question, questionIcon, groups, value } = this.props;
    const total = groups.reduce((n, g) => n + g.choices.length, 0);
    this.tiles = [];
    const body = h('div', { class: 'choice-body' }, groups.map((g) => {
      const grid = h('div', { class: 'choice-grid' }, g.choices.map((c) => {
        const active = c.value === value;
        const tile = h('button', { type: 'button', class: ['choice-tile', active && 'active'], 'aria-pressed': String(active) },
          c.thumb,
          h('span', { class: 'choice-name' }, c.name),
          c.sub ? h('span', { class: 'choice-sub' }, c.sub) : null,
          c.count != null ? h('span', { class: 'choice-count' }, icon('category'), String(c.count)) : null,
          active ? h('span', { class: 'choice-check' }, icon('check_circle')) : null);
        this.listen(tile, 'click', () => {
          animator.play(tile, 'press');
          this.close({ value: c.value });
        });
        this.tiles.push({ tile, text: normalizeText(`${c.name} ${c.sub ?? ''}`) });
        return tile;
      }));
      const section = h('section', { class: 'choice-group' },
        g.title ? h('div', { class: 'section-icon' }, icon(g.titleIcon ?? 'folder'), h('span', { class: 'ui-label' }, g.title)) : null,
        grid);
      section._grid = grid;
      return section;
    }));
    this.body = body;

    // Filter by name when there are many choices.
    const filter = total > 8 ? this.adopt(new TextField({
      icon: 'search', label: t('search'), className: 'choice-filter', maxLength: 60,
      onInput: (v) => this.filter(v),
    })) : null;
    this.emptyEl = h('div', { class: 'empty-state', hidden: true }, icon('search_off'), h('div', { class: 'empty-text ui-label' }, t('noMatch')));

    return [
      h('div', { class: 'choice-head' },
        h('div', { class: 'choice-title' }, icon(questionIcon), question),
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost', size: 'l', label: t('close'), onClick: () => this.close(null) }))),
      filter,
      body,
      this.emptyEl,
    ];
  }

  onOpen() {
    const active = this.body.querySelector('.choice-tile.active');
    active?.scrollIntoView({ block: 'nearest' });
    animator.stagger([...this.body.querySelectorAll('.choice-tile')].slice(0, 24), 'popIn');
  }

  filter(text) {
    const words = normalizeText(text).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const { tile, text: hay } of this.tiles) {
      const ok = words.every((w) => hay.includes(w));
      tile.hidden = !ok;
      if (ok) shown++;
    }
    for (const section of this.body.children) section.hidden = ![...section._grid.children].some((c) => !c.hidden);
    this.emptyEl.hidden = shown > 0;
  }
}
