// The settings panel: renders the controls, keeps them in sync with the
// settings object and reports changes.
import { FORMATS, FORMAT_IDS } from '../core/formats.js';
import { BUILTIN_PRESETS, loadUserPresets, saveUserPresets } from '../core/presets.js';
import { applyPattern } from '../core/rename.js';
import { t, onLanguageChange } from '../i18n.js';
import { applyPreset, matchingBuiltin, toPreset } from '../settings-store.js';
import { clampDelay } from '../core/animate.js';
import { announce } from './announce.js';

const $ = (id) => document.getElementById(id);
const FORMAT_LABELS = { jpg: 'JPG', png: 'PNG', webp: 'WebP', avif: 'AVIF', gif: 'GIF', bmp: 'BMP', tiff: 'TIFF', ico: 'ICO', pdf: 'PDF' };

/** Settings that change the output files (as opposed to names only). */
const OUTPUT_KEYS = ['format', 'quality', 'targetEnabled', 'targetValue', 'resizeMode', 'resizeValue', 'upscaleFactor',
  'background', 'backgroundColor', 'pngMode', 'pngColors', 'metaMode', 'metaKeep',
  'wmEnabled', 'wmType', 'wmText', 'wmLogo', 'wmPosition', 'wmOpacity', 'wmSize'];
const WM_POSITIONS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const MAX_LOGO_BYTES = 1024 * 1024;
const SECTIONS_KEY = 'untraced.sections';

export function formatLabel(id) {
  return FORMAT_LABELS[id] || id.toUpperCase();
}

export class SettingsPanel {
  /**
   * @param {object} settings initial settings
   * @param {(settings: object, changedKeys: string[]) => void} onChange
   */
  constructor(settings, onChange) {
    this.settings = settings;
    this.onChange = onChange;
    this.form = $('settings-form');
    this.userPresets = loadUserPresets();
    this.renderFormats();
    this.renderPositions();
    this.renderPresets();
    this.writeControls();
    this.bind();
    this.setupSections();
    onLanguageChange(() => {
      this.renderPresets();
      this.labelPositions();
      this.updateDependent();
    });
  }

  renderFormats() {
    const grid = $('format-grid');
    for (const id of FORMAT_IDS) {
      const label = document.createElement('label');
      label.className = 'format-option';
      label.innerHTML = `<input type="radio" name="format" value="${id}"><span>${formatLabel(id)}</span>`;
      grid.append(label);
    }
  }

  renderPositions() {
    const grid = $('wm-positions');
    for (const id of WM_POSITIONS) {
      const label = document.createElement('label');
      label.className = 'position-option';
      label.dataset.pos = id;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'wmPosition';
      input.value = id;
      const mark = document.createElement('span');
      mark.setAttribute('aria-hidden', 'true');
      label.append(input, mark);
      grid.append(label);
    }
    this.labelPositions();
  }

  labelPositions() {
    for (const label of document.querySelectorAll('.position-option')) {
      const text = t(`wm.pos.${label.dataset.pos}`);
      label.querySelector('input').setAttribute('aria-label', text);
      label.title = text;
    }
  }

  renderPresets() {
    const select = $('preset');
    select.textContent = '';
    const custom = new Option(t('preset.custom'), 'custom');
    select.append(custom);
    const builtin = document.createElement('optgroup');
    builtin.label = t('preset.builtin');
    for (const p of BUILTIN_PRESETS) builtin.append(new Option(t(`preset.${p.id}`), p.id));
    select.append(builtin);
    if (this.userPresets.length) {
      const yours = document.createElement('optgroup');
      yours.label = t('preset.yours');
      this.userPresets.forEach((p, i) => yours.append(new Option(p.name, `user:${i}`)));
      select.append(yours);
    }
    select.value = this.settings.preset || 'custom';
    if (select.value !== this.settings.preset) select.value = 'custom';
    $('preset-delete').hidden = !String(select.value).startsWith('user:');
  }

  /** Copies settings into the form controls. */
  writeControls() {
    const s = this.settings;
    const f = this.form;
    f.elements.format.value = s.format;
    $('quality').value = s.quality;
    $('targetEnabled').checked = s.targetEnabled;
    $('targetKB').value = s.targetValue;
    $('resizeMode').value = s.resizeMode;
    $('resizeValue').value = s.resizeValue;
    $('upscaleFactor').value = String(s.upscaleFactor);
    f.elements.background.value = s.background;
    $('backgroundColor').value = s.backgroundColor;
    f.elements.pngMode.value = s.pngMode;
    $('pngColors').value = s.pngColors;
    f.elements.pdfMode.value = s.pdfMode;
    f.elements.gifMode.value = s.gifMode;
    $('gifDelay').value = s.gifDelay;
    $('gifPlays').value = String(s.gifPlays);
    $('gifFit').value = s.gifFit;
    $('gifDither').checked = s.gifDither;
    f.elements.metaMode.value = s.metaMode;
    for (const box of f.querySelectorAll('input[name="metaKeep"]')) box.checked = (s.metaKeep || []).includes(box.value);
    $('pattern').value = s.pattern;
    $('wmEnabled').checked = s.wmEnabled;
    f.elements.wmType.value = s.wmType;
    $('wmText').value = s.wmText;
    f.elements.wmPosition.value = s.wmPosition;
    $('wmOpacity').value = s.wmOpacity;
    $('wmSize').value = s.wmSize;
    this.updateDependent();
  }

  /** Reads the form controls into a new settings object. */
  readControls() {
    const f = this.form;
    const num = (el, fallback) => {
      const v = Number(el.value);
      return Number.isFinite(v) && v > 0 ? v : fallback;
    };
    return {
      ...this.settings,
      format: f.elements.format.value || 'jpg',
      quality: num($('quality'), 90),
      targetEnabled: $('targetEnabled').checked,
      targetValue: Math.round(num($('targetKB'), 400)),
      resizeMode: $('resizeMode').value,
      resizeValue: Math.round(num($('resizeValue'), 1600)),
      upscaleFactor: Number($('upscaleFactor').value) || 2,
      background: f.elements.background.value || 'transparent',
      backgroundColor: $('backgroundColor').value || '#ffffff',
      pngMode: f.elements.pngMode.value || 'lossless',
      pngColors: num($('pngColors'), 256),
      pdfMode: f.elements.pdfMode.value || 'single',
      gifMode: f.elements.gifMode.value || 'single',
      gifDelay: clampDelay($('gifDelay').value),
      gifPlays: Number($('gifPlays').value) || 0,
      gifFit: $('gifFit').value || 'fit',
      gifDither: $('gifDither').checked,
      metaMode: f.elements.metaMode.value || 'strip',
      metaKeep: [...f.querySelectorAll('input[name="metaKeep"]:checked')].map((box) => box.value),
      pattern: $('pattern').value,
      wmEnabled: $('wmEnabled').checked,
      wmType: f.elements.wmType.value || 'text',
      wmText: $('wmText').value,
      wmPosition: f.elements.wmPosition.value || 'br',
      wmOpacity: num($('wmOpacity'), 50),
      wmSize: num($('wmSize'), 20),
    };
  }

  bind() {
    const handle = () => {
      const next = this.readControls();
      // Picking a custom colour swatch implies the custom background.
      this.commit(next);
    };
    const ignored = new Set(['preset', 'preset-name', 'wm-logo-input']);
    this.form.addEventListener('input', (e) => {
      if (ignored.has(e.target.id)) return;
      if (e.target.id === 'backgroundColor') this.form.elements.background.value = 'custom';
      handle();
    });
    this.form.addEventListener('change', (e) => {
      if (ignored.has(e.target.id)) return;
      handle();
    });
    this.form.addEventListener('submit', (e) => e.preventDefault());

    $('preset').addEventListener('change', (e) => this.selectPreset(e.target.value));

    $('wm-logo-pick').addEventListener('click', () => $('wm-logo-input').click());
    $('wm-logo-input').addEventListener('change', async (e) => {
      e.stopPropagation();
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > MAX_LOGO_BYTES) {
        announce(t('wm.logoTooBig'));
        $('wm-logo-name').textContent = t('wm.logoTooBig');
        return;
      }
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      this.commit({ ...this.readControls(), wmLogo: url, wmLogoName: file.name, wmType: 'logo' });
      this.form.elements.wmType.value = 'logo';
    });

    for (const btn of document.querySelectorAll('.token')) {
      btn.addEventListener('click', () => {
        const input = $('pattern');
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.setRangeText(btn.dataset.token, start, end, 'end');
        input.focus();
        handle();
      });
    }

    $('preset-save').addEventListener('click', () => {
      $('preset-save-form').hidden = false;
      $('preset-name').value = '';
      $('preset-name').focus();
    });
    $('preset-save-cancel').addEventListener('click', () => {
      $('preset-save-form').hidden = true;
      $('preset-save').focus();
    });
    const confirmSave = () => {
      const name = $('preset-name').value.trim();
      if (!name) {
        $('preset-name').focus();
        return;
      }
      const existing = this.userPresets.findIndex((p) => p.name === name);
      const entry = { name, settings: toPreset(this.settings) };
      if (existing >= 0) this.userPresets[existing] = entry;
      else this.userPresets.push(entry);
      saveUserPresets(this.userPresets);
      this.settings.preset = `user:${existing >= 0 ? existing : this.userPresets.length - 1}`;
      this.renderPresets();
      $('preset-save-form').hidden = true;
      $('preset').focus();
      announce(t('preset.saved', { name }));
      this.onChange(this.settings, []);
    };
    $('preset-save-confirm').addEventListener('click', confirmSave);
    $('preset-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmSave();
      } else if (e.key === 'Escape') {
        $('preset-save-cancel').click();
      }
    });
    $('preset-delete').addEventListener('click', () => {
      const value = $('preset').value;
      if (!value.startsWith('user:')) return;
      const [removed] = this.userPresets.splice(Number(value.slice(5)), 1);
      saveUserPresets(this.userPresets);
      this.settings.preset = matchingBuiltin(this.settings)?.id || 'custom';
      this.renderPresets();
      $('preset').focus();
      announce(t('preset.deleted', { name: removed?.name || '' }));
      this.onChange(this.settings, []);
    });
  }

  /** Collapsible sections remember whether they are open. */
  setupSections() {
    let open = {};
    try {
      open = JSON.parse(localStorage.getItem(SECTIONS_KEY) || '{}') || {};
    } catch {
      open = {};
    }
    for (const details of document.querySelectorAll('.panel-fold')) {
      details.open = !!open[details.dataset.section];
      details.addEventListener('toggle', () => {
        open[details.dataset.section] = details.open;
        try {
          localStorage.setItem(SECTIONS_KEY, JSON.stringify(open));
        } catch {
          // Not remembered.
        }
      });
    }
  }

  selectPreset(value) {
    let preset = null;
    if (value.startsWith('user:')) preset = this.userPresets[Number(value.slice(5))]?.settings;
    else preset = BUILTIN_PRESETS.find((p) => p.id === value);
    if (!preset) {
      this.settings.preset = 'custom';
      this.renderPresets();
      return;
    }
    const next = applyPreset(this.settings, preset);
    next.preset = value;
    this.settings = next;
    this.writeControls();
    this.renderPresets();
    this.onChange(next, OUTPUT_KEYS);
  }

  commit(next) {
    const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(this.settings[k]));
    if (!changed.length) return;
    // A manual change leaves the preset unless it still matches a built-in one.
    if (changed.some((k) => OUTPUT_KEYS.includes(k))) {
      const current = this.settings.preset || 'custom';
      const match = matchingBuiltin(next);
      next.preset = current.startsWith('user:') ? 'custom' : match?.id || 'custom';
    }
    this.settings = next;
    this.renderPresets();
    this.updateDependent();
    this.onChange(next, changed);
  }

  /** Shows, hides and disables controls that depend on the format. */
  updateDependent() {
    const s = this.settings;
    const fmt = FORMATS[s.format];
    $('quality-out').textContent = `${s.quality}`;
    $('pngColors-out').textContent = `${s.pngColors}`;
    $('quality-row').hidden = !fmt.quality;
    $('quality-none').hidden = fmt.quality || s.format === 'png' && s.pngMode === 'palette';
    $('png-options').hidden = s.format !== 'png';
    $('png-colors-row').hidden = s.pngMode !== 'palette';
    $('pdf-options').hidden = s.format !== 'pdf';
    $('ico-note').hidden = s.format !== 'ico';
    $('gif-note').hidden = s.format !== 'gif';
    $('gif-options').hidden = s.format !== 'gif';
    $('gif-animation').hidden = s.gifMode !== 'animated';
    $('target-block').hidden = s.format === 'ico';
    $('target-ico').hidden = s.format !== 'ico';
    $('targetKB').disabled = !s.targetEnabled;
    $('target-field').classList.toggle('is-disabled', !s.targetEnabled);

    const ico = s.format === 'ico';
    $('resizeMode').disabled = ico;
    $('resize-value-field').hidden = ico || s.resizeMode === 'original' || s.resizeMode === 'upscale';
    $('resize-unit').textContent = s.resizeMode === 'percent' ? '%' : t('size.px');
    $('upscale-field').hidden = ico || s.resizeMode !== 'upscale';
    $('upscale-hint').hidden = ico || s.resizeMode !== 'upscale';
    $('size-ico').hidden = !ico;

    // Transparency
    const transparentInput = this.form.querySelector('input[name="background"][value="transparent"]');
    const noAlpha = fmt.alpha === 'none';
    transparentInput.disabled = noAlpha;
    $('bg-transparent-label').classList.toggle('is-disabled', noAlpha);
    const note = $('bg-note');
    if (noAlpha) {
      note.textContent = t('bg.noAlpha', { format: formatLabel(s.format) });
      note.hidden = false;
      note.classList.add('is-warning');
      if (s.background === 'transparent') this.form.elements.background.value = 'white';
    } else if (fmt.alpha === 'binary' && s.background === 'transparent') {
      note.textContent = t('bg.binary');
      note.hidden = false;
      note.classList.remove('is-warning');
    } else {
      note.hidden = true;
    }
    if (!noAlpha) this.form.elements.background.value = s.background;
    $('backgroundColor').disabled = false;

    // Traces (metadata)
    const mode = s.metaMode || 'strip';
    $('meta-default').hidden = mode !== 'strip';
    $('meta-strip-hint').hidden = mode !== 'strip';
    $('meta-select').hidden = mode !== 'select';
    $('meta-keep-hint').hidden = mode !== 'keep';
    const unsupported = $('meta-unsupported');
    unsupported.hidden = mode === 'strip';
    unsupported.textContent = fmt.keepMeta ? t('meta.unsupported') : t('meta.unsupportedNow', { format: formatLabel(s.format) });
    unsupported.classList.toggle('is-warning', !fmt.keepMeta);

    // Pattern example
    $('pattern-example').textContent = t('name.example', {
      example: `${applyPattern(s.pattern, { name: 'IMG_2041.HEIC', index: 0, total: 8, date: new Date(2024, 4, 17), width: 1600, height: 1200 })}.${fmt.ext}`,
    });

    // Watermark
    $('wm-options').hidden = !s.wmEnabled;
    $('wm-text-field').hidden = s.wmType !== 'text';
    $('wm-logo-field').hidden = s.wmType !== 'logo';
    $('wm-logo-name').textContent = s.wmLogo ? s.wmLogoName || t('wm.logo') : t('wm.logoNone');
    $('wmOpacity-out').textContent = `${s.wmOpacity} %`;
    $('wmSize-out').textContent = `${s.wmSize} %`;

    // Current values, shown on collapsed sections and the mobile toggle
    const parts = [formatLabel(s.format)];
    if (fmt.quality) parts.push(`${s.quality} %`);
    if (s.targetEnabled && !ico) parts.push(`≤ ${s.targetValue} KB`);
    if (s.format === 'gif' && s.gifMode === 'animated') parts.push(t('gif.animatedShort'));
    $('format-value').textContent = parts.join(' · ');
    $('size-value').textContent = this.sizeValue();
    const bg = noAlpha && s.background === 'transparent' ? 'white' : s.background;
    $('bg-value').textContent = t(`bg.${bg}`);
    $('wm-value').textContent = !s.wmEnabled ? t('wm.off')
      : s.wmType === 'logo' ? t('wm.logo') : t('wm.textValue', { text: String(s.wmText || '').trim() });
    $('name-value').textContent = s.pattern || '{name}';
    if (!ico && s.resizeMode !== 'original') parts.push(this.sizeValue());
    parts.push(`${t('meta.title')}: ${t(`meta.summary.${fmt.keepMeta ? mode : 'strip'}`)}`);
    $('settings-summary').textContent = parts.join(' · ');
  }

  sizeValue() {
    const s = this.settings;
    if (s.format === 'ico') return t('size.icoShort');
    switch (s.resizeMode) {
      case 'long': return `≤ ${s.resizeValue} px`;
      case 'width': return `${t('size.widthShort')} ≤ ${s.resizeValue} px`;
      case 'height': return `${t('size.heightShort')} ≤ ${s.resizeValue} px`;
      case 'percent': return `${s.resizeValue} %`;
      case 'upscale': return `${s.upscaleFactor}×`;
      default: return t('size.originalShort');
    }
  }
}
