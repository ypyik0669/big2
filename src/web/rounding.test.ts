import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, roundingCurve, STRAIGHT } from './rounding.ts';

/** What the curve makes of a signal of this size. It is fed half of it, so its ends stand for twice full. */
const through = (curve: Float32Array<ArrayBuffer>, x: number) => {
  const at = ((x / 2 + 1) / 2) * (curve.length - 1);
  const [low, high] = [Math.floor(at), Math.ceil(at)];
  return curve[low]! + (curve[high]! - curve[low]!) * (at - low);
};

test('a sound of ordinary size goes out exactly as it is', () => {
  const curve = roundingCurve();
  for (const x of [0, 0.05, 0.3, -0.3, STRAIGHT - 0.01, -(STRAIGHT - 0.01)]) assert.ok(Math.abs(through(curve, x) - x) < 1e-3, `${x} comes out as ${through(curve, x)}`);
});

test('however much comes together, nothing reaches the point where a loudspeaker cuts it off', () => {
  const curve = roundingCurve();
  for (const x of [0.9, 1, 1.4, 2, -1, -2]) assert.ok(Math.abs(through(curve, x)) <= CEILING, `${x} comes out as ${through(curve, x)}`);
  assert.ok(CEILING < 0.95, 'room is left for what a filter adds afterwards');
});

test('louder in is never softer out, and no step is steeper than the signal itself', () => {
  const curve = roundingCurve();
  const step = 4 / (curve.length - 1);
  for (let i = 1; i < curve.length; i++) {
    const rise = curve[i]! - curve[i - 1]!;
    assert.ok(rise >= 0, `falls at ${i}`);
    assert.ok(rise <= step * 1.001, `too steep at ${i}`);
  }
});

test('up and down are bent alike, or a sound would drift to one side', () => {
  const curve = roundingCurve();
  for (let i = 0; i < curve.length; i++) assert.ok(Math.abs(curve[i]! + curve[curve.length - 1 - i]!) < 1e-6);
});
