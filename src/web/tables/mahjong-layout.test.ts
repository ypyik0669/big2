import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFor, placeOf, type Layout, type Place, type Pose } from './mahjong-layout.ts';

const TILE = { w: 2.6, h: 3.5, d: 1.9 };
const ALL = (['my3', 'sg4'] as const).flatMap((rules) => [false, true].map((wide) => ({ rules, wide, layout: layoutFor(rules, wide) })));
const others = (rules: 'my3' | 'sg4'): Place[] => (rules === 'my3' ? ['right', 'left'] : ['right', 'top', 'left']);

/** What a flat tile covers on the table: a box that holds it however it is turned, a little generous for turned ones. */
function cover({ x, z, rz, s }: Pose) {
  const [c, n] = [Math.abs(Math.cos(rz)), Math.abs(Math.sin(rz))];
  return { x, z, w: (TILE.w * c + TILE.h * n) * s, d: (TILE.h * c + TILE.w * n) * s };
}
const clash = (a: Pose, b: Pose, slack = 0.02) => {
  const [p, q] = [cover(a), cover(b)];
  return Math.abs(p.x - q.x) < (p.w + q.w) / 2 - slack && Math.abs(p.z - q.z) < (p.d + q.d) / 2 - slack && Math.abs(a.y - b.y) < TILE.d * Math.min(a.s, b.s) * 0.9;
};
/** The corners of a flat tile, properly turned. */
function apart(a: Pose, b: Pose): boolean {
  const corners = ({ x, z, rz, s }: Pose) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => {
    const [px, py] = [(u! * TILE.w * s) / 2, (v! * TILE.h * s) / 2];
    return [x + px * Math.cos(rz) - py * Math.sin(rz), z - (px * Math.sin(rz) + py * Math.cos(rz))] as const;
  });
  const [p, q] = [corners(a), corners(b)];
  return [a.rz, a.rz + Math.PI / 2, b.rz, b.rz + Math.PI / 2].some((turn) => {
    const on = (list: readonly (readonly [number, number])[]) => list.map(([x, z]) => x * Math.cos(turn) - z * Math.sin(turn));
    const [u, v] = [on(p), on(q)];
    return Math.max(...u) < Math.min(...v) + 0.01 || Math.max(...v) < Math.min(...u) + 0.01;
  });
}
const every = <T>(list: readonly T[], check: (a: T, b: T) => void) => list.forEach((a, i) => list.slice(i + 1).forEach((b) => check(a, b)));

test('seats go round to the right, as mahjong is played', () => {
  assert.deepEqual([0, 1, 2, 3].map((seat) => placeOf(seat, 2, 4)), ['top', 'left', 'me', 'right']);
  assert.deepEqual([0, 1, 2].map((seat) => placeOf(seat, 0, 3)), ['me', 'right', 'left']);
});

test('the tiles of a hand stand side by side on the rack, however many there are, and the new one apart', () => {
  for (const { layout, rules, wide } of ALL)
    for (const n of [13, 10, 7, 4, 1]) {
      const hand = Array.from({ length: n }, (_, i) => layout.hand(i, n));
      const drawn = layout.drawn(n);
      every([...hand, drawn], (a, b) => assert.ok(Math.abs(a.x - b.x) >= TILE.w * 0.999 || Math.abs(a.y - b.y) > 1.5, `${rules} ${wide} ${n}`));
      const front = hand.filter((pose) => pose.y === drawn.y);
      assert.ok(drawn.x - Math.max(...front.map(({ x }) => x)) > TILE.w + 0.1);
      const half = layout.rack / 2;
      for (const { x } of [...hand, drawn]) assert.ok(Math.abs(x) + TILE.w / 2 <= half + 0.05, `${rules} ${wide} ${n}: ${x}`);
    }
});

test('what has been thrown lies in the middle and never on top of another tile, even at the end of a long hand', () => {
  for (const { layout, rules, wide } of ALL)
    for (const count of [1, 9, 16, 17, 30, 45, 60, rules === 'my3' ? 60 : 84]) {
      const pool = Array.from({ length: count }, (_, i) => layout.pool(i, count));
      every(pool, (a, b) => assert.ok(apart(a, b), `${rules} ${wide} ${count}`));
      for (const pose of pool) assert.ok(Math.abs(pose.x) < layout.middle.x && pose.z > layout.middle.from - 0.5 && pose.z < layout.middle.to + 0.5, `${rules} ${wide} ${count} ${pose.x} ${pose.z}`);
    }
});

test('a tile in the middle stays where it is while there is room, and moves only when all of them make room', () => {
  for (const { layout } of ALL) {
    assert.deepEqual(layout.pool(3, 5), layout.pool(3, 12));
    assert.ok(layout.pool(3, 5).s > layout.pool(3, 80).s);
  }
});

/** Everything somebody can have open: sets of three and four, and flowers. */
const OPEN: [number[], number][] = [[[], 0], [[3], 2], [[3, 3], 6], [[3, 4, 3, 3], 4], [[4, 4, 4, 4], 8], [[3, 3], 12]];
const flat = ({ melds, bonus }: ReturnType<Layout['open']>) => [...melds.flat(), ...bonus];

test('open tiles do not cover each other, nor what lies in the middle, nor anybody else’s', () => {
  for (const { layout, rules, wide } of ALL) {
    const pool = Array.from({ length: 40 }, (_, i) => layout.pool(i, 40));
    for (const [melds, bonus] of OPEN) {
      const name = `${rules} ${wide} ${melds} ${bonus}`;
      const mine = flat(layout.open('me', melds, bonus));
      const theirs = others(rules).map((place) => flat(layout.open(place, melds, bonus)));
      for (const area of [mine, ...theirs]) {
        assert.equal(area.length, melds.reduce((a, b) => a + b, 0) + bonus);
        every(area, (a, b) => assert.ok(!clash(a, b), name));
      }
      every([mine, ...theirs], (one, two) => one.forEach((a) => two.forEach((b) => assert.ok(!clash(a, b), `${name}: between seats`))));
      // With as many open tiles as people really have, the middle stays clear.
      if (melds.length + bonus <= 8) for (const area of [mine, ...theirs]) area.forEach((a) => pool.forEach((b) => assert.ok(!clash(a, b, 0.1), `${name}: middle`)));
    }
  }
});

test('the others’ hands stand clear of what lies open', () => {
  for (const { layout, rules, wide } of ALL)
    for (const place of others(rules)) {
      const hand = Array.from({ length: 14 }, (_, i) => layout.rival(place, i, 14));
      const open = flat(layout.open(place, [3, 3], 4));
      for (const { x, z, s } of hand)
        for (const tile of open) {
          const it = cover(tile);
          assert.ok(Math.abs(x - it.x) > it.w / 2 + 0.3 * s || Math.abs(z - it.z) > it.d / 2 + 0.3 * s, `${rules} ${wide} ${place}`);
        }
    }
});

test('a fourth tile lies on top of the middle one of its set', () => {
  for (const { layout } of ALL) {
    const [kong] = layout.open('me', [4], 0).melds;
    assert.equal(kong![3]!.x, kong![1]!.x);
    assert.ok(kong![3]!.y > kong![1]!.y + 1);
  }
});

// --- What the player sees of their own tiles, from where the camera is ---

type V3 = [number, number, number];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** Turns a point as a tile in this pose is turned: round its own face first, then leaning, then round the table. */
function turned([x, y, z]: V3, { rx, ry, rz }: Pose, back = false): V3 {
  const spin = (a: number, b: number, angle: number): [number, number] => [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)];
  if (back) {
    [z, x] = spin(z, x, -ry);
    [y, z] = spin(y, z, -rx);
    [x, y] = spin(x, y, -rz);
    return [x, y, z];
  }
  [x, y] = spin(x, y, rz);
  [y, z] = spin(y, z, rx);
  [z, x] = spin(z, x, ry);
  return [x, y, z];
}
const HALF: V3 = [TILE.w / 2, TILE.h / 2, TILE.d / 2];
/** The picture on a standing tile: its middle, and as far out as the carving goes. The rim is plain. */
const CARVED = 0.8;
const faceOf = (pose: Pose): V3[] =>
  [[CARVED, CARVED], [-CARVED, CARVED], [-CARVED, -CARVED], [CARVED, -CARVED], [CARVED, 0], [-CARVED, 0], [0, 0]].map(([u, v]) => {
    const [x, y, z] = turned([u! * HALF[0] * pose.s, v! * HALF[1] * pose.s, HALF[2] * pose.s], pose);
    return [x + pose.x, y + pose.y, z + pose.z];
  });
/** Whether the straight line from the eye to this point goes through the tile in this pose. */
function behind(eye: V3, point: V3, tile: Pose): boolean {
  const into = (p: V3) => turned(minus(p, [tile.x, tile.y, tile.z]), tile, true).map((value) => value / tile.s) as V3;
  const [from, to] = [into(eye), into(point)];
  let [enter, leave] = [0, 1];
  for (let axis = 0; axis < 3; axis++) {
    const d = to[axis]! - from[axis]!;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(from[axis]!) > HALF[axis]!) return false;
      continue;
    }
    const [a, b] = [(-HALF[axis]! - from[axis]!) / d, (HALF[axis]! - from[axis]!) / d];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter < leave;
}

test('a tile that is held up to be felt hides none of the hand it will join', () => {
  for (const { layout, rules, wide } of ALL)
    for (const n of [13, 12, 11, 10, 7, 4, 1]) {
      const eye = layout.shot.eye as V3;
      for (let i = 0; i < n; i++)
        for (const point of faceOf(layout.hand(i, n))) assert.ok(!behind(eye, point, layout.feel), `${rules} ${wide ? 'lying' : 'upright'}: tile ${i} of ${n} is behind the one that is felt`);
    }
});

test('a tile that is held up to be felt is on the screen from side to side, however narrow the phone', () => {
  for (const { layout, rules, wide } of ALL) {
    const { eye, look, width, at } = layout.shot;
    const axis = minus(look as V3, eye as V3);
    const length = Math.hypot(...axis);
    for (const u of [1, -1])
      for (const v of [1, -1])
        for (const w of [1, -1]) {
          const [x, y, z] = turned([u * HALF[0] * layout.feel.s, v * HALF[1] * layout.feel.s, w * HALF[2] * layout.feel.s], layout.feel);
          const corner: V3 = [x + layout.feel.x, y + layout.feel.y, z + layout.feel.z];
          const depth = minus(corner, eye as V3).reduce((sum, value, k) => sum + (value * axis[k]!) / length, 0);
          assert.ok(Math.abs(corner[0]) / depth <= width / 2 / at, `${rules} ${wide ? 'lying' : 'upright'}: ${corner[0].toFixed(2)} at ${depth.toFixed(1)}`);
        }
  }
});

test('the upper row of the rack begins where the lower one does, like two lines of writing', () => {
  for (const rules of ['my3', 'sg4'] as const) {
    const layout = layoutFor(rules, false);
    for (const n of [13, 10, 8]) assert.ok(Math.abs(layout.hand(0, n).x - layout.hand(n - 7, n).x) < 0.01, `${rules} ${n}`);
  }
});
