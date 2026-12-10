// untraced: application entry point. Wires the settings panel, the image
// list, the worker pool and the export functions together.
import { FORMATS } from './core/formats.js';
import { detectLanguage, setLanguage, getLanguage, t, onLanguageChange, formatBytes, formatPercent, formatNumber } from './i18n.js';
import { WorkerPool, defaultPoolSize } from './pool.js';
import { buildSource, detectType } from './sources.js';
import { loadSettings, saveSettings, watermarkSettings, workerSettings } from './settings-store.js';
import { SettingsPanel } from './ui/settings.js';
import { ExhibitList, traceOutcome } from './ui/exhibits.js';
import { setupThemeSwitch } from './ui/theme.js';
import { CompareDialog } from './ui/compare.js';
import { setupEditor } from './ui/editor.js';
import { setupInput } from './ui/input.js';
import { announce, toast } from './ui/announce.js';
import { buildCombinedPdf, buildZip, copyToClipboard, downloadBlob, outputNames } from './exporter.js';

const $ = (id) => document.getElementById(id);

const state = {
  settings: loadSettings(),
  settingsVersion: 0,
  items: [],
  nextId: 1,
  busy: false,
};

const pool = new WorkerPool(new URL('./worker/process.worker.js', import.meta.url), defaultPoolSize());

/* ------------------------------------------------------------- helpers -- */

const itemById = (id) => state.items.find((i) => i.id === id);
const signature = (item) => `${state.settingsVersion}:${item.version}`;
const isStale = (item) => !!item.result && item.resultSig !== signature(item);
const needsWork = (item) => item.status !== 'inspecting' && item.status !== 'unreadable' && (!item.result || isStale(item) || item.status === 'error');

function render() {
  for (const item of state.items) {
    if (item.status === 'done') item.stale = isStale(item);
  }
  const names = outputNames(state.items, state.settings);
  for (const item of state.items) item.outputName = names.get(item.id);
  list.sync(state.items, state.settings);

  const pending = state.items.filter(needsWork).length;
  const convert = $('convert');
  convert.textContent = pending ? t('list.convert', pending) : t('list.convertNone');
  convert.disabled = state.busy || !pending;
  const results = state.items.filter((i) => i.result);
  $('download-zip').disabled = state.busy || !results.length;
  const combined = state.settings.format === 'pdf' && state.settings.pdfMode === 'combined';
  $('download-pdf').hidden = !combined;
  $('download-pdf').disabled = state.busy || !results.some((i) => i.result?.jpeg);
  const animated = state.settings.format === 'gif' && state.settings.gifMode === 'animated';
  $('download-gif').hidden = !animated;
  $('download-gif').disabled = state.busy || state.animating || !results.some((i) => i.result?.frame) || state.items.some(isStale);
  $('clear').disabled = state.busy || !state.items.length;
  $('empty').hidden = state.items.length > 0;
  $('dropzone').classList.toggle('is-compact', state.items.length > 0);
  document.body.classList.toggle('has-items', state.items.length > 0);
  $('exhibit-count').textContent = state.items.length ? String(state.items.length) : '';
}

/* -------------------------------------------------------------- adding -- */

async function isAnimatedGif(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let frames = 0;
  for (let i = 0; i < bytes.length - 2; i++) {
    // Graphic Control Extension: one per frame in animated GIFs.
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04 && ++frames > 1) return true;
  }
  return false;
}

async function addFiles(files) {
  const added = [];
  let skipped = 0;
  for (const file of files) {
    const type = await detectType(file).catch(() => null);
    if (!type) {
      skipped++;
      continue;
    }
    const item = {
      id: state.nextId++,
      file,
      name: file.name || `image-${state.nextId}`,
      size: file.size,
      type,
      status: 'inspecting',
      progress: 0,
      version: 0,
      qualityOverride: null,
      edits: null,
    };
    state.items.push(item);
    added.push(item);
  }
  if (added.length) announce(t('list.added', added.length));
  if (skipped) toast(t('list.skipped', skipped));
  render();
  if (added.length) $('exhibits').scrollIntoView({ behavior: 'smooth', block: 'start' });
  await Promise.all(added.map(inspectItem));
}

async function inspectItem(item) {
  try {
    if (item.type === 'gif') item.animated = await isAnimatedGif(item.file);
    const { source, transfer } = await buildSource(item.file, item.type);
    const info = await pool.run('inspect', { source, type: item.type }, { transfer });
    if (!state.items.includes(item)) return;
    item.inspect = info;
    item.thumbUrl = URL.createObjectURL(info.thumb);
    item.status = 'ready';
  } catch (error) {
    item.status = 'unreadable';
    item.error = error.message;
  }
  render();
}

/* ---------------------------------------------------------- converting -- */

async function processItem(item) {
  const sig = signature(item);
  item.status = 'processing';
  item.progress = 0.05;
  render();
  const { source, transfer } = await buildSource(item.file, item.type);
  const settings = workerSettings(state.settings, item.qualityOverride ?? undefined);
  const result = await pool.run('process', {
    source,
    type: item.type,
    settings,
    edits: item.edits,
    watermark: watermarkSettings(state.settings),
  }, {
    transfer,
    onProgress: (p) => {
      item.progress = p;
      list.update(item, state.items.indexOf(item), state.settings);
    },
  });
  if (item.result) {
    URL.revokeObjectURL(item.result.url);
    if (item.result.previewUrl) URL.revokeObjectURL(item.result.previewUrl);
  }
  const fmt = FORMATS[settings.format];
  const blob = new Blob([result.bytes], { type: fmt.mime });
  item.result = {
    format: settings.format,
    blob,
    url: URL.createObjectURL(blob),
    size: blob.size,
    width: result.width,
    height: result.height,
    quality: result.quality,
    reached: result.reached,
    capped: result.capped,
    meta: settings.meta,
    metaWritten: result.metaWritten || [],
    jpeg: result.jpeg,
    frame: result.frame || null,
    previewBlob: result.previewBlob,
    previewUrl: result.previewBlob ? URL.createObjectURL(result.previewBlob) : null,
  };
  item.resultSig = sig;
  item.status = 'done';
  item.progress = 1;
  item.cleared = true;
}

async function convertAll() {
  const queue = state.items.filter(needsWork);
  if (!queue.length || state.busy) return;
  state.busy = true;
  $('summary').hidden = true;
  $('summary-final').textContent = '';
  for (const item of queue) {
    item.status = 'queued';
    item.progress = 0;
    item.cleared = false;
  }
  const progress = $('progress');
  progress.hidden = false;
  let done = 0;
  const updateProgress = () => {
    const total = queue.length;
    const sum = queue.reduce((n, i) => n + (i.status === 'done' || i.status === 'error' ? 1 : i.progress || 0), 0);
    $('progress-bar').style.setProperty('width', `${Math.round((sum / total) * 100)}%`);
    $('progress-text').textContent = t('list.progress', { done, total });
  };
  updateProgress();
  render();

  let maxDelay = 0;
  await Promise.all(queue.map(async (item) => {
    try {
      await processItem(item);
      render();
      maxDelay = Math.max(maxDelay, list.playClearEffect(item));
    } catch (error) {
      item.status = 'error';
      item.error = error.message;
      render();
    }
    done++;
    updateProgress();
  }));

  state.busy = false;
  $('progress-text').textContent = t('list.finished');
  setTimeout(() => { progress.hidden = true; }, 1500);
  render();
  showSummary(maxDelay);
  announce(t('list.finished'));
}

const CHECK_SVG = '<svg class="check" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="1" y="1" width="18" height="18" rx="2" fill="#FFC400"/><path d="m5.5 10.5 3 3 6-7" fill="none" stroke="#16233F" stroke-width="2.2"/></svg>';

function showSummary(delaySeconds = 0) {
  const done = state.items.filter((i) => i.result && i.cleared);
  if (!done.length) return;
  let removed = 0;
  let kept = 0;
  let withLocation = 0;
  let locationKept = 0;
  for (const item of done) {
    const traces = item.inspect?.traces || [];
    for (const trace of traces) {
      const outcome = traceOutcome(trace, item.result);
      if (outcome === 'removed') removed++;
      else kept++;
      if (trace.kind === 'location') {
        withLocation++;
        if (outcome !== 'removed') locationKept++;
      }
    }
  }
  const before = done.reduce((n, i) => n + i.size, 0);
  const after = done.reduce((n, i) => n + i.result.size, 0);

  $('summary-location-figure').textContent = t('summary.locationFigure', withLocation, done.length);
  const loc = $('summary-location');
  loc.textContent = t('summary.locationLabel', withLocation, done.length, locationKept);
  $('tile-location').classList.toggle('has-location', withLocation > 0);
  $('summary-traces-figure').textContent = formatNumber(removed);
  $('summary-traces').textContent = t('summary.tracesLabel', removed, kept);
  $('summary-saved-figure').textContent = after <= before ? `−${formatBytes(before - after)}` : `+${formatBytes(after - before)}`;
  $('summary-saved').textContent = after <= before
    ? t('summary.savedLabel', { percent: formatPercent((after - before) / before) })
    : t('summary.grewLabel');
  $('summary').hidden = false;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => {
    const final = $('summary-final');
    final.innerHTML = `${CHECK_SVG}<span></span>`;
    final.lastChild.textContent = !kept ? t('summary.allRemoved') : removed ? t('summary.someKept') : t('summary.allKept');
    announce(`${$('summary-location-figure').textContent} ${loc.textContent}. ${final.textContent}.`);
  }, reduce ? 0 : (delaySeconds + 0.5) * 1000);
}

/* ------------------------------------------------------------- actions -- */

function removeItem(id) {
  const index = state.items.findIndex((i) => i.id === id);
  if (index < 0) return;
  const [item] = state.items.splice(index, 1);
  for (const url of [item.thumbUrl, item.result?.url, item.result?.previewUrl, item.previewUrl, item.basePreviewUrl]) if (url) URL.revokeObjectURL(url);
  render();
  // Keep keyboard focus in the list.
  const next = list.views.get(state.items[Math.min(index, state.items.length - 1)]?.id);
  (next?.remove || $('pick-files')).focus();
}

function clearAll() {
  for (const item of [...state.items]) {
    for (const url of [item.thumbUrl, item.result?.url, item.result?.previewUrl, item.previewUrl, item.basePreviewUrl]) if (url) URL.revokeObjectURL(url);
  }
  state.items = [];
  $('summary').hidden = true;
  render();
  $('pick-files').focus();
}

/** Moves an item in the list (order of ZIP, PDF and animated GIF). */
function placeItem(item, to) {
  const from = state.items.indexOf(item);
  if (from < 0 || to === from || to < 0 || to >= state.items.length) return false;
  state.items.splice(from, 1);
  state.items.splice(to, 0, item);
  render();
  announce(t('item.moved', { name: item.name, n: to + 1 }));
  return true;
}

function moveItem(id, delta) {
  const item = itemById(id);
  if (!item || !placeItem(item, state.items.indexOf(item) + delta)) return;
  const view = list.views.get(id);
  // Keep focus on the arrow; at the end of the list use the other one.
  const button = delta < 0 ? (view.up.disabled ? view.down : view.up) : (view.down.disabled ? view.up : view.down);
  button.focus();
}

function moveItemTo(id, targetId) {
  const item = itemById(id);
  const target = itemById(targetId);
  if (item && target) placeItem(item, state.items.indexOf(target));
}

function downloadItem(id) {
  const item = itemById(id);
  if (item?.result) downloadBlob(item.result.blob, item.outputName);
}

async function copyItem(id) {
  const item = itemById(id);
  if (!item?.result) return;
  try {
    const how = await copyToClipboard(item);
    toast(how === 'png' ? t('item.copiedPng') : t('item.copied'));
  } catch {
    toast(t('item.copyFailed'));
  }
}

/** Preview of the original (oriented, max 2048 px), rendered by the worker on demand. */
async function originalPreviewUrl(item) {
  const key = JSON.stringify(item.edits || null);
  if (item.previewUrl && item.previewKey === key) return item.previewUrl;
  const { source, transfer } = await buildSource(item.file, item.type);
  const { blob } = await pool.run('preview', { source, edits: item.edits }, { transfer });
  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  item.previewUrl = URL.createObjectURL(blob);
  item.previewKey = key;
  return item.previewUrl;
}

function compareItem(id) {
  const item = itemById(id);
  if (!item?.result) return;
  const afterUrl = item.result.previewUrl || item.result.url;
  compare.onClose = () => list.views.get(id)?.compare.focus();
  compare.open({ name: item.name, beforeUrl: originalPreviewUrl(item), afterUrl });
}

function setQualityOverride(id, value) {
  const item = itemById(id);
  if (!item) return;
  item.qualityOverride = value;
  item.version++;
  render();
}

/* ---------------------------------------------------------------- init -- */

const list = new ExhibitList($('exhibit-list'), {
  remove: removeItem,
  move: moveItem,
  moveTo: moveItemTo,
  download: downloadItem,
  copy: copyItem,
  compare: compareItem,
  quality: setQualityOverride,
  edit: editItem,
  canEdit: true,
});
const compare = new CompareDialog();
const editor = setupEditor({
  // The editor draws every edit itself, so it starts from the unedited image.
  loadPreview: async (item) => {
    if (item.basePreviewUrl) return item.basePreviewUrl;
    const { source, transfer } = await buildSource(item.file, item.type);
    const { blob } = await pool.run('preview', { source, edits: null }, { transfer });
    item.basePreviewUrl = URL.createObjectURL(blob);
    return item.basePreviewUrl;
  },
  onApply: (item, edits) => {
    if (JSON.stringify(edits) === JSON.stringify(item.edits)) return;
    item.edits = edits;
    item.version++;
    render();
    announce(edits ? t('editor.applied', { name: item.name }) : t('editor.cleared', { name: item.name }));
  },
});

function editItem(id) {
  const item = itemById(id);
  if (!item?.inspect) return;
  editor.onClose = () => list.views.get(id)?.edit.focus();
  editor.open(item).catch((error) => {
    editor.dialog.close();
    toast(error.message);
  });
}

setLanguage(detectLanguage(), { save: false });
setupThemeSwitch();

// Settings that change only how finished results are combined or named.
const LIST_ONLY_KEYS = new Set(['pattern', 'preset', 'pdfMode', 'gifDelay', 'gifPlays', 'gifFit', 'gifDither']);

const panel = new SettingsPanel(state.settings, (settings, changed) => {
  state.settings = settings;
  saveSettings(settings);
  if (changed.some((k) => !LIST_ONLY_KEYS.has(k))) state.settingsVersion++;
  render();
});
state.settings = panel.settings;


setupInput(addFiles);

$('convert').addEventListener('click', convertAll);
$('clear').addEventListener('click', clearAll);
$('download-zip').addEventListener('click', async () => {
  announce(t('list.zipping'));
  const zip = await buildZip(state.items, state.settings);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(zip, `untraced-${stamp}.zip`);
});
$('download-pdf').addEventListener('click', () => {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadBlob(buildCombinedPdf(state.items), `untraced-${stamp}.pdf`);
});

$('download-gif').addEventListener('click', async () => {
  const frames = state.items.filter((i) => i.result?.frame).map((i) => i.result.frame);
  if (!frames.length) return;
  const s = state.settings;
  state.animating = true;
  render();
  announce(t('list.animating', frames.length));
  try {
    const { bytes } = await pool.run('animate', {
      frames,
      settings: { ...workerSettings(s), gifDelay: s.gifDelay, gifPlays: s.gifPlays, gifFit: s.gifFit, gifDither: s.gifDither },
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([bytes], { type: 'image/gif' }), `untraced-${stamp}.gif`);
  } catch (error) {
    toast(t('list.animateFailed'));
    console.error(error);
  } finally {
    state.animating = false;
    render();
  }
});

$('lang-toggle').addEventListener('click', () => setLanguage(getLanguage() === 'de' ? 'en' : 'de'));
onLanguageChange(() => {
  render();
  $('convert').textContent = state.items.filter(needsWork).length ? t('list.convert', state.items.filter(needsWork).length) : t('list.convertNone');
});

const privacy = $('privacy');
$('privacy-open').addEventListener('click', () => privacy.showModal());
$('privacy-close').addEventListener('click', () => privacy.close());
privacy.addEventListener('click', (e) => { if (e.target === privacy) privacy.close(); });
privacy.addEventListener('close', () => $('privacy-open').focus());

const settingsToggle = $('settings-toggle');
settingsToggle.addEventListener('click', () => {
  const open = settingsToggle.getAttribute('aria-expanded') !== 'true';
  settingsToggle.setAttribute('aria-expanded', String(open));
  $('settings').classList.toggle('is-open', open);
});

render();

// Offline support. The service worker is skipped on localhost during development
// unless ?sw is given, so code changes show up without cache clearing.
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offerUpdate = (worker) => {
      toast(t('app.update'), {
        action: t('app.reload'),
        duration: 0,
        onAction: () => worker.postMessage('skipWaiting'),
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
      });
    });
  }).catch(() => {});
  // Reload only when an update takes over, not on the very first install.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
}

// Exposed for the end-to-end tests and for curious developers.
window.untraced = { state };
