// HEIC/HEIF decoder worker (classic worker, not a module).
//
// libheif is licensed under the LGPL. It is kept as separate, unmodified files
// in vendor/libheif and only loaded here, the first time a HEIC file is added.
/* global libheif */
importScripts('../../vendor/libheif/libheif.js');

let modulePromise;

function loadLibheif() {
  modulePromise ||= (async () => {
    const response = await fetch('../../vendor/libheif/libheif.wasm');
    const wasmBinary = await response.arrayBuffer();
    const instance = libheif({ wasmBinary });
    return instance && typeof instance.then === 'function' ? await instance : instance;
  })();
  return modulePromise;
}

function decodePrimary(lib, buffer) {
  const decoder = new lib.HeifDecoder();
  const images = decoder.decode(new Uint8Array(buffer));
  if (!images || !images.length) throw new Error('No image found in HEIC file');
  const image = images[0];
  const width = image.get_width();
  const height = image.get_height();
  const target = { data: new Uint8ClampedArray(width * height * 4), width, height };
  return new Promise((resolve, reject) => {
    image.display(target, (result) => {
      for (const img of images) img.free?.();
      if (!result) reject(new Error('HEIC decoding failed'));
      else resolve(result);
    });
  });
}

self.onmessage = async (event) => {
  const { id, buffer } = event.data;
  try {
    const lib = await loadLibheif();
    const { data, width, height } = await decodePrimary(lib, buffer);
    self.postMessage({ id, data, width, height }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
