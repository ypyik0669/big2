import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EYE, flightFrames, FLIGHT_STEPS, LANDS_AT, TABLE_TIP } from './flight.ts';

// Works out what a CSS transform does to a point, so the path can be checked where it is seen: on the screen.
type Matrix = number[][];
const RAD = Math.PI / 180;
const times = (a: Matrix, b: Matrix): Matrix => a.map((row) => b[0]!.map((_, j) => row.reduce((sum, value, k) => sum + value * b[k]![j]!, 0)));
const move = (x: number, y = 0, z = 0): Matrix => [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z], [0, 0, 0, 1]];
const spin = (deg: number): Matrix => [[Math.cos(deg * RAD), -Math.sin(deg * RAD), 0, 0], [Math.sin(deg * RAD), Math.cos(deg * RAD), 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const tip = (deg: number): Matrix => [[1, 0, 0, 0], [0, Math.cos(deg * RAD), -Math.sin(deg * RAD), 0], [0, Math.sin(deg * RAD), Math.cos(deg * RAD), 0], [0, 0, 0, 1]];
const size = (s: number): Matrix => [[s, 0, 0, 0], [0, s, 0, 0], [0, 0, s, 0], [0, 0, 0, 1]];
const read = (frame: Keyframe): Matrix => {
  const [eye, ...steps] = [...String(frame.transform).matchAll(/(\w+)\(([^)]*)\)/g)];
  assert.deepEqual(eye!.slice(1), ['perspective', `${EYE}px`], 'every card has its own depth, so cards never cut through each other');
  return steps.reduce<Matrix>((sum, [, name, inside]) => {
    const [a, b, c] = inside!.split(',').map(Number.parseFloat) as [number, number?, number?];
    const step = { translate: () => move(a, b), translateZ: () => move(0, 0, a), rotate: () => spin(a), rotateX: () => tip(a), scale: () => size(a) }[name!];
    assert.ok(step && c === undefined, `unknown ${name}`);
    return times(sum, step());
  }, move(0));
};
const point = (m: Matrix, x: number, y: number) => [0, 1, 2].map((i) => m[i]![0]! * x + m[i]![1]! * y + m[i]![3]!) as [number, number, number];
const seen = (frame: Keyframe, x = 0, y = 0) => {
  const [px, py, z] = point(read(frame), x, y);
  const near = EYE / (EYE - z);
  return { x: px * near, y: py * near, z };
};
/** How far the middle of the card is above the table top. */
const height = (frame: Keyframe) => point(times(tip(-TABLE_TIP), read(frame)), 0, 0)[2];

/** How the card lies in its row on the table, as in the styles. */
const REST = { along: 60, tilt: 6, shiftX: 9, shiftY: -5, width: 100 };
const lying = times(tip(TABLE_TIP), times(move(REST.shiftX, REST.shiftY), times(spin(REST.tilt), move(REST.along))));
const HAND = { x: -40, y: 290, rotate: -8, width: 160 };
const HANDS = [HAND, { x: 10, y: 60, rotate: 0, width: 160 }, { x: 10, y: -160, rotate: 20, width: 36 }, { x: -170, y: -90, rotate: 0, width: 36 }];

test('a thrown card starts exactly where it was in the hand: place, turn and size', () => {
  const [first] = flightFrames(HAND, REST);
  const middle = seen(first!);
  assert.ok(Math.hypot(middle.x - HAND.x, middle.y - HAND.y) < 0.5, JSON.stringify(middle));
  const right = seen(first!, 50, 0);
  assert.ok(Math.abs(seen(first!, 0, 71).z - middle.z) < 0.5 && Math.abs(right.z - middle.z) < 0.5, 'upright, facing the player');
  assert.ok(Math.abs(Math.hypot(right.x - middle.x, right.y - middle.y) - 80) < 0.5, 'half as wide as it was in the hand');
  assert.ok(Math.abs(Math.atan2(right.y - middle.y, right.x - middle.x) / RAD + 8) < 0.2, 'turned as it was in the hand');
});

test('it ends lying where the table has it', () => {
  const last = flightFrames(HAND, REST).at(-1)!;
  for (const [x, y] of [[0, 0], [50, 71], [-50, 71], [50, -71]] as const) {
    const [end, rest] = [point(read(last), x, y), point(lying, x, y)];
    end.forEach((value, i) => assert.ok(Math.abs(value - rest[i]!) < 0.1, `${x},${y}: ${end} but lies at ${rest}`));
  }
});

test('it comes down onto the table from above, then slides to a stop on it', () => {
  for (const from of HANDS) {
    const frames = flightFrames(from, REST);
    const landed = Math.ceil(FLIGHT_STEPS * LANDS_AT);
    for (let i = Math.ceil(landed * 0.6); i < landed; i++) assert.ok(height(frames[i]!) > 2, `above the table at step ${i} from ${from.x},${from.y}: ${height(frames[i]!)}`);
    for (let i = landed; i <= FLIGHT_STEPS; i++) assert.ok(Math.abs(height(frames[i]!)) < 0.5, `on the table at step ${i}`);
    const [down, still] = [seen(frames[landed]!), seen(frames.at(-1)!)];
    const slide = Math.hypot(down.x - still.x, down.y - still.y);
    assert.ok(slide > 4 && slide < 60, `slides ${slide.toFixed(0)} px`);
  }
});

test('it takes a flat way: it does not swing out past its own hand or past the cards in play', () => {
  for (const from of HANDS) {
    const tops = flightFrames(from, REST).map((frame) => Math.min(...[-50, 50].flatMap((x) => [-71, 71].map((y) => seen(frame, x, y).y))));
    const ends = Math.min(tops[0]!, tops.at(-1)!);
    assert.ok(Math.min(...tops) > ends - 60, `swings ${(ends - Math.min(...tops)).toFixed(0)} px past from ${from.x},${from.y}`);
  }
});

test('it never jumps on the way', () => {
  const path = flightFrames(HAND, REST).map((frame) => seen(frame));
  const whole = Math.hypot(path[0]!.x - path.at(-1)!.x, path[0]!.y - path.at(-1)!.y);
  for (let i = 1; i < path.length; i++) assert.ok(Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y) < whole * 0.3);
});
