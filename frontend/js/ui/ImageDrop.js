import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon, pickFiles } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { takePhoto } from './Camera.js';
import { Lightbox } from './dialogs.js';

/** Make an element accept image files dropped from the desktop. */
export function acceptFileDrop(component, el, onFiles) {
  component.listen(el, 'dragover', (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    el.classList.add('file-hover');
  });
  component.listen(el, 'dragleave', () => el.classList.remove('file-hover'));
  component.listen(el, 'drop', (e) => {
    e.preventDefault();
    el.classList.remove('file-hover');
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) onFiles(files);
  });
}

/**
 * A single image slot (profile picture, container picture).
 * Click to pick, drop a file on it, or paste. Shows a remove button when filled.
 */
export class ImageDrop extends Component {
  render() {
    const { shape = 'circle', emptyIcon = 'add_a_photo' } = this.props;
    this.img = h('img', { alt: '', draggable: 'false' });
    this.emptyEl = h('div', { class: 'image-drop-empty' }, icon(emptyIcon), h('span', { class: 'ui-label' }, this.props.caption ?? t('photo')));
    this.clearBtn = h('button', { type: 'button', class: 'btn btn-accent btn-s image-drop-clear', 'aria-label': t('remove'), 'data-tip': t('remove') }, icon('close'));
    // Take a photo with the camera, or pick an image file.
    this.cameraBtn = h('button', { type: 'button', class: 'btn btn-primary btn-s image-drop-camera', 'aria-label': t('takePhoto'), 'data-tip': t('takePhoto') }, icon('photo_camera'));
    this.fileBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-s image-drop-file', 'aria-label': t('chooseImage'), 'data-tip': t('chooseImage') }, icon('image'));
    this.zoomHint = h('span', { class: 'image-drop-zoom', 'aria-hidden': 'true' }, icon('zoom_in'));
    const el = h('div', { class: ['image-drop', `image-drop-${shape}`], role: 'button', tabindex: '0', 'aria-label': this.props.caption ?? t('photo') },
      this.img, this.emptyEl, this.zoomHint, h('div', { class: 'image-drop-tools' }, this.cameraBtn, this.fileBtn), this.clearBtn);

    const pick = async () => { const [file] = await pickFiles(); if (file) this._take(file); };
    this.listen(this.cameraBtn, 'click', async (e) => {
      e.stopPropagation();
      const file = await takePhoto();
      if (file) this._take(file);
    });
    this.listen(this.fileBtn, 'click', (e) => { e.stopPropagation(); pick(); });
    // Empty: pick an image. Filled: show it big.
    this.listen(el, 'click', (e) => {
      if (e.target.closest('.image-drop-clear, .image-drop-tools')) return;
      if (this.src) Lightbox.show([this.src]);
      else pick();
    });
    this.listen(el, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') el.click(); });
    this.listen(this.clearBtn, 'click', () => {
      this.setSrc(null);
      this.props.onClear?.();
    });
    acceptFileDrop(this, el, ([file]) => this._take(file));
    this.el = el;
    this.setSrc(this.props.src ?? null);
    return el;
  }

  _take(file) {
    this.setSrc(URL.createObjectURL(file));
    animator.play(this.element, 'pulse');
    this.props.onFile?.(file);
  }

  setSrc(src) {
    this.src = src;
    this.element.classList.toggle('has-image', Boolean(src));
    if (src) this.img.src = src; else this.img.removeAttribute('src');
  }
}
