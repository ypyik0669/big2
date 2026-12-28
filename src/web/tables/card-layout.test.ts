import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Shot } from '../stage/stage.ts';
import { cardLayout, widthsFor, type Spot } from './card-layout.ts';

const CARD = { w: 6.3, h: 8.8 };
const SIZES: [string, number, number, boolean][] = [
  ['small Android', 360, 560, false],
  ['iPhone SE', 375, 548, false],
  ['iPhone', 390, 664, false],
  ['iPhone, from the home screen', 402, 800, false],
  ['iPad', 820, 1106, false],
  ['iPhone sideways', 844, 340, true],
  ['iPhone SE sideways', 667, 331, true],
  ['iPad sideways', 1180, 746, true],
];
const BAR = 46;

/** Where a point of the table is on a screen of this size, as `Stage` works it out. */
function eyeOn({ eye, look, width, at, minFov }: Shot, w: number, h: number, foot: number) {
  const free = Math.max(h * 0.4, h - BAR - foot);
  const half = Math.max(((width / 2 / at) * free) / w, Math.tan((minFov * Math.PI) / 360));
  const f = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]] as const;
  const length = Math.hypot(...f);
  const [fy, fz] = [f[1] / length, f[2] / length];
  return ({ x, y, z }: { x: number; y: number; z: number }) => {
    const [dy, dz] = [y - eye[1], z - eye[2]];
    const depth = dy * fy + dz * fz;
    const up = dy * -fz + dz * fy;
    const px = free / 2 / half / depth;
    return { x: w / 2 + x * px, y: BAR + free / 2 - up * px, px };
  };
}
const area = (spots: Spot[]) => {
  const xs = spots.flatMap(({ x, s }) => [x - (CARD.w * s) / 2, x + (CARD.w * s) / 2]);
  const zs = spots.flatMap(({ z, s }) => [z - (CARD.h * s) / 2, z + (CARD.h * s) / 2]);
  return { left: Math.min(...xs), right: Math.max(...xs), far: Math.min(...zs), near: Math.max(...zs) };
};
const others = (seats: number) => Array.from({ length: seats - 1 }, (_, i) => i + 1);

test('nobody’s cards lie on anybody else’s, nor on those in the middle, with any number of people', () => {
  for (const wide of [false, true])
    for (let seats = 2; seats <= 8; seats++) {
      const layout = cardLayout(seats, wide);
      const middle = area([0, 1, 2, 3, 4].map((i) => layout.middle(i, 5)));
      const areas = others(seats).map((step) => area([0, 1, 2, 3, 4].map((i) => layout.other(step, i, 5))));
      [middle, ...areas].forEach((a, i, all) =>
        all.slice(i + 1).forEach((b) => {
          const apart = a.right <= b.left + 0.05 || b.right <= a.left + 0.05 || a.near <= b.far + 0.05 || b.near <= a.far + 0.05;
          assert.ok(apart, `${wide ? 'sideways' : 'upright'}, ${seats} people: ${JSON.stringify([a, b])}`);
        }),
      );
    }
});

test('everything is on the screen, and large enough to be read, on every phone', () => {
  for (const [name, w, h, wide] of SIZES)
    for (let seats = 2; seats <= 8; seats++) {
      const layout = cardLayout(seats, wide);
      const see = eyeOn(layout.shot, w, h, wide ? 58 : 100);
      const where = `${name}, ${seats} people`;
      for (const step of others(seats)) {
        const cards = [0, 1, 2, 3, 4].map((i) => layout.other(step, i, 5));
        const { left, right, far, near } = area(cards);
        for (const corner of [[left, far], [right, far], [left, near], [right, near]] as const) {
          const at = see({ x: corner[0], y: 0, z: corner[1] });
          assert.ok(at.x >= -2 && at.x <= w + 2 && at.y >= BAR - 2 && at.y <= h, `${where}: seat ${step} at ${at.x.toFixed()},${at.y.toFixed()}`);
        }
        const plate = see(layout.plate(step));
        // The name stands above this, one line high.
        assert.ok(plate.y >= BAR + 22, `${where}: the name of seat ${step} at ${plate.y.toFixed()}`);
        const size = see(cards[0]!).px * CARD.w * cards[0]!.s;
        assert.ok(size >= (w < 700 ? 25 : 27), `${where}: cards ${size.toFixed(1)} px wide`);
      }
      for (const n of [2, 3, 5]) {
        const mine = Array.from({ length: n }, (_, i) => layout.own(i, n));
        const [first, last] = [see(mine[0]!), see(mine.at(-1)!)];
        const half = (first.px * CARD.w * mine[0]!.s) / 2;
        assert.ok(first.x - half >= -4 && last.x + half <= w + 4, `${where}: ${n} own cards from ${(first.x - half).toFixed()} to ${(last.x + half).toFixed()} of ${w}`);
      }
    }
});

test('people sit in the order of play, from the left hand round to the right', () => {
  for (const wide of [false, true])
    for (let seats = 3; seats <= 8; seats++) {
      const layout = cardLayout(seats, wide);
      const spots = others(seats).map((step) => layout.plate(step));
      assert.ok(spots[0]!.x < 0 && spots.at(-1)!.x > 0);
      // Round the table with the hands of a clock, seen from above.
      const turn = spots.map(({ x, z }) => Math.atan2(x, -(z - 12)));
      turn.slice(1).forEach((at, i) => assert.ok(at > turn[i]!, `${seats} people: ${turn.map((n) => n.toFixed(2))}`));
    }
});

test('names beside each other share the room between them, and none leaves the screen', () => {
  const at = [{ x: 0, y: 0 }, { x: 60, y: 100 }, { x: 180, y: 104 }, { x: 330, y: 100 }, { x: 60, y: 160 }];
  // The first seat is this player's own, whose name stands elsewhere.
  assert.deepEqual(widthsFor(at, 0, 360), [0, 112, 114, 52, 112]);
});

test('with the longest names nobody’s name lies on the next one, with any number of people on any phone', () => {
  for (const [name, w, h, wide] of SIZES)
    for (let seats = 2; seats <= 8; seats++) {
      const layout = cardLayout(seats, wide);
      const see = eyeOn(layout.shot, w, h, wide ? 58 : 100);
      const at = [{ x: 0, y: 0 }, ...others(seats).map((step) => see(layout.plate(step)))];
      const widths = widthsFor(at, 0, w);
      for (const a of others(seats)) {
        assert.ok(widths[a]! >= 60, `${name}, ${seats} people: ${widths[a]!.toFixed()} px for the name of seat ${a}`);
        for (const b of others(seats)) if (a < b && Math.abs(at[a]!.y - at[b]!.y) < 24) assert.ok(Math.abs(at[a]!.x - at[b]!.x) >= (widths[a]! + widths[b]!) / 2, `${name}, ${seats} people: ${a} and ${b}`);
      }
    }
});
