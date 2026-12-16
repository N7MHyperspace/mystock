import { CONFIG } from '../config.js';
import { Component } from '../core/Component.js';
import { h, icon } from '../core/dom.js';

/**
 * Visual for an item (profile image or quantity-type icon) or a container
 * (image or icon on its palette color).
 */
export class Thumb extends Component {
  render() {
    this.el = h('div', { class: ['thumb', `thumb-${this.props.size ?? 'm'}`] });
    this.update(this.props);
    return this.el;
  }

  update({ item, container, room } = this.props) {
    const { api } = this.props.ctx;
    const el = this.el;
    el.replaceChildren();
    el.className = `thumb thumb-${this.props.size ?? 'm'}`;
    if (item) {
      if (item.profile_image) el.appendChild(h('img', { src: api.fileUrl(item.profile_image), alt: '', draggable: 'false', loading: 'lazy' }));
      else { el.classList.add('thumb-empty'); el.appendChild(icon(CONFIG.quantityIcons[item.quantity_type] ?? 'category')); }
    } else if (container || room) {
      const place = container ?? room;
      el.classList.add(`bg-c${place.color + 1}`);
      if (place.image) el.appendChild(h('img', { src: api.fileUrl(place.image), alt: '', draggable: 'false', loading: 'lazy' }));
      else el.appendChild(icon(place.icon));
    } else if (this.props.iconName) {
      el.appendChild(icon(this.props.iconName));
    }
  }
}
