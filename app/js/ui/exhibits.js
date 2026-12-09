// Renders the list of images ("exhibits"). Each item's DOM is created once
// and then updated in place, so keyboard focus is never lost while the
// worker reports progress.
import { FORMATS } from '../core/formats.js';
import { LARGE_IMAGE_PIXELS } from '../core/sizing.js';
import { mapLink, parseExifDate } from '../core/traces.js';
import { t, formatBytes, formatPercent, formatNumber, getLanguage } from '../i18n.js';

const CHECK_ICON = '<svg class="check" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="1" y="1" width="18" height="18" rx="2" fill="#FFC400"/><path d="m5.5 10.5 3 3 6-7" fill="none" stroke="#16233F" stroke-width="2.2"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatDims(w, h) {
  return `${formatNumber(w)} × ${formatNumber(h)}`;
}

function formatCaptureDate(value, offset) {
  const date = parseExifDate(value);
  if (!date) return value;
  const text = date.toLocaleString(getLanguage(), { dateStyle: 'medium', timeStyle: 'short' });
  return offset ? `${text} (UTC${offset})` : text;
}

/** Text for a trace, without its marker. */
export function describeTrace(trace) {
  switch (trace.kind) {
    case 'location':
      return trace.lat == null
        ? { label: t('trace.location'), value: t('trace.locationUnknown') }
        : { label: t('trace.location'), value: `${trace.lat.toFixed(5)}, ${trace.lon.toFixed(5)}` };
    case 'camera': {
      const parts = [trace.camera];
      if (trace.lens) parts.push(`${t('trace.lens')}: ${trace.lens}`);
      if (trace.serial) parts.push(`${t('trace.serial')}: ${trace.serial}`);
      return { label: t('trace.camera'), value: parts.filter(Boolean).join(' · ') };
    }
    case 'date':
      return { label: t('trace.date'), value: formatCaptureDate(trace.value, trace.offset) };
    case 'software':
      return { label: t('trace.software'), value: trace.value };
    default:
      return { label: t('trace.other'), value: trace.items.join(', ') };
  }
}

export class ExhibitList {
  /**
   * @param {HTMLOListElement} root
   * @param {object} handlers callbacks for item actions
   */
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers;
    this.views = new Map();
  }

  sync(items, settings) {
    const ids = new Set(items.map((i) => i.id));
    for (const [id, view] of this.views) {
      if (!ids.has(id)) {
        view.node.remove();
        this.views.delete(id);
      }
    }
    items.forEach((item, index) => {
      let view = this.views.get(item.id);
      if (!view) {
        view = this.create(item);
        this.views.set(item.id, view);
      }
      if (this.root.children[index] !== view.node) this.root.insertBefore(view.node, this.root.children[index] || null);
      this.update(item, index, settings);
    });
  }

  create(item) {
    const node = el('li', 'exhibit');
    node.dataset.id = item.id;
    const thumb = el('div', 'exhibit-thumb');
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    thumb.append(img);

    const body = el('div', 'exhibit-body');
    const head = el('div', 'exhibit-head');
    const no = el('span', 'exhibit-no');
    const name = el('h3', 'exhibit-name', item.name);
    const remove = el('button', 'btn btn-small btn-quiet exhibit-remove');
    remove.type = 'button';
    remove.addEventListener('click', () => this.handlers.remove(item.id));
    head.append(no, name, remove);

    const facts = el('dl', 'facts');
    const factBefore = el('div', 'fact');
    const factAfter = el('div', 'fact');
    const factSaving = el('div', 'fact fact-saving');
    for (const f of [factBefore, factAfter, factSaving]) f.append(el('dt'), el('dd'));
    facts.append(factBefore, factAfter, factSaving);

    const status = el('p', 'status-line');
    const progress = el('div', 'item-progress');
    progress.append(el('div'));
    progress.setAttribute('aria-hidden', 'true');
    const warnings = el('ul', 'warnings');

    const traces = el('div', 'traces');
    const tracesTitle = el('h4', 'traces-title');
    const traceList = el('ol', 'trace-list');
    const cleared = el('p', 'cleared');
    traces.append(tracesTitle, traceList, cleared);

    const actions = el('div', 'actions');
    const compare = el('button', 'btn btn-small');
    compare.type = 'button';
    compare.addEventListener('click', () => this.handlers.compare(item.id));
    const edit = el('button', 'btn btn-small');
    edit.type = 'button';
    edit.addEventListener('click', () => this.handlers.edit(item.id));
    const download = el('button', 'btn btn-small btn-primary');
    download.type = 'button';
    download.addEventListener('click', () => this.handlers.download(item.id));
    const copy = el('button', 'btn btn-small');
    copy.type = 'button';
    copy.addEventListener('click', () => this.handlers.copy(item.id));

    const override = el('div', 'quality-override');
    const overrideLabel = el('label', 'choice');
    const overrideCheck = el('input');
    overrideCheck.type = 'checkbox';
    const overrideText = el('span');
    overrideLabel.append(overrideCheck, overrideText);
    const overrideRange = el('input');
    overrideRange.type = 'range';
    overrideRange.min = '1';
    overrideRange.max = '100';
    const overrideOut = el('output');
    overrideCheck.addEventListener('change', () => this.handlers.quality(item.id, overrideCheck.checked ? Number(overrideRange.value) : null));
    overrideRange.addEventListener('input', () => {
      overrideOut.textContent = overrideRange.value;
      this.handlers.quality(item.id, Number(overrideRange.value));
    });
    override.append(overrideLabel, overrideRange, overrideOut);
    actions.append(download, compare, edit, copy, override);

    body.append(head, facts, status, progress, warnings, traces, actions);
    node.append(thumb, body);
    return {
      node, img, no, name, remove, factBefore, factAfter, factSaving, status, progress, warnings,
      tracesTitle, traceList, cleared, compare, edit, download, copy,
      override, overrideCheck, overrideText, overrideRange, overrideOut, traceKey: '',
    };
  }

  update(item, index, settings) {
    const v = this.views.get(item.id);
    const fmt = FORMATS[settings.format];
    v.node.dataset.status = item.status;
    v.no.textContent = t('item.exhibit', { n: String(index + 1).padStart(2, '0') });
    v.remove.textContent = t('item.remove');
    v.remove.setAttribute('aria-label', t('item.removeLabel', { name: item.name }));
    if (item.thumbUrl && v.img.src !== item.thumbUrl) v.img.src = item.thumbUrl;

    // Facts: before / after / change
    const [bDt, bDd] = v.factBefore.children;
    bDt.textContent = t('item.before');
    bDd.textContent = item.inspect
      ? `${formatDims(item.inspect.width, item.inspect.height)} · ${formatBytes(item.size)}`
      : formatBytes(item.size);
    const r = item.result;
    v.factAfter.hidden = !r;
    v.factSaving.hidden = !r;
    if (r) {
      const [aDt, aDd] = v.factAfter.children;
      aDt.textContent = `${t('item.after')} (${r.format.toUpperCase()}${r.quality != null ? `, ${r.quality} %` : ''})`;
      aDd.textContent = `${formatDims(r.width, r.height)} · ${formatBytes(r.size)}`;
      const [sDt, sDd] = v.factSaving.children;
      sDt.textContent = t('item.saving');
      const change = (r.size - item.size) / item.size;
      sDd.textContent = formatPercent(change);
      v.factSaving.classList.toggle('is-worse', change > 0);
    }

    // Status
    const statusText = {
      inspecting: t('item.inspecting'),
      ready: '',
      queued: t('item.queued'),
      processing: t('item.processing'),
      done: item.stale ? t('item.stale') : '',
      error: t('item.error'),
      unreadable: t('item.error'),
    }[item.status];
    v.status.textContent = statusText || '';
    v.status.hidden = !statusText;
    const failed = item.status === 'error' || item.status === 'unreadable';
    v.status.classList.toggle('is-error', failed);
    v.status.setAttribute('role', failed ? 'alert' : 'status');
    if (failed && item.error) v.status.textContent += ` ${t('item.errorDetail', { message: item.error })}`;
    v.progress.hidden = item.status !== 'processing' && item.status !== 'queued';
    v.progress.firstChild.style.setProperty('width', `${Math.round((item.progress || 0) * 100)}%`);

    // Warnings
    const warnings = [];
    if (item.inspect && item.inspect.width * item.inspect.height > LARGE_IMAGE_PIXELS) {
      warnings.push(t('item.large', { mp: Math.round((item.inspect.width * item.inspect.height) / 1e6) }));
    }
    if (item.type === 'gif' && item.animated) warnings.push(t('item.animated'));
    if (r && !r.reached) warnings.push(t('item.notReached'));
    if (r?.capped) warnings.push(t('item.capped'));
    const warningKey = warnings.join('|');
    if (v.warnings.dataset.key !== warningKey) {
      v.warnings.dataset.key = warningKey;
      v.warnings.textContent = '';
      for (const w of warnings) v.warnings.append(el('li', '', w));
    }

    this.renderTraces(item, v);

    // Actions
    const done = !!r;
    v.download.hidden = !done;
    v.copy.hidden = !done;
    v.compare.hidden = !done;
    v.download.textContent = t('item.download');
    v.download.setAttribute('aria-label', t('item.downloadLabel', { name: item.outputName || item.name }));
    v.compare.textContent = t('item.compare');
    v.copy.textContent = t('item.copy');
    v.edit.hidden = !this.handlers.canEdit || !item.inspect;
    v.edit.textContent = item.edits ? `${t('item.edit')} · ${t('item.edited')}` : t('item.edit');
    v.override.hidden = !fmt.quality || !item.inspect;
    v.overrideText.textContent = t('item.qualityOwn');
    v.overrideCheck.checked = item.qualityOverride != null;
    v.overrideRange.hidden = item.qualityOverride == null;
    v.overrideOut.hidden = item.qualityOverride == null;
    v.overrideRange.setAttribute('aria-label', t('item.qualityValue', { name: item.name }));
    if (item.qualityOverride == null) v.overrideRange.value = String(settings.quality);
    v.overrideOut.textContent = v.overrideRange.value;
  }

  renderTraces(item, v) {
    const traces = item.inspect?.traces;
    v.tracesTitle.hidden = !traces;
    if (!traces) {
      v.traceList.textContent = '';
      v.cleared.hidden = true;
      return;
    }
    v.tracesTitle.textContent = traces.length ? t('trace.title', traces.length) : t('trace.none');
    v.tracesTitle.classList.toggle('is-none', !traces.length);
    // Rebuild the list only when content or language changes, to keep focus on links.
    const key = `${getLanguage()}|${JSON.stringify(traces)}|${item.result?.dateKept}|${item.cleared}`;
    if (v.traceKey !== key) {
      v.traceKey = key;
      v.traceList.textContent = '';
      traces.forEach((trace, i) => {
        const li = el('li', `trace trace-${trace.kind}`);
        const marker = el('span', 'marker', String(i + 1));
        marker.setAttribute('aria-hidden', 'true');
        const text = el('span', 'trace-text');
        const { label, value } = describeTrace(trace);
        const strike = el('span', 'trace-strike');
        strike.append(el('span', 'trace-label', `${label}: `), el('span', 'trace-value', value));
        text.append(strike);
        const main = el('span', 'trace-main');
        main.append(text);
        li.append(marker, main);
        if (trace.kind === 'location' && trace.lat != null) {
          const a = el('a', 'trace-map', t('trace.map'));
          a.href = mapLink(trace.lat, trace.lon);
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.setAttribute('aria-label', t('trace.mapLabel'));
          main.append(a);
        }
        const state = el('span', 'trace-state');
        main.append(state);
        if (item.cleared) {
          const kept = trace.kind === 'date' && item.result?.dateKept;
          li.classList.add(kept ? 'is-kept' : 'is-removed');
          state.textContent = kept ? t('trace.kept') : t('trace.removed');
        }
        v.traceList.append(li);
      });
      v.cleared.innerHTML = `${CHECK_ICON}<span></span>`;
      v.cleared.lastChild.textContent = t('trace.allRemoved');
      v.cleared.classList.toggle('is-visible', !!item.cleared);
    }
    v.cleared.hidden = !item.cleared || !traces.length;
  }

  /**
   * The one effect: strikes through the traces of an item one after another,
   * then reveals "All traces removed". Without motion, the end state appears
   * immediately.
   */
  playClearEffect(item) {
    const v = this.views.get(item.id);
    if (!v) return 0;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = reduce ? 0 : 0.22;
    const lis = [...v.traceList.children];
    if (!lis.length) return 0;
    // Force the start state, then switch to removed in the next frame.
    lis.forEach((li) => li.classList.remove('is-removed', 'is-kept'));
    v.cleared.classList.remove('is-visible');
    v.cleared.hidden = false;
    void v.traceList.offsetWidth;
    lis.forEach((li, i) => {
      li.style.setProperty('--delay', `${i * step}s`);
      const kept = li.classList.contains('trace-date') && item.result?.dateKept;
      li.classList.add(kept ? 'is-kept' : 'is-removed');
      li.querySelector('.trace-state').textContent = kept ? t('trace.kept') : t('trace.removed');
    });
    v.cleared.style.setProperty('--delay', `${lis.length * step + (reduce ? 0 : 0.15)}s`);
    v.cleared.classList.add('is-visible');
    return lis.length * step;
  }
}
