// All the ways images get in: file picker, folder picker, drag and drop
// (including folders), paste, the OS "Open with" (File Handling API) and the
// Android share sheet (Share Target, via the service worker).
import { INPUT_EXTENSIONS } from '../core/formats.js';
import { t } from '../i18n.js';

const $ = (id) => document.getElementById(id);

/** Reads all files from a dropped directory entry, recursively. */
async function readEntry(entry, out) {
  if (entry.isFile) {
    out.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await readEntry(child, out);
    }
  }
}

async function filesFromDataTransfer(dt) {
  const items = [...(dt.items || [])].filter((i) => i.kind === 'file');
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length) {
    const out = [];
    for (const entry of entries) await readEntry(entry, out);
    return out;
  }
  return [...(dt.files || [])];
}

/**
 * @param {(files: File[]) => void} onFiles
 */
export function setupInput(onFiles) {
  const fileInput = $('file-input');
  const folderInput = $('folder-input');
  fileInput.accept = [...INPUT_EXTENSIONS, 'image/*'].join(',');
  $('pick-files').addEventListener('click', () => fileInput.click());
  $('pick-folder').addEventListener('click', () => folderInput.click());
  for (const input of [fileInput, folderInput]) {
    input.addEventListener('change', () => {
      onFiles([...input.files]);
      input.value = '';
    });
  }

  // Drag and drop anywhere on the page.
  const zone = $('dropzone');
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    zone.classList.add('is-dragging');
    $('dropzone-title').textContent = t('drop.active');
  });
  document.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) {
      zone.classList.remove('is-dragging');
      $('dropzone-title').textContent = t('drop.title');
    }
  });
  document.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  document.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    zone.classList.remove('is-dragging');
    $('dropzone-title').textContent = t('drop.title');
    onFiles(await filesFromDataTransfer(e.dataTransfer));
  });

  // Ctrl+V / Cmd+V
  document.addEventListener('paste', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.type === 'text') return;
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    // Pasted screenshots are all called "image.png"; give them distinct names.
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    onFiles(files.map((f, i) => (f.name && f.name !== 'image.png' ? f
      : new File([f], `pasted-${stamp}${files.length > 1 ? `-${i + 1}` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type }))));
  });

  // Desktop PWA: "Open with untraced" (File Handling API).
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files?.length) return;
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      onFiles(files);
    });
  }

  // Android PWA: files shared to untraced are parked by the service worker.
  if (new URLSearchParams(location.search).has('shared')) {
    receiveSharedFiles().then((files) => {
      if (files.length) onFiles(files);
      history.replaceState(null, '', location.pathname);
    });
  }
}

/** Collects files the service worker stored from a share-target request. */
async function receiveSharedFiles() {
  try {
    const cache = await caches.open('untraced-share');
    const requests = await cache.keys();
    const files = [];
    for (const req of requests) {
      const res = await cache.match(req);
      const blob = await res.blob();
      const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared-image');
      files.push(new File([blob], name, { type: blob.type }));
      await cache.delete(req);
    }
    return files;
  } catch {
    return [];
  }
}
