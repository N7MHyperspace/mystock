import { animator } from '../core/Animator.js';
import { h, icon, pickFiles } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { IconButton, Toast } from './controls.js';
import { Modal } from './Modal.js';

/**
 * Take a photo. Uses the live camera inside the app when the browser allows it
 * (HTTPS + camera permission); otherwise falls back to the system camera / file
 * picker (`capture` input). Resolves a File, or null if cancelled.
 */
export async function takePhoto() {
  if (navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false) {
    const result = await CameraDialog.open();
    if (result !== 'fallback') return result;
  }
  const [file] = await pickFiles({ capture: 'environment' });
  return file ?? null;
}

/** Full screen live camera: preview, and always over it at the bottom: cancel, big shutter, front / back switch. */
class CameraDialog extends Modal {
  static open() {
    return new CameraDialog({ className: 'camera-sheet' }).open();
  }

  buildContent() {
    this.facing = 'environment';
    this.video = h('video', { class: 'camera-video', autoplay: true, playsinline: true, muted: true });
    this.video.muted = true;
    this.flash = h('div', { class: 'camera-flash' });
    this.shutter = h('button', { type: 'button', class: 'camera-shutter', 'aria-label': t('takePhoto'), 'data-tip': t('takePhoto') }, h('span'));
    this.listen(this.shutter, 'click', () => this.capture());
    this.switchBtn = this.adopt(new IconButton({ icon: 'cameraswitch', variant: 'ghost-light', size: 'l', label: t('switchCamera'), onClick: () => this.switchCamera() }));
    this.addCleanup(() => this.stop());
    return [
      h('div', { class: 'camera-stage' }, this.video, this.flash),
      h('div', { class: 'camera-bar' },
        this.adopt(new IconButton({ icon: 'close', variant: 'ghost-light', size: 'l', label: t('cancel'), onClick: () => this.close(null) })),
        this.shutter,
        this.switchBtn),
    ];
  }

  async onOpen() {
    // Old tablets: a high resolution may start then stop after a few seconds, or never show an
    // image. The camera then restarts with smaller asks (level 0 -> 2), instead of closing.
    this.level = 0;
    try {
      await this.start();
    } catch (err) {
      console.warn('camera unavailable', err);
      if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
        // Not allowed here: the system picker instead.
        Toast.show('no_photography', { variant: 'accent', text: t('cameraDenied') });
        this.close('fallback');
        return;
      }
      this.showProblem(err);
      return;
    }
    // Only one camera: no switch button, but its place is kept so the shutter stays centered.
    // (A failure here must never close the camera.)
    try {
      const cams = (await navigator.mediaDevices.enumerateDevices?.() ?? []).filter((d) => d.kind === 'videoinput');
      this.switchBtn.element.style.visibility = cams.length < 2 ? 'hidden' : '';
    } catch { /* keep the button */ }
  }

  /** What to ask the camera for, from the best to the simplest. */
  constraints() {
    const facingMode = { ideal: this.facing };
    return [
      { video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false },
      { video: { facingMode, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false },
      { video: true, audio: false },
    ];
  }

  /** Start the camera at the current level, going down a level each time it fails. */
  async start() {
    this.stop();
    const all = this.constraints();
    let lastErr = null;
    // NotReadableError = the camera is still held (by the stream just stopped, which old Android
    // releases late, or by another app): wait and ask again, a few times, before going simpler.
    for (; this.level < all.length; this.level++) {
      for (let attempt = 0; attempt < 3 && !this.stream; attempt++) {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia(all[this.level]);
        } catch (err) {
          lastErr = err;
          if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') throw err;
          if (err?.name !== 'NotReadableError' && err?.name !== 'AbortError' && err?.name !== 'TrackStartError') break;
          await wait(900);
          if (this._closing) throw err;
        }
      }
      if (this.stream) break;
    }
    if (!this.stream) throw lastErr ?? new Error('no camera');
    const stream = this.stream;
    // The camera stopped by itself (not by us): try again, simpler.
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => { if (this.stream === stream && !this._closing) this.recover(); });
    }
    this.video.srcObject = stream;
    this.video.classList.toggle('mirror', this.facing === 'user');
    this.gotImage = false;
    const seen = () => { this.gotImage = true; };
    this.video.addEventListener('loadeddata', seen, { once: true });
    this.video.addEventListener('playing', seen, { once: true });
    await this.video.play().catch(() => {});
    // No image at all after 6 s: simpler too.
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      if (this.stream === stream && !this.gotImage && !this.video.videoWidth && !this._closing) this.recover();
    }, 6000);
  }

  async recover() {
    if (this.recovering) return;
    if (this.level >= this.constraints().length - 1) { this.showProblem(new Error('camera stopped')); return; }
    this.recovering = true;
    this.level++;
    this.stop();
    await wait(900);               // let the tablet release the camera first
    try { if (!this._closing) await this.start(); } catch (err) { this.showProblem(err); }
    this.recovering = false;
  }

  /** The camera can't be used: say so in the dialog, with a button for the system picker. */
  showProblem(err) {
    this.stop();
    if (this._closing || this.problemEl) return;
    const pick = this.adopt(new IconButton({ icon: 'photo_library', variant: 'primary', size: 'l', label: t('choosePhotoInstead'), captionSide: true,
      onClick: async () => {
        const [file] = await pickFiles({ capture: 'environment' });
        if (file) this.close(file);
      } }));
    this.problemEl = h('div', { class: 'camera-problem' }, icon('no_photography'),
      h('div', {}, t('cameraProblem')), h('div', { class: 'camera-problem-detail' }, String(err?.name || err?.message || '')), pick);
    this.video.after(this.problemEl);
  }

  stop() {
    clearTimeout(this.watchdog);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  async switchCamera() {
    this.facing = this.facing === 'environment' ? 'user' : 'environment';
    this.level = 0;
    this.stop();
    await wait(600);
    try { await this.start(); } catch (err) { this.showProblem(err); }
  }

  async capture() {
    const v = this.video;
    // Old WebViews may report no size: ask the camera track, else the shown size.
    const set = this.stream?.getVideoTracks()[0]?.getSettings?.() ?? {};
    const w = v.videoWidth || set.width || v.clientWidth;
    const hh = v.videoHeight || set.height || v.clientHeight;
    if (!w || !hh) return;
    const canvas = h('canvas');
    canvas.width = w;
    canvas.height = hh;
    const g = canvas.getContext('2d');
    if (this.facing === 'user') { g.translate(canvas.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0, w, hh);
    animator.play(this.flash, [{ opacity: 0.9 }, { opacity: 0 }], { duration: 'normal' });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return;
    this.close(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  }
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
