import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './backs.ts';
import { marbleStone } from './cloths.ts';

/** The stone as it was first written, a pixel at a time and in no hurry: what the marble looks like is laid down here. */
function slowStone(w: number, h: number, small: number): Uint8ClampedArray {
  const SIZE = 64;
  const random = dice(1955);
  const at = Float32Array.from({ length: SIZE * SIZE }, () => random());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [u, v] = [smooth(x - ix), smooth(y - iy)];
    const get = (dx: number, dy: number) => at[(((iy + dy) % SIZE) + SIZE) % SIZE * SIZE + ((((ix + dx) % SIZE) + SIZE) % SIZE)]!;
    return (get(0, 0) * (1 - u) + get(1, 0) * u) * (1 - v) + (get(0, 1) * (1 - u) + get(1, 1) * u) * v;
  };
  const layers = (x: number, y: number) => noise(x, y) * 0.52 + noise(x * 2.1 + 7, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 11) * 0.14 + noise(x * 9, y * 9) * 0.07;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const [cx, cy] = [px / small / 11, py / small / 11];
      const [x, y] = [cx * 0.8 + cy * 0.6, (cy * 0.8 - cx * 0.6) * 1.9];
      const [bx, by] = [layers(x + 3, y + 1) - 0.5, layers(x + 9, y + 5) - 0.5];
      const soft = layers(x + bx * 2.6, y + by * 2.6);
      const vein = (scale: number, shift: number, sharp: number) => (1 - Math.min(1, Math.abs(layers(x * scale + bx * 3.4 + shift, y * scale + by * 3.4) - 0.5) * sharp)) ** 2;
      const strong = Math.max(0, noise(x * 0.9 + 20, y * 0.9) - 0.3) * 1.5;
      const dark = Math.min(1, vein(0.9, 0, 15) * strong + vein(2.1, 30, 13) * 0.42 * strong + Math.max(0, soft - 0.5) * 1.1);
      const light = 172 + (soft - 0.5) * -66;
      const i = (py * w + px) * 4;
      data[i] = light - dark * 96;
      data[i + 1] = light + 1 - dark * 90;
      data[i + 2] = light - 3 - dark * 78;
      data[i + 3] = 255;
    }
  return data;
}

test('the marble is the stone it always was, pixel for pixel, however fast it is worked out', () => {
  for (const [w, h, small] of [[120, 90, 8], [150, 60, 5.4545], [33, 200, 6.25]] as const) {
    const [fast, slow] = [marbleStone(w, h, small), slowStone(w, h, small)];
    assert.equal(fast.length, slow.length);
    let differ = 0;
    for (let i = 0; i < slow.length; i++) if (fast[i] !== slow[i]) differ++;
    assert.equal(differ, 0, `${differ} of ${slow.length} values differ at ${w} x ${h}`);
  }
});

test('the stone can be worked out a strip at a time, and comes out the same', () => {
  const [w, h, small] = [90, 70, 8];
  const whole = marbleStone(w, h, small);
  const strips = new Uint8ClampedArray(w * h * 4);
  for (let from = 0; from < h; from += 16) strips.set(marbleStone(w, h, small, from, Math.min(h, from + 16)), from * w * 4);
  assert.deepEqual(strips, whole);
});
