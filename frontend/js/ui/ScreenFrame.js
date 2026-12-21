/**
 * A frame around the whole screen saying what state the app is in ("EDIT MODE", "RANGER"):
 * four 8 px strips of chevrons in alternating colors, each with the word, all pointing
 * clockwise and (with animations on) gliding that way, so the frame seems to turn.
 * An overlay above everything: taps go through, the app keeps its size.
 *
 * shape 'rect': plain alternating rectangles, still (edit mode); 'chevron' (default): chevrons
 * pointing clockwise and gliding (put-away page).
 *
 *   const frame = new ScreenFrame({ text: 'RANGER', variant: 'tidy' });
 *   frame.show(); frame.hide();
 *
 * The strips are one horizontal strip turned 0°, 90°, 180° and 270° (CSS), so the chevrons of
 * each side point to the next corner clockwise.
 */
export class ScreenFrame {
  constructor({ text, variant, shape = 'chevron' }) {
    this.text = text;
    this.variant = variant;
    this.shape = shape;
    this.el = null;
  }

  build() {
    const frame = document.createElement('div');
    frame.className = `screen-frame screen-frame-${this.variant} screen-frame-${this.shape}`;
    frame.setAttribute('aria-hidden', 'true');
    // Enough chevrons for the longest side, plus two for the glide.
    const count = Math.ceil(Math.max(screen.width, screen.height, window.innerWidth, window.innerHeight) / 60) + 4;
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const strip = document.createElement('div');
      strip.className = `screen-frame-strip screen-frame-${side}`;
      const track = document.createElement('div');
      track.className = 'screen-frame-track';
      for (let i = 0; i < count; i++) {
        const s = document.createElement('span');
        s.className = i % 2 ? 'sf-b' : 'sf-a';
        s.textContent = this.text;
        track.appendChild(s);
      }
      strip.appendChild(track);
      frame.appendChild(strip);
    }
    document.body.appendChild(frame);
    return frame;
  }

  show() {
    if (!this.el) this.el = this.build();
    this.el.hidden = false;
  }

  hide() {
    if (this.el) this.el.hidden = true;
  }

  toggle(on) { if (on) this.show(); else this.hide(); }
}
