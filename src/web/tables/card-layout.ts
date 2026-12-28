/** Where everybody's cards lie on a table for two to eight, on an upright phone and on one lying on its side. Nothing here draws. */
import type { Shot } from '../stage/stage.ts';

/** The middle of a card, and its size. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Leaning towards the player, or lying flat. */
  rx: number;
  s: number;
}
export interface CardLayout {
  wide: boolean;
  shot: Shot;
  table: { w: number; d: number; z: number };
  /** Card `i` of `n` before this player. */
  own(i: number, n: number): Spot;
  /** Card `i` of `n` before somebody else: the one who plays `step` turns after this player. */
  other(step: number, i: number, n: number): Spot;
  /** Where that player's name stands, behind the cards, and what is said about them, before the cards. */
  plate(step: number): { x: number; y: number; z: number };
  tag(step: number): { x: number; y: number; z: number };
  /** Cards that belong to everybody. */
  middle(i: number, n: number): Spot;
  /** The pack. */
  pack: Spot;
  /** Where one card is held to be turned up slowly. */
  peel: Spot;
}

const CARD = { w: 6.3, h: 8.8 };
const FLAT = -Math.PI / 2;
/** So that a card lies on the one before it. */
const STACK = 0.075;

/** Seats by how many others there are, from the left hand round to the right, and the size of their cards. The fewer, the larger and nearer. */
interface Seating {
  size: number;
  /** For the cards of one of them, from side to side. */
  room: number;
  at: readonly (readonly [x: number, z: number])[];
}
const UPRIGHT: Record<number, Seating> = {
  1: { size: 0.8, room: 18, at: [[0, -15.5]] },
  2: { size: 0.74, room: 14.4, at: [[-7.7, -14.5], [7.7, -14.5]] },
  3: { size: 0.72, room: 11.4, at: [[-9.7, -6.6], [0, -17.4], [9.7, -6.6]] },
  4: { size: 0.62, room: 11, at: [[-9.8, -6.8], [-7.6, -18], [7.6, -18], [9.8, -6.8]] },
  5: { size: 0.5, room: 9.7, at: [[-10.6, -7.6], [-11.2, -19], [0, -19], [11.2, -19], [10.6, -7.6]] },
  6: { size: 0.5, room: 9.7, at: [[-9.3, 2.3], [-10.6, -9], [-7.6, -20], [7.6, -20], [10.6, -9], [9.3, 2.3]] },
  7: { size: 0.5, room: 9.7, at: [[-9.3, 2.3], [-10.6, -9], [-11.5, -20], [0, -20], [11.5, -20], [10.6, -9], [9.3, 2.3]] },
};
const LYING: Record<number, Seating> = {
  1: { size: 0.78, room: 22, at: [[0, -15.4]] },
  2: { size: 0.74, room: 20, at: [[-15, -14.4], [15, -14.4]] },
  3: { size: 0.74, room: 15, at: [[-22, -7], [0, -15.6], [22, -7]] },
  4: { size: 0.68, room: 13, at: [[-24, -5], [-10, -16], [10, -16], [24, -5]] },
  5: { size: 0.66, room: 12, at: [[-24, -4], [-17, -16], [0, -16], [17, -16], [24, -4]] },
  6: { size: 0.66, room: 12, at: [[-22.5, 5.6], [-25, -6], [-10, -16], [10, -16], [25, -6], [22.5, 5.6]] },
  7: { size: 0.66, room: 12, at: [[-22.5, 5.6], [-25, -6], [-18, -16.4], [0, -16.4], [18, -16.4], [25, -6], [22.5, 5.6]] },
};

/** Side by side if there is room for it, and otherwise each a little over the one before. */
const spread = (n: number, size: number, room: number): number => (n < 2 ? 0 : Math.min(CARD.w * size * 1.05, (room - CARD.w * size) / (n - 1)));

export function cardLayout(seats: number, wide: boolean): CardLayout {
  const { size: small, room, at: seating } = (wide ? LYING : UPRIGHT)[seats - 1]!;
  /** Between those at the sides and this player. */
  const middleZ = seats > 6 ? -3.4 : seats > 3 ? 0.6 : -3;
  const lay = (x: number, z: number, i: number, n: number, s: number, space: number): Spot => ({
    x: x + (i - (n - 1) / 2) * spread(n, s, space),
    y: 0.05 + i * STACK,
    z,
    rx: FLAT,
    s,
  });
  return {
    wide,
    shot: wide ? { eye: [0, 29, 45], look: [0, 0, 3.4], width: 46, at: 36.6, minFov: 28.6 } : { eye: [0, 46, 40], look: [0, 0, -1.4], width: 22.6, at: 46, minFov: 34 },
    table: wide ? { w: 90, d: 64, z: -6 } : { w: 46, d: 74, z: -8 },
    own(i, n) {
      const s = n > 3 ? 0.98 : wide ? 0.98 : 1.1;
      const space = wide ? 30 : 21.6;
      return { x: (i - (n - 1) / 2) * spread(n, s, space), y: 3.5 + i * STACK, z: wide ? 15.4 : 13.6, rx: wide ? -0.76 : -0.82, s };
    },
    other(step, i, n) {
      const [x, z] = seating[step - 1]!;
      return lay(x, z, i, n, small, room);
    },
    plate(step) {
      const [x, z] = seating[step - 1]!;
      return { x, y: 0, z: z - (CARD.h * small) / 2 - 0.3 };
    },
    tag(step) {
      const [x, z] = seating[step - 1]!;
      return { x, y: 0.5, z: z + (CARD.h * small) / 2 - 0.4 };
    },
    middle: (i, n) => lay(0, wide ? -4 : middleZ, i, n, wide ? 0.74 : seats > 6 ? 0.5 : 0.62, wide ? 24 : seats > 6 ? 9.6 : 20),
    pack: { x: 0, y: 0.4, z: wide ? -4 : middleZ, rx: FLAT, s: 0.5 },
    peel: { x: 0, y: 6.4, z: wide ? 15 : 13.4, rx: wide ? -0.78 : -0.86, s: wide ? 1.12 : 1.42 },
  };
}

/** Names on about the same height are beside each other. */
const LINE_PX = 24;
/**
 * How wide the name of every seat may be, in pixels, with its middle at this place on a screen of this width: it must not
 * touch the one beside it, nor leave the screen. The name of this player themself stands elsewhere.
 */
export function widthsFor(at: readonly { x: number; y: number }[], me: number, width: number): number[] {
  return at.map(({ x, y }, seat) => {
    if (seat === me) return 0;
    const beside = at.filter((other, i) => i !== seat && i !== me && Math.abs(other.y - y) < LINE_PX).map((other) => Math.abs(other.x - x) - 6);
    return Math.min(...beside, 2 * x - 8, 2 * (width - x) - 8);
  });
}
