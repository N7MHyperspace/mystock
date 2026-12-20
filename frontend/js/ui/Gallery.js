import { animator } from '../core/Animator.js';
import { Component } from '../core/Component.js';
import { h, icon, pickFiles } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { Lightbox } from './dialogs.js';
import { acceptFileDrop } from './ImageDrop.js';
import { takePhoto } from './Camera.js';

/** One picture of the gallery with "make profile" and "remove" buttons. */
class GalleryTile extends Component {
  render() {
    const { entry, gallery } = this.props;
    this.star = h('button', { type: 'button', class: 'btn btn-s btn-secondary tile-star', 'aria-label': t('setMainPhoto'), 'data-tip': t('setMainPhoto') }, icon('star'));
    const remove = h('button', { type: 'button', class: 'btn btn-s btn-accent tile-remove', 'aria-label': t('delete'), 'data-tip': t('delete') }, icon('delete'));
    const el = h('div', { class: 'gallery-tile' },
      h('img', { src: entry.url, alt: '', draggable: 'false', loading: 'lazy' }), this.star, remove);
    this.listen(this.star, 'click', (e) => { e.stopPropagation(); animator.play(this.star, 'success'); gallery.props.onStar(entry); });
    this.listen(remove, 'click', (e) => { e.stopPropagation(); gallery.props.onRemove(entry); });
    this.listen(el, 'click', () => gallery.openViewer(entry));
    return el;
  }

  setStarred(starred) {
    this.element.classList.toggle('starred', starred);
  }
}

/**
 * Grid of images plus an "add" tile. Entries are `{ key, url, ... }` objects
 * owned by the parent, which receives onAdd / onRemove / onStar callbacks.
 */
export class Gallery extends Component {
  render() {
    this.tiles = new Map();
    const add = h('button', { type: 'button', class: 'gallery-add', 'aria-label': t('addPhotos'), 'data-tip': t('addPhotos') }, icon('add_photo_alternate'), h('span', { class: 'ui-label' }, t('addPhotos')));
    this.listen(add, 'click', async () => {
      const files = await pickFiles({ multiple: true });
      if (files.length) this.props.onAdd(files);
    });
    const shoot = h('button', { type: 'button', class: 'gallery-add gallery-camera', 'aria-label': t('takePhoto'), 'data-tip': t('takePhoto') }, icon('photo_camera'), h('span', { class: 'ui-label' }, t('takePhoto')));
    this.listen(shoot, 'click', async () => {
      const file = await takePhoto();
      if (file) this.props.onAdd([file]);
    });
    this.grid = h('div', { class: 'gallery' }, shoot, add);
    acceptFileDrop(this, this.grid, (files) => this.props.onAdd(files));
    return this.grid;
  }

  setEntries(entries, starredKey) {
    void this.element;   // render first if needed (the tiles live in the grid)
    this.entries = entries;
    const keys = new Set(entries.map((e) => e.key));
    for (const [key, tile] of this.tiles) {
      if (!keys.has(key)) { this.tiles.delete(key); this.release(tile); animator.exit(tile.element, 'popOut'); }
    }
    for (const entry of entries) {
      let tile = this.tiles.get(entry.key);
      if (!tile) {
        tile = this.adopt(new GalleryTile({ entry, gallery: this }));
        this.tiles.set(entry.key, tile);
        tile.mount(this.grid, { animate: 'popIn', before: this.grid.lastElementChild });
      }
      tile.setStarred(entry.key === starredKey);
    }
  }

  openViewer(entry) {
    Lightbox.show(this.entries.map((e) => e.url), this.entries.indexOf(entry));
  }
}
