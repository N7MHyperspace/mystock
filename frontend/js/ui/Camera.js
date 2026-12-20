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
    try {
      await this.start();
      const cams = (await navigator.mediaDevices.enumerateDevices?.() ?? []).filter((d) => d.kind === 'videoinput');
      // Only one camera: no switch button, but its place is kept so the shutter stays centered.
      this.switchBtn.element.style.visibility = cams.length < 2 ? 'hidden' : '';
    } catch (err) {
      // No camera, permission refused, or not allowed here: use the system picker instead.
      console.warn('camera unavailable', err);
      if (err?.name === 'NotAllowedError') Toast.show('no_photography', { variant: 'accent', text: t('cameraDenied') });
      this.close('fallback');
    }
  }

  async start() {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: this.facing }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    this.video.classList.toggle('mirror', this.facing === 'user');
    await this.video.play().catch(() => {});
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  async switchCamera() {
    this.facing = this.facing === 'environment' ? 'user' : 'environment';
    try { await this.start(); } catch { /* keep the current one */ }
  }

  async capture() {
    const v = this.video;
    if (!v.videoWidth) return;
    const canvas = h('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const g = canvas.getContext('2d');
    if (this.facing === 'user') { g.translate(canvas.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0);
    animator.play(this.flash, [{ opacity: 0.9 }, { opacity: 0 }], { duration: 'normal' });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return;
    this.close(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  }
}
