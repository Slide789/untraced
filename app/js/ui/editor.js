// The editor dialog (v1.1): crop, rotate, flip, straighten and redact.
//
// The editor works on a preview (max. 2048 px) and renders every change on a
// canvas on the main thread, using the same geometry and redaction code as
// the worker. The full-size image is only processed when converting.
import { ASPECTS, constrainRect, fitAspect, geometrySize, hasEdits, toPixels } from '../core/geometry.js';
import { applyRedactions } from '../core/redact.js';
import { t } from '../i18n.js';
import { announce } from './announce.js';

const $ = (id) => document.getElementById(id);
const STEP = 0.01;

const emptyEdits = () => ({ rotate: 0, flipH: false, flipV: false, straighten: 0, aspect: 'free', crop: null, redactions: [] });
const clone = (e) => JSON.parse(JSON.stringify(e));

/* Rectangle transforms so crop and redactions follow 90° turns and flips. */
const rotRect = (r, dir) => (dir > 0
  ? { ...r, x: 1 - (r.y + r.h), y: r.x, w: r.h, h: r.w }
  : { ...r, x: r.y, y: 1 - (r.x + r.w), w: r.h, h: r.w });
const flipRect = (r, horizontal) => (horizontal ? { ...r, x: 1 - (r.x + r.w) } : { ...r, y: 1 - (r.y + r.h) });

export class Editor {
  /**
   * @param {{loadPreview: (item) => Promise<string>, onApply: (item, edits) => void}} options
   */
  constructor({ loadPreview, onApply }) {
    this.loadPreview = loadPreview;
    this.onApply = onApply;
    this.dialog = $('editor');
    this.canvas = $('editor-canvas');
    this.wrap = $('editor-canvas-wrap');
    this.cropBox = $('crop-box');
    this.redactLayer = $('redact-layer');
    this.tab = 'crop';
    this.selected = -1;
    this.bind();
  }

  async open(item) {
    this.item = item;
    this.edits = item.edits ? clone(item.edits) : emptyEdits();
    this.selected = -1;
    $('editor-title').textContent = t('editor.title', { name: item.name });
    this.dialog.showModal();
    $('editor-loading').hidden = false;
    this.source = null;
    try {
      const url = await this.loadPreview(item);
      const img = new Image();
      img.src = url;
      await img.decode();
      this.source = img;
    } finally {
      $('editor-loading').hidden = true;
    }
    this.syncControls();
    this.render();
  }

  bind() {
    for (const input of document.querySelectorAll('input[name="editor-tab"]')) {
      input.addEventListener('change', () => {
        this.tab = input.value;
        this.syncControls();
        this.render();
      });
    }
    $('editor-apply').addEventListener('click', () => {
      this.onApply(this.item, hasEdits(this.edits) ? clone(this.edits) : null);
      this.dialog.close();
    });
    $('editor-cancel').addEventListener('click', () => this.dialog.close());
    $('editor-reset').addEventListener('click', () => {
      this.edits = emptyEdits();
      this.selected = -1;
      this.syncControls();
      this.render();
      announce(t('editor.resetDone'));
    });
    this.dialog.addEventListener('close', () => this.onClose?.());

    $('editor-aspect').addEventListener('change', (e) => {
      this.edits.aspect = e.target.value;
      const size = this.size();
      this.edits.crop = this.edits.aspect === 'free' ? null : fitAspect(size.width, size.height, ASPECTS[this.edits.aspect]);
      this.syncControls();
      this.render();
    });
    $('rotate-left').addEventListener('click', () => this.rotate(-1));
    $('rotate-right').addEventListener('click', () => this.rotate(1));
    $('flip-h').addEventListener('click', () => this.flip(true));
    $('flip-v').addEventListener('click', () => this.flip(false));
    $('straighten').addEventListener('input', (e) => {
      this.edits.straighten = Number(e.target.value);
      $('straighten-out').textContent = `${this.edits.straighten}°`;
      this.render();
    });
    $('crop-reset').addEventListener('click', () => {
      this.edits.crop = null;
      this.edits.aspect = 'free';
      this.syncControls();
      this.render();
    });

    for (const input of document.querySelectorAll('input[name="redact-mode"]')) {
      input.addEventListener('change', () => {
        this.mode = input.value;
        if (this.selected >= 0) {
          this.edits.redactions[this.selected].mode = this.mode;
          this.render();
        }
        this.syncControls();
      });
    }
    $('redact-add').addEventListener('click', () => {
      this.edits.redactions.push({ x: 0.35, y: 0.4, w: 0.3, h: 0.2, mode: this.mode || 'black' });
      this.selected = this.edits.redactions.length - 1;
      this.render();
      this.redactLayer.children[this.selected]?.focus();
    });
    $('redact-clear').addEventListener('click', () => {
      this.edits.redactions = [];
      this.selected = -1;
      this.render();
    });

    // Pointer: crop box move/resize, redaction drawing/moving.
    this.wrap.addEventListener('pointerdown', (e) => this.pointerDown(e));
    this.wrap.addEventListener('pointermove', (e) => this.pointerMove(e));
    this.wrap.addEventListener('pointerup', () => this.pointerUp());
    this.wrap.addEventListener('pointercancel', () => this.pointerUp());

    this.cropBox.addEventListener('keydown', (e) => {
      if (!this.edits.crop) this.edits.crop = { x: 0, y: 0, w: 1, h: 1 };
      if (this.keyMove(e, this.edits.crop, true)) this.render();
    });
  }

  size() {
    return geometrySize(this.source.naturalWidth, this.source.naturalHeight, this.edits);
  }

  rotate(dir) {
    const e = this.edits;
    e.rotate = (e.rotate + (dir > 0 ? 90 : 270)) % 360;
    // Keep "flip after rotate": rotating a flipped image swaps the flip axis.
    [e.flipH, e.flipV] = [e.flipV, e.flipH];
    if (e.crop) e.crop = rotRect(e.crop, dir);
    e.redactions = e.redactions.map((r) => rotRect(r, dir));
    if (e.crop && ASPECTS[e.aspect]) {
      const size = this.size();
      e.crop = constrainRect(e.crop, { ...size, aspect: ASPECTS[e.aspect] });
    }
    this.render();
    announce(t('editor.rotated', { deg: e.rotate }));
  }

  flip(horizontal) {
    const e = this.edits;
    if (horizontal) e.flipH = !e.flipH;
    else e.flipV = !e.flipV;
    if (e.crop) e.crop = flipRect(e.crop, horizontal);
    e.redactions = e.redactions.map((r) => flipRect(r, horizontal));
    this.render();
  }

  syncControls() {
    const e = this.edits;
    document.querySelector(`input[name="editor-tab"][value="${this.tab}"]`).checked = true;
    $('editor-crop-panel').hidden = this.tab !== 'crop';
    $('editor-redact-panel').hidden = this.tab !== 'redact';
    $('editor-aspect').value = e.aspect || 'free';
    $('passport-note').hidden = e.aspect !== 'passport';
    $('straighten').value = String(e.straighten);
    $('straighten-out').textContent = `${e.straighten}°`;
    const mode = this.mode || 'black';
    document.querySelector(`input[name="redact-mode"][value="${mode}"]`).checked = true;
    $('redact-warning').hidden = mode === 'black';
    this.wrap.classList.toggle('is-redacting', this.tab === 'redact');
  }

  /** Draws the preview with geometry and redactions, and positions the overlays. */
  render() {
    if (!this.source) return;
    const e = this.edits;
    const sw = this.source.naturalWidth;
    const sh = this.source.naturalHeight;
    const size = geometrySize(sw, sh, e);
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    ctx.save();
    ctx.translate(size.width / 2, size.height / 2);
    ctx.scale(e.flipH ? -1 : 1, e.flipV ? -1 : 1);
    ctx.rotate(((e.rotate + e.straighten) * Math.PI) / 180);
    ctx.drawImage(this.source, -sw / 2, -sh / 2);
    ctx.restore();
    if (e.redactions.length) {
      const data = ctx.getImageData(0, 0, size.width, size.height);
      applyRedactions(data, e.redactions, toPixels);
      ctx.putImageData(data, 0, 0);
    }

    // Crop overlay
    const crop = e.crop || { x: 0, y: 0, w: 1, h: 1 };
    const pos = (el, r) => {
      el.style.setProperty('left', `${r.x * 100}%`);
      el.style.setProperty('top', `${r.y * 100}%`);
      el.style.setProperty('width', `${r.w * 100}%`);
      el.style.setProperty('height', `${r.h * 100}%`);
    };
    pos(this.cropBox, crop);
    this.cropBox.classList.toggle('is-passive', this.tab !== 'crop');
    this.cropBox.tabIndex = this.tab === 'crop' ? 0 : -1;
    const px = toPixels(crop, size.width, size.height);
    this.cropBox.setAttribute('aria-label', t('editor.cropBox', { w: px.w, h: px.h }));
    $('crop-size').textContent = `${px.w} × ${px.h} px`;

    // Redaction boxes and list
    this.redactLayer.textContent = '';
    const list = $('redact-list');
    list.textContent = '';
    e.redactions.forEach((r, i) => {
      const box = document.createElement('div');
      box.className = `redact-box${i === this.selected ? ' is-selected' : ''}`;
      box.tabIndex = this.tab === 'redact' ? 0 : -1;
      box.dataset.index = String(i);
      box.setAttribute('role', 'button');
      box.setAttribute('aria-label', t('editor.areaLabel', { n: i + 1, mode: t(`editor.mode.${r.mode}`) }));
      box.dataset.n = String(i + 1);
      pos(box, r);
      box.addEventListener('focus', () => {
        this.selected = i;
        for (const b of this.redactLayer.children) b.classList.toggle('is-selected', b === box);
      });
      box.addEventListener('keydown', (ev) => {
        if (ev.key === 'Delete' || ev.key === 'Backspace') {
          ev.preventDefault();
          this.removeRedaction(i);
          return;
        }
        if (this.keyMove(ev, r, false)) {
          this.render();
          this.redactLayer.children[i]?.focus();
        }
      });
      this.redactLayer.append(box);

      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = t('editor.area', { n: i + 1, mode: t(`editor.mode.${r.mode}`) });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-small btn-quiet';
      remove.textContent = t('item.remove');
      remove.setAttribute('aria-label', t('editor.removeArea', { n: i + 1 }));
      remove.addEventListener('click', () => this.removeRedaction(i));
      li.append(label, remove);
      list.append(li);
    });
    $('redact-clear').hidden = !e.redactions.length;
    this.redactLayer.classList.toggle('is-passive', this.tab !== 'redact');
  }

  removeRedaction(i) {
    this.edits.redactions.splice(i, 1);
    this.selected = -1;
    this.render();
    $('redact-add').focus();
  }

  /** Arrow keys move a rectangle, Shift + arrows resize it. Returns true if handled. */
  keyMove(e, rect, isCrop) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return false;
    e.preventDefault();
    const size = this.size();
    const next = e.shiftKey
      ? { ...rect, w: rect.w + d[0] * STEP, h: rect.h + d[1] * STEP }
      : { ...rect, x: rect.x + d[0] * STEP, y: rect.y + d[1] * STEP };
    const aspect = isCrop ? ASPECTS[this.edits.aspect] : null;
    Object.assign(rect, constrainRect(next, { ...size, aspect }));
    return true;
  }

  /* ------------------------------------------------------------ pointer -- */

  point(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1),
      y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1),
    };
  }

  pointerDown(e) {
    if (!this.source) return;
    const p = this.point(e);
    const target = e.target;
    if (this.tab === 'crop') {
      if (!this.edits.crop) this.edits.crop = { x: 0, y: 0, w: 1, h: 1 };
      const handle = target.dataset?.handle;
      if (handle) this.drag = { kind: 'resize', handle, start: p, rect: { ...this.edits.crop } };
      else if (target === this.cropBox) this.drag = { kind: 'move', start: p, rect: { ...this.edits.crop } };
      else this.drag = { kind: 'draw-crop', start: p };
    } else {
      const index = target.dataset?.index;
      if (index != null) {
        this.selected = Number(index);
        this.drag = { kind: 'move-red', start: p, rect: { ...this.edits.redactions[this.selected] }, index: this.selected };
      } else {
        this.edits.redactions.push({ x: p.x, y: p.y, w: 0, h: 0, mode: this.mode || 'black' });
        this.selected = this.edits.redactions.length - 1;
        this.drag = { kind: 'draw-red', start: p, index: this.selected };
      }
    }
    this.wrap.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  pointerMove(e) {
    if (!this.drag) return;
    const p = this.point(e);
    const d = this.drag;
    const size = this.size();
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    const span = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
    const aspect = ASPECTS[this.edits.aspect];
    if (d.kind === 'move') {
      this.edits.crop = constrainRect({ ...d.rect, x: d.rect.x + dx, y: d.rect.y + dy }, { ...size, aspect });
    } else if (d.kind === 'resize') {
      const r = d.rect;
      // The corner opposite the handle stays where it is.
      const anchor = { x: d.handle.includes('w') ? r.x + r.w : r.x, y: d.handle.includes('n') ? r.y + r.h : r.y };
      let rect = span(anchor, p);
      if (aspect) {
        const h = (rect.w * size.width) / aspect / size.height;
        rect = { ...rect, h, y: d.handle.includes('n') ? anchor.y - h : anchor.y };
      }
      this.edits.crop = constrainRect(rect, { ...size, aspect });
    } else if (d.kind === 'draw-crop') {
      let rect = span(d.start, p);
      if (aspect) rect = { ...rect, h: (rect.w * size.width) / aspect / size.height };
      this.edits.crop = constrainRect(rect, { ...size, aspect });
    } else if (d.kind === 'move-red') {
      Object.assign(this.edits.redactions[d.index], constrainRect({ ...d.rect, x: d.rect.x + dx, y: d.rect.y + dy }, { ...size, min: 0.005 }));
    } else if (d.kind === 'draw-red') {
      Object.assign(this.edits.redactions[d.index], span(d.start, p));
    }
    this.render();
  }

  pointerUp() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'draw-red') {
      const r = this.edits.redactions[d.index];
      // A click without dragging does not create an area.
      if (r.w < 0.01 || r.h < 0.01) {
        this.edits.redactions.splice(d.index, 1);
        this.selected = -1;
      }
      this.render();
    }
  }
}

/** Creates the editor and returns an object with open(item). */
export function setupEditor({ loadPreview, onApply }) {
  return new Editor({ loadPreview, onApply });
}
