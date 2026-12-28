/** Where every tile has its place on the mahjong table, on an upright phone and on one lying on its side. Nothing here draws. */
import type { RuleSet } from '../../games/mahjong/tiles.ts';
import type { Shot } from '../stage/stage.ts';

const TILE = { w: 2.6, h: 3.5, d: 1.9 };
export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Turned as a hand on a clock first, then leaning back or forward, then round. */
  rx: number;
  ry: number;
  rz: number;
  s: number;
}
/** Where somebody sits, seen from this player. */
export type Place = 'me' | 'right' | 'top' | 'left';
/** Mahjong goes round to the right. */
export const placeOf = (seat: number, me: number, seats: number): Place => (seats === 3 ? (['me', 'right', 'left'] as const) : (['me', 'right', 'top', 'left'] as const))[(seat - me + seats) % seats]!;

export interface Layout {
  shot: Shot;
  table: { w: number; d: number; z: number };
  /** Width of the rack, and the boxes of wood it is made of: width, height, depth, middle. */
  rack: number;
  wood: { w: number; h: number; d: number; y: number; z: number }[];
  /** The place of a tile among `n` in the hand, without the one that was just drawn. */
  hand(i: number, n: number): Pose;
  drawn(n: number): Pose;
  /** Held up before the eyes, its back to the player. */
  feel: Pose;
  rival(place: Place, i: number, n: number): Pose;
  /** The sets and flowers of a seat. `melds`: how many tiles each has. */
  open(place: Place, melds: readonly number[], bonus: number): { melds: Pose[][]; bonus: Pose[] };
  /** The part of the table where thrown tiles lie: this far to both sides, and from here to there. */
  middle: { x: number; from: number; to: number };
  pool(i: number, count: number): Pose;
  /** Where new tiles come from. */
  wall: Pose;
}

const flat = (x: number, z: number, s: number, rz = 0): Pose => ({ x, y: (TILE.d / 2) * s, z, rx: -Math.PI / 2, ry: 0, rz, s });

/** The same numbers every time, so that a table looks the same when it is laid again. */
function steady(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

interface Middle {
  x: number;
  from: number;
  to: number;
}
/** Thrown tiles lie anyhow, but not on each other. The first ones lie in the middle; when there are many, all are drawn smaller. */
function poolIn({ x: half, from, to }: Middle, sizes: readonly [upTo: number, size: number][]) {
  const spots = sizes.map(([upTo, s], level) => {
    const random = steady(7 + level * 13);
    const most = level === 0 ? 0.3 : level === 1 ? 0.2 : 0.09;
    // Room for a tile turned as far as it may be.
    const w = (TILE.w * Math.cos(most) + TILE.h * Math.sin(most)) * s;
    const h = (TILE.h * Math.cos(most) + TILE.w * Math.sin(most)) * s;
    const across = Math.floor((half * 2) / (w + 0.04));
    const down = Math.floor((to - from) / (h + 0.04));
    if (across * down < upTo) throw new Error(`There is room for ${across * down} tiles, not ${upTo}`);
    const [cw, ch] = [(half * 2) / across, (to - from) / down];
    const cells = Array.from({ length: across * down }, (_, i) => {
      const x = ((i % across) + 0.5) * cw - half + (random() - 0.5) * (cw - w);
      const z = from + (Math.floor(i / across) + 0.5) * ch + (random() - 0.5) * (ch - h);
      const away = Math.hypot(x / half, (z - (from + to) / 2) / ((to - from) / 2)) + random() * 0.35;
      return { away, pose: flat(x, z, s, (random() - 0.5) * 2 * most) };
    });
    return cells.sort((a, b) => a.away - b.away).map(({ pose }) => pose);
  });
  return (i: number, count: number): Pose => {
    const level = Math.max(0, sizes.findIndex(([upTo]) => count <= upTo));
    const list = spots[count > sizes.at(-1)![0] ? sizes.length - 1 : level]!;
    return list[i % list.length]!;
  };
}

interface Area {
  /** From here on, this wide, and row after row towards the player. */
  left: number;
  top: number;
  wide: number;
  meld: number;
  flower: number;
  /** From the right instead of from the left. */
  right?: boolean;
}
/** Flowers first, then the sets, row after row. */
function openIn({ left, top, wide, meld, flower, right }: Area, melds: readonly number[], bonus: number) {
  const out = { melds: [] as Pose[][], bonus: [] as Pose[] };
  let [x, z, deep] = [0, top, 0];
  const at = (along: number) => (right ? left + wide - along : left + along);
  const room = (need: number, height: number) => {
    if (x > 0 && x + need > wide + 0.01) {
      x = 0;
      z += deep + 0.22;
      deep = 0;
    }
    deep = Math.max(deep, height);
  };
  for (let i = 0; i < bonus; i++) {
    const w = TILE.w * flower + 0.04;
    room(w, TILE.h * flower);
    out.bonus.push(flat(at(x + w / 2), z + (TILE.h * flower) / 2, flower));
    x += w;
  }
  if (melds.length > 0 && bonus > 0) x = wide + 1;
  for (const size of melds) {
    const w = TILE.w * meld + 0.04;
    room(w * 3, TILE.h * meld);
    const set = Array.from({ length: Math.min(3, size) }, (_, i) => flat(at(x + (right ? 2.5 - i : i + 0.5) * w), z + (TILE.h * meld) / 2, meld));
    if (size > 3) set.push({ ...set[1]!, y: set[1]!.y + TILE.d * meld });
    out.melds.push(set);
    x += w * 3 + 0.4;
  }
  return out;
}
/** This player's own open tiles, in one row in front of the rack: as large as there is room for. */
function ownRow(wide: number, z: number, most: number, melds: readonly number[], bonus: number) {
  const units = bonus * TILE.w * 0.86 + melds.length * TILE.w * 3 + Math.max(0, melds.length - 1) * 0.6 + (bonus > 0 && melds.length > 0 ? 1 : 0);
  const s = Math.min(most, wide / Math.max(1, units));
  let x = (-units * s) / 2;
  const out = { melds: [] as Pose[][], bonus: [] as Pose[] };
  for (let i = 0; i < bonus; i++) {
    out.bonus.push(flat(x + TILE.w * 0.43 * s, z, s * 0.85));
    x += TILE.w * 0.86 * s;
  }
  if (bonus > 0) x += s;
  for (const size of melds) {
    const set = Array.from({ length: Math.min(3, size) }, (_, i) => flat(x + (i + 0.5) * TILE.w * s, z, s * 0.985));
    if (size > 3) set.push({ ...set[1]!, y: set[1]!.y + TILE.d * s });
    out.melds.push(set);
    x += (TILE.w * 3 + 0.6) * s;
  }
  return out;
}
/** A row of tiles standing with their backs to the middle. The odd one, just drawn, stands apart. */
function standing(x: number, z: number, along: 'x' | 'z', turn: number, s: number, i: number, n: number): Pose {
  const apart = n % 3 === 2 && i === n - 1 ? 0.5 : 0;
  const d = ((i - (n - 1) / 2) * (TILE.w + 0.06) + apart) * s;
  // Each fills their rack from their own left.
  const back = turn === Math.PI ? -1 : turn < 0 ? 1 : -1;
  return { x: along === 'x' ? x + d * back : x, y: (TILE.h / 2) * s, z: along === 'z' ? z + d * back : z, rx: 0, ry: turn, rz: 0, s };
}

const PITCH = 2.65;
const LEAN = 0.72;
/** The lowest edge of a leaning tile is this far below its middle. */
const SINK = 1.94;

function upright(rules: RuleSet): Layout {
  const three = rules === 'my3';
  // Nearer than this, the upper step of the rack hides the table.
  const middle = three ? { x: 13.2, from: -12.6, to: 2.9 } : { x: 8.6, from: -17.2, to: 2.9 };
  const pool = poolIn(middle, three ? [[16, 0.92], [36, 0.74], [60, 0.6]] : [[16, 0.9], [36, 0.72], [84, 0.54]]);
  const front = (x: number): Pose => ({ x, y: 0.9 + SINK, z: 17.5, rx: -LEAN, ry: 0, rz: 0, s: 1 });
  const areas: Record<Exclude<Place, 'me'>, Area> = three
    ? { left: { left: -15.4, top: -22.8, wide: 14.4, meld: 0.72, flower: 0.6 }, right: { left: 1, top: -22.8, wide: 14.4, meld: 0.72, flower: 0.6, right: true }, top: { left: 0, top: 0, wide: 1, meld: 1, flower: 1 } }
    : {
        left: { left: -15.3, top: -21, wide: 6.35, meld: 0.78, flower: 0.56 },
        right: { left: 8.95, top: -21, wide: 6.35, meld: 0.78, flower: 0.56, right: true },
        top: { left: -8.6, top: -24.2, wide: 17.2, meld: 0.62, flower: 0.5 },
      };
  return {
    // Seen from the front of the nearer step, which has to fit from side to side.
    shot: { eye: [0, 46, 40], look: [0, 0, -1], width: 22.1, at: 46, minFov: 33.5 },
    table: { w: 46, d: 74, z: -8 },
    rack: 21.9,
    wood: [
      { w: 21.9, h: 0.9, d: 5, y: 0.45, z: 17.2 },
      { w: 21.9, h: 3.6, d: 3.4, y: 1.8, z: 13.3 },
      { w: 21.9, h: 1.5, d: 0.7, y: 0.75, z: 19.6 },
      { w: 21.9, h: 4.3, d: 0.6, y: 2.15, z: 15 },
    ],
    hand(i, n) {
      const behind = Math.max(0, n - 7);
      // Both rows begin at the left, like two lines of writing. The right end of the upper one stays free: see `feel`.
      if (i < behind) return { x: (i - 3.5) * PITCH - 0.1, y: 3.6 + SINK, z: 13, rx: -LEAN, ry: 0, rz: 0, s: 1 };
      return front((i - behind + (7 - (n - behind)) / 2 - 3.5) * PITCH - 0.1);
    },
    drawn: (n) => front((Math.min(7, n) + (7 - Math.min(7, n)) / 2 - 3.5) * PITCH + 0.14),
    // In the right hand, over the place it will stand in, and in front of no tile of the hand.
    feel: { x: 5, y: 22.1, z: 21.9, rx: 0.923, ry: Math.PI, rz: 0, s: 1.3 },
    rival(place, i, n) {
      if (three) return standing(place === 'right' ? 8.2 : -8.2, -24.4, 'x', Math.PI, 0.4, i, n);
      if (place === 'top') return standing(0, -26, 'x', Math.PI, 0.46, i, n);
      return standing(place === 'right' ? 16.3 : -16.3, -12.4, 'z', place === 'right' ? Math.PI / 2 : -Math.PI / 2, 0.5, i, n);
    },
    open: (place, melds, bonus) => (place === 'me' ? ownRow(22, 4.5, 0.78, melds, bonus) : openIn(areas[place], melds, bonus)),
    middle,
    pool,
    wall: { x: -16, y: 6, z: -20, rx: Math.PI / 2, ry: 0, rz: 0.6, s: 0.9 },
  };
}

function lying(rules: RuleSet): Layout {
  const three = rules === 'my3';
  const middle = three ? { x: 17, from: -11.4, to: 6 } : { x: 15.8, from: -14.6, to: 6 };
  const pool = poolIn(middle, [[16, 0.92], [36, 0.76], [84, 0.56]]);
  const RACK = 38.4;
  const at = (x: number): Pose => ({ x, y: 0.9 + SINK, z: 17.5, rx: -LEAN, ry: 0, rz: 0, s: 1 });
  const areas: Record<Exclude<Place, 'me'>, Area> = three
    ? { left: { left: -27, top: -19.4, wide: 25.6, meld: 0.58, flower: 0.52 }, right: { left: 1.4, top: -19.4, wide: 25.6, meld: 0.58, flower: 0.52, right: true }, top: { left: 0, top: 0, wide: 1, meld: 1, flower: 1 } }
    : {
        left: { left: -22.6, top: -17, wide: 5.9, meld: 0.66, flower: 0.52 },
        right: { left: 16.7, top: -17, wide: 5.9, meld: 0.66, flower: 0.52, right: true },
        top: { left: -15.5, top: -19.8, wide: 31, meld: 0.56, flower: 0.5 },
      };
  return {
    shot: { eye: [0, 29, 45], look: [0, 0, 4.2], width: 38.8, at: 36.6, minFov: 27.6 },
    table: { w: 84, d: 60, z: -6 },
    rack: RACK,
    wood: [
      { w: RACK, h: 0.9, d: 5, y: 0.45, z: 17.2 },
      { w: RACK, h: 1.5, d: 0.7, y: 0.75, z: 19.6 },
      { w: RACK, h: 2.6, d: 0.6, y: 1.3, z: 15 },
    ],
    hand: (i, n) => at((i + (13 - n) / 2 - 6.5) * PITCH - 0.15),
    drawn: (n) => at((n + (13 - n) / 2 - 6.5) * PITCH + 0.35),
    // Where the right thumb is on a phone held in both hands, and just clear of the row.
    feel: { x: 9, y: 14.9, z: 24.85, rx: 0.66, ry: Math.PI, rz: 0, s: 1.25 },
    rival(place, i, n) {
      if (three) return standing(place === 'right' ? 14 : -14, -21.2, 'x', Math.PI, 0.52, i, n);
      if (place === 'top') return standing(0, -21.6, 'x', Math.PI, 0.52, i, n);
      return standing(place === 'right' ? 24.6 : -24.6, -7.4, 'z', place === 'right' ? Math.PI / 2 : -Math.PI / 2, 0.56, i, n);
    },
    open: (place, melds, bonus) => (place === 'me' ? ownRow(38, 9.2, 0.74, melds, bonus) : openIn(areas[place], melds, bonus)),
    middle,
    pool,
    wall: { x: -30, y: 6, z: -14, rx: Math.PI / 2, ry: 0, rz: 0.6, s: 0.9 },
  };
}

export const layoutFor = (rules: RuleSet, wide: boolean): Layout => (wide ? lying(rules) : upright(rules));
