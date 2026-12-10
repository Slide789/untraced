import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as gifenc from '../../app/vendor/gifenc/gifenc.js';
import {
  animationSize, buildAnimatedGif, clampDelay, composeFrame, cropRgba, ditherToPalette, frameLayout, paletteSample, playsToRepeat,
} from '../../app/js/core/animate.js';
import { gifInfo } from '../shared/gif-info.js';

const solid = (width, height, [r, g, b, a = 255]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a; }
  return { data, width, height };
};
const gradient = (width, height) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    data[i] = (x * 255) / (width - 1); data[i + 1] = (y * 255) / (height - 1); data[i + 2] = 128; data[i + 3] = 255;
  }
  return { data, width, height };
};

test('three frames: frame count, delays and endless loop in the file', () => {
  const frames = [solid(40, 30, [255, 0, 0]), solid(40, 30, [0, 255, 0]), solid(40, 30, [0, 0, 255])];
  const info = gifInfo(buildAnimatedGif(gifenc, frames, { delay: 250, plays: 0 }));
  assert.equal(info.width, 40);
  assert.equal(info.height, 30);
  assert.equal(info.frames, 3);
  assert.deepEqual(info.delays, [250, 250, 250]);
  assert.equal(info.loop, 0, 'NETSCAPE loop count 0 = endless');
});

test('how often it plays maps to the loop block', () => {
  assert.equal(playsToRepeat(0), 0);
  assert.equal(playsToRepeat(1), -1);
  assert.equal(playsToRepeat(3), 2);
  const frames = [solid(4, 4, [0, 0, 0]), solid(4, 4, [255, 255, 255])];
  assert.equal(gifInfo(buildAnimatedGif(gifenc, frames, { plays: 1 })).loop, null, 'played once: no loop block');
  assert.equal(gifInfo(buildAnimatedGif(gifenc, frames, { plays: 3 })).loop, 2);
});

test('delays are limited to 20 ms … 10 s', () => {
  assert.equal(clampDelay(5), 20);
  assert.equal(clampDelay(99999), 10000);
  assert.equal(clampDelay('abc'), 500);
  assert.equal(clampDelay(333), 333);
});

test('transparent frames are written with a transparent index and restore to background', () => {
  const frames = [solid(8, 8, [255, 0, 0, 0]), solid(8, 8, [0, 0, 255])];
  const info = gifInfo(buildAnimatedGif(gifenc, frames, {}));
  assert.deepEqual(info.transparent, [true, true]);
  assert.deepEqual(info.disposal, [2, 2]);
});

test('dithering works and keeps the frame count', () => {
  const frames = [gradient(64, 48), gradient(64, 48)];
  const info = gifInfo(buildAnimatedGif(gifenc, frames, { dither: true, delay: 100 }));
  assert.equal(info.frames, 2);
  const palette = [[0, 0, 0], [255, 255, 255]];
  const grey = solid(10, 10, [128, 128, 128]);
  const index = ditherToPalette(grey.data, 10, 10, palette);
  const white = index.reduce((n, i) => n + i, 0);
  assert.ok(white > 35 && white < 65, `about half the pixels are white (${white})`);
});

test('fit: the whole image, centered; fill: covers and crops the middle', () => {
  assert.deepEqual(frameLayout(200, 100, 100, 100, 'fit'), { sx: 0, sy: 0, sw: 200, sh: 100, dx: 0, dy: 25, dw: 100, dh: 50 });
  assert.deepEqual(frameLayout(200, 100, 100, 100, 'fill'), { sx: 50, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 });
  assert.deepEqual(frameLayout(100, 100, 100, 100, 'fit'), { sx: 0, sy: 0, sw: 100, sh: 100, dx: 0, dy: 0, dw: 100, dh: 100 });
});

test('composing a frame fills the background and pastes the image', () => {
  const src = solid(2, 1, [255, 0, 0]);
  const out = composeFrame(4, 3, [0, 0, 255], src.data, 2, 1, 1, 1);
  const px = (x, y) => Array.from(out.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4));
  assert.deepEqual(px(0, 0), [0, 0, 255, 255]);
  assert.deepEqual(px(1, 1), [255, 0, 0, 255]);
  assert.deepEqual(px(3, 1), [0, 0, 255, 255]);
  assert.deepEqual(Array.from(composeFrame(1, 1, null, new Uint8ClampedArray(0), 0, 0, 0, 0)), [0, 0, 0, 0]);
  const crop = cropRgba(gradient(4, 4).data, 4, { sx: 1, sy: 1, sw: 2, sh: 2 });
  assert.equal(crop.length, 16);
  assert.equal(crop[0], 85);
});

test('the animation takes the first frame’s size, at most 1920 px', () => {
  assert.deepEqual(animationSize({ width: 640, height: 480 }), { width: 640, height: 480 });
  assert.deepEqual(animationSize({ width: 4000, height: 3000 }), { width: 1920, height: 1440 });
});

test('the palette sample takes pixels from every frame', () => {
  const sample = paletteSample([solid(100, 100, [255, 0, 0]).data, solid(100, 100, [0, 0, 255]).data], 1000);
  assert.ok(sample.length / 4 <= 1002);
  let red = 0; let blue = 0;
  for (let i = 0; i < sample.length; i += 4) { if (sample[i] === 255) red++; if (sample[i + 2] === 255) blue++; }
  assert.ok(red > 400 && blue > 400);
});
