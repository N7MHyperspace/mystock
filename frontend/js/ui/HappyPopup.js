import { animator } from '../core/Animator.js';
import { h, icon } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton } from './controls.js';
import { Modal } from './Modal.js';

/**
 * A happy popup: a big smiling face, a title, a few words, and fireworks behind it.
 * For good news (everything is in its place, a goal reached…).
 *
 *   HappyPopup.show({ title: t('allPutAway'), text: '…', icon: 'sentiment_very_satisfied' });
 *
 * Tap anywhere or the button to close. The fireworks are a small canvas animation that stops
 * by itself after a few seconds; nothing moves when the animations are off.
 */
export class HappyPopup extends Modal {
  static show({ title, text = '', icon: ic = 'sentiment_very_satisfied', button = t('great') } = {}) {
    return new HappyPopup({ title, text, icon: ic, button, className: 'happy-sheet' }).open();
  }

  buildContent() {
    const { title, text, icon: ic, button } = this.props;
    this.face = h('div', { class: 'happy-face' }, icon(ic));
    return [
      this.face,
      h('div', { class: 'happy-title' }, title),
      text ? h('div', { class: 'happy-text' }, text) : null,
      this.adopt(new IconButton({ icon: 'celebration', variant: 'primary', size: 'l', label: button, captionSide: true, className: 'happy-ok', onClick: () => this.close(true) })),
    ];
  }

  onOpen() {
    this.element.classList.add('happy-backdrop');
    // Tap anywhere closes it.
    this.listen(this.element, 'click', (e) => { if (!e.target.closest('.happy-ok')) this.close(true); });
    if (animator.reduced) return;
    animator.play(this.face, 'bounce');
    this.fireworks = new Fireworks(this.element);
    this.addCleanup(() => this.fireworks.stop());
  }
}

/** Light fireworks on a canvas covering `host`: a few bursts of colored sparks, then it stops. */
class Fireworks {
  constructor(host) {
    const css = getComputedStyle(document.documentElement);
    this.colors = ['--c1', '--c2', '--c3'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean).concat(['#ffd54f', '#ffffff']);
    this.canvas = h('canvas', { class: 'happy-fireworks' });
    host.insertBefore(this.canvas, host.firstChild);
    this.ctx = this.canvas.getContext('2d');
    this.sparks = [];
    this.bursts = 0;
    this.resize();
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.timer = setInterval(() => this.burst(), 450);
    this.burst();
    this.frame = requestAnimationFrame((t0) => this.tick(t0));
  }

  resize() {
    this.w = this.canvas.width = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.height = this.canvas.clientHeight || window.innerHeight;
  }

  burst() {
    if (++this.bursts > 7) { clearInterval(this.timer); return; }
    const x = this.w * (0.15 + Math.random() * 0.7);
    const y = this.h * (0.15 + Math.random() * 0.4);
    const color = this.colors[Math.floor(Math.random() * this.colors.length)];
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.2;
      const v = 2 + Math.random() * 2.5;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color });
    }
  }

  tick() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    for (const s of this.sparks) {
      s.x += s.vx; s.y += s.vy; s.vy += 0.05; s.vx *= 0.985; s.life -= 0.016;
      if (s.life <= 0) continue;
      ctx.globalAlpha = s.life;
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    if (this.sparks.length || this.bursts <= 7) this.frame = requestAnimationFrame(() => this.tick());
    else this.stop();
  }

  stop() {
    clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.onResize);
    this.canvas.remove();
  }
}
