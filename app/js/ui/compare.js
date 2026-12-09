// Before/after comparison with a divider slider and a loupe.
import { t } from '../i18n.js';

const $ = (id) => document.getElementById(id);
const ZOOM = 3;

export class CompareDialog {
  constructor() {
    this.dialog = $('compare');
    this.stage = $('compare-stage');
    this.before = $('compare-before');
    this.after = $('compare-after');
    this.slider = $('compare-slider');
    this.loupe = $('loupe');
    this.loupeOn = false;
    this.pos = { x: 0.5, y: 0.5 };

    this.slider.addEventListener('input', () => this.setSplit(Number(this.slider.value)));
    $('compare-close').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => this.reset());
    // Clicking the backdrop closes the dialog.
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    $('loupe-toggle').addEventListener('click', () => this.toggleLoupe());

    this.stage.addEventListener('pointerdown', (e) => {
      if (this.loupeOn) return;
      this.dragging = true;
      this.stage.setPointerCapture(e.pointerId);
      this.dragTo(e);
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (this.dragging) this.dragTo(e);
      if (this.loupeOn) this.moveLoupe(e);
    });
    this.stage.addEventListener('pointerup', () => { this.dragging = false; });
    this.stage.addEventListener('pointercancel', () => { this.dragging = false; });
    this.stage.addEventListener('keydown', (e) => this.onKey(e));
  }

  /**
   * @param {{name: string, beforeUrl: Promise<string>|string, afterUrl: string}} options
   */
  async open({ name, beforeUrl, afterUrl }) {
    $('compare-title').textContent = t('compare.title', { name });
    $('compare-loading').hidden = false;
    this.after.src = afterUrl;
    this.dialog.showModal();
    this.setSplit(50);
    this.slider.value = '50';
    this.slider.focus();
    try {
      this.before.src = await beforeUrl;
      await Promise.all([this.before.decode(), this.after.decode()]);
    } finally {
      $('compare-loading').hidden = true;
    }
  }

  reset() {
    this.loupeOn = false;
    this.loupe.hidden = true;
    $('loupe-toggle').setAttribute('aria-pressed', 'false');
    $('loupe-hint').hidden = true;
    this.before.removeAttribute('src');
    this.after.removeAttribute('src');
    this.onClose?.();
  }

  setSplit(percent) {
    this.split = percent;
    this.stage.style.setProperty('--split', `${percent}%`);
    this.slider.setAttribute('aria-valuetext', `${percent} %`);
  }

  imageRect() {
    return this.before.getBoundingClientRect();
  }

  dragTo(e) {
    const rect = this.imageRect();
    const stageRect = this.stage.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX, rect.left), rect.right);
    const percent = Math.round(((x - stageRect.left) / stageRect.width) * 100);
    this.slider.value = String(percent);
    this.setSplit(percent);
  }

  toggleLoupe() {
    this.loupeOn = !this.loupeOn;
    $('loupe-toggle').setAttribute('aria-pressed', String(this.loupeOn));
    $('loupe-hint').hidden = !this.loupeOn;
    this.loupe.hidden = !this.loupeOn;
    if (this.loupeOn) {
      this.renderLoupe();
      this.stage.focus();
    }
  }

  moveLoupe(e) {
    const rect = this.imageRect();
    this.pos = {
      x: Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1),
      y: Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1),
    };
    this.renderLoupe();
  }

  onKey(e) {
    if (!this.loupeOn) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    this.pos = { x: Math.min(Math.max(this.pos.x + m[0], 0), 1), y: Math.min(Math.max(this.pos.y + m[1], 0), 1) };
    this.renderLoupe();
  }

  /** Shows the image under the loupe magnified: before left of the divider, after right of it. */
  renderLoupe() {
    const rect = this.imageRect();
    const stageRect = this.stage.getBoundingClientRect();
    const px = rect.left - stageRect.left + this.pos.x * rect.width;
    const py = rect.top - stageRect.top + this.pos.y * rect.height;
    const splitX = (this.split / 100) * stageRect.width;
    const img = px < splitX ? this.before : this.after;
    const size = this.loupe.offsetWidth || 160;
    const bgW = rect.width * ZOOM;
    const bgH = rect.height * ZOOM;
    this.loupe.style.setProperty('left', `${px}px`);
    this.loupe.style.setProperty('top', `${py}px`);
    this.loupe.style.setProperty('background-image', `url("${img.currentSrc || img.src}")`);
    this.loupe.style.setProperty('background-size', `${bgW}px ${bgH}px`);
    this.loupe.style.setProperty('background-position', `${size / 2 - this.pos.x * bgW}px ${size / 2 - this.pos.y * bgH}px`);
  }
}
