import { animator } from '../core/Animator.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { CONFIG } from '../config.js';
import { IconButton } from './controls.js';
import { Modal } from './Modal.js';

const KEY = 'mystock.noticeAccepted';

/** Version of the notice accepted in this browser (raise CONFIG.userNoticeVersion to show it again). */
export function noticeAccepted() {
  return localStorage.getItem(KEY) === String(CONFIG.userNoticeVersion ?? 1);
}

/**
 * User notice, shown once per browser after logging in: the rules of use. It can't be dismissed:
 * "Done" only works once "I have read the notice" is ticked. Acceptance is stored in the browser.
 */
export class UserNotice extends Modal {
  /** Shows the notice if this browser hasn't accepted it yet. Resolves when accepted. */
  static async ensure() {
    if (noticeAccepted() || UserNotice.current) return;
    UserNotice.current = new UserNotice({ className: 'notice-sheet', dismissible: false });
    try {
      await UserNotice.current.open();
    } finally {
      UserNotice.current = null;
    }
  }

  buildContent() {
    const rule = (ic, title, text) => h('li', { class: 'notice-rule' },
      h('span', { class: 'notice-rule-icon' }, icon(ic)),
      h('div', {}, h('div', { class: 'notice-rule-title' }, title), h('div', { class: 'notice-rule-text' }, text)));
    this.check = h('input', { type: 'checkbox', class: 'notice-check-input' });
    this.listen(this.check, 'change', () => this.paint());
    this.doneBtn = this.adopt(new IconButton({ icon: 'check', variant: 'primary', size: 'xl', label: t('notice.done'), captionSide: true, onClick: () => this.accept() }));
    this.paint();
    return [
      h('div', { class: 'notice-head' }, h('span', { class: 'notice-badge' }, icon('gavel')), h('div', { class: 'notice-title' }, t('notice.title'))),
      h('p', { class: 'notice-intro' }, t('notice.intro')),
      h('ul', { class: 'notice-rules' },
        rule('no_adult_content', t('notice.intimateTitle'), t('notice.intimateText')),
        rule('do_not_disturb_on', t('notice.microTitle'), t('notice.microText')),
        rule('forum', t('notice.talkTitle'), t('notice.talkText')),
        rule('balance', t('notice.toolTitle'), t('notice.toolText')),
        rule('sync_problem', t('notice.syncTitle'), t('notice.syncText'))),
      h('label', { class: 'notice-check' }, this.check, h('span', {}, t('notice.read'))),
      h('div', { class: 'sheet-actions' }, this.doneBtn),
    ];
  }

  onOpen() {
    animator.play(this.sheet.querySelector?.('.notice-badge') ?? this.sheet, 'wiggle');
  }

  paint() {
    this.doneBtn.setDisabled(!this.check.checked);
  }

  accept() {
    if (!this.check.checked) {
      animator.play(this.check.parentNode, 'shake');
      return;
    }
    localStorage.setItem(KEY, String(CONFIG.userNoticeVersion ?? 1));
    this.close(true);
  }
}
