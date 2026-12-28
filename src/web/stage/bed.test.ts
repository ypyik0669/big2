import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dice } from './backs.ts';
import { hiss, ring, tilesBed } from './bed.ts';

const RATE = 48000;
const loudness = (samples: Float32Array, from = 0, to = samples.length): number => Math.sqrt(samples.subarray(from, to).reduce((sum, value) => sum + value * value, 0) / (to - from));

test('a note comes up to its full size within its attack and has died away by its end, as the loudspeaker would play it', () => {
  const into = new Float32Array(RATE / 2);
  // A quarter of the rate: the wave is 0, 1, 0, -1, so every fourth sample is as large as the note is at that moment.
  ring(into, RATE, 0.1, { freq: RATE / 4, gain: 0.8, dur: 0.2, attack: 0.01 });
  const at = (seconds: number) => Math.abs(into[Math.round((0.1 + seconds) * RATE / 4) * 4 + 1]!);
  assert.equal(loudness(into, 0, 0.1 * RATE), 0, 'nothing before it begins');
  assert.ok(Math.abs(at(0.005) - 0.4) < 0.01, `half way up after half its attack: ${at(0.005)}`);
  assert.ok(Math.abs(at(0.01) - 0.8) < 0.01, `full after its attack: ${at(0.01)}`);
  // Down by the same part in the same time, all the way to a ten-thousandth.
  const half = 0.8 * (0.0001 / 0.8) ** 0.5;
  assert.ok(Math.abs(at(0.105) - half) < half * 0.05, `half way down, by parts: ${at(0.105)} against ${half}`);
  assert.ok(at(0.199) < 0.0003, `next to nothing at its end: ${at(0.199)}`);
  assert.equal(loudness(into, 0.31 * RATE), 0, 'and nothing after');
});

test('notes add up, and one that runs past the end of the stretch is cut off there', () => {
  const into = new Float32Array(1000);
  ring(into, RATE, 0, { freq: 1000, gain: 0.5, dur: 0.01, attack: 0.001 });
  const once = Float32Array.from(into);
  ring(into, RATE, 0, { freq: 1000, gain: 0.5, dur: 0.01, attack: 0.001 });
  assert.ok(into.every((value, i) => Math.abs(value - 2 * once[i]!) < 1e-6));
  assert.doesNotThrow(() => ring(into, RATE, 0.02, { freq: 1000, gain: 0.5, dur: 0.1, attack: 0.001 }));
});

test('hiss with the low part taken out has nothing steady left in it, and with the high part taken out it has', () => {
  // "Noise" that is always the same number: the lowest sound there is.
  const steady = () => 0.75;
  const high = new Float32Array(RATE / 10);
  hiss(high, RATE, 0, { dur: 0.08, filter: 'highpass', freq: 3600, gain: 1, attack: 0.001 }, steady);
  assert.ok(loudness(high, 0.01 * RATE, 0.05 * RATE) < 0.002, `let through: ${loudness(high, 0.01 * RATE, 0.05 * RATE)}`);
  const low = new Float32Array(RATE / 10);
  hiss(low, RATE, 0, { dur: 0.08, filter: 'lowpass', freq: 3600, gain: 1, attack: 0.001 }, steady);
  // Half of full, as large as the burst is at that moment.
  const expected = 0.5 * (0.0001 / 1) ** ((0.02 - 0.001) / (0.08 - 0.001));
  assert.ok(Math.abs(low[Math.round(0.02 * RATE)]! - expected) < expected * 0.03, `${low[Math.round(0.02 * RATE)]} against ${expected}`);
});

test('real hiss comes out as loud as hiss is, less what the filter takes', () => {
  const into = new Float32Array(RATE);
  // Almost flat: full from the first moment, and still there at the end.
  hiss(into, RATE, 0, { dur: 1, filter: 'highpass', freq: 200, gain: 1, attack: 0.0001 }, dice(7));
  const start = loudness(into, 0.001 * RATE, 0.02 * RATE);
  // Numbers between -1 and 1 at random are 0.577 loud.
  assert.ok(start > 0.5 && start < 0.6, `${start}`);
});

test('a stretch of tiles knocking about is the same for the same throw of the dice, about as busy all the way through, and never loud', () => {
  const bed = tilesBed(RATE, 1.5, dice(1955));
  assert.equal(bed.length, RATE * 1.5);
  assert.deepEqual(tilesBed(RATE, 1.5, dice(1955)), bed);
  assert.ok(bed.every(Number.isFinite));
  const parts = [0, 1, 2, 3, 4].map((i) => loudness(bed, i * 0.3 * RATE, (i + 1) * 0.3 * RATE));
  const all = loudness(bed);
  for (const part of parts) assert.ok(part > all * 0.6 && part < all * 1.5, `one fifth of it is ${part.toFixed(4)} loud, all of it ${all.toFixed(4)}`);
  const peak = bed.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  assert.ok(peak > 0.1 && peak < 1.5, `at most ${peak}`);
});

test('a note that has not found its pitch yet sounds at 440 Hz until it has, and goes on from there without a break', () => {
  const [told, late] = [new Float32Array(RATE / 100), new Float32Array(RATE / 100)];
  const note = { freq: 3000, gain: 1, dur: 0.5, attack: 0.00001 };
  ring(told, RATE, 0, note);
  ring(late, RATE, 0, note, 100);
  const crossings = (samples: Float32Array, from: number, to: number) => {
    let n = 0;
    for (let i = from + 1; i < to; i++) if (samples[i - 1]! <= 0 !== samples[i]! <= 0) n++;
    return n;
  };
  // 3000 Hz turns 6.25 times in a hundred samples, 440 Hz not once.
  assert.equal(crossings(told, 1, 100), 12);
  assert.ok(crossings(late, 1, 100) <= 1, `${crossings(late, 1, 100)}`);
  assert.ok(Math.abs(crossings(late, 100, 200) - crossings(told, 100, 200)) <= 1, 'then it has its pitch');
  // No jump where it finds it: one sample is never further from the next than the pitch allows.
  const most = Math.sin((2 * Math.PI * 3000) / RATE) * 1.01;
  for (let i = 95; i < 110; i++) assert.ok(Math.abs(late[i + 1]! - late[i]!) <= most, `a jump of ${Math.abs(late[i + 1]! - late[i]!)} at ${i}`);
});
