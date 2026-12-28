/** The way cards travel from a hand to the table. No DOM here: poses in, CSS keyframes out. */

/** A card as it is seen: its middle, in pixels from the middle of the cards in play, how it is turned, and how wide it looks. */
export interface Pose {
  x: number;
  y: number;
  /** Degrees. */
  rotate: number;
  width: number;
}

/** How a card lies in its row on the table. */
export interface Rest {
  /** Its middle, from the middle of the row. */
  along: number;
  /** How the row landed: thrown cards never land square. */
  tilt: number;
  shiftX: number;
  shiftY: number;
  width: number;
}

/** How far the table top leans away from the player, in degrees, and how strongly depth shows. The styles of a card in play say the same. */
export const TABLE_TIP = 48;
export const EYE = 820;

export const FLIGHT_MS = 400;
/** The share of the flight after which the card is down. It slides the rest of the way. */
export const LANDS_AT = 0.6;
/** When the first card touches down. */
export const LANDING_MS = FLIGHT_MS * LANDS_AT;
/** Cards thrown together leave the hand one after another, this far apart. */
export const CARD_GAP_MS = 42;
export const FLIGHT_STEPS = 15;
/** How far apart cards played together lie, as a share of their width. */
export const CARD_STEP = 0.4;
/** How far a card is tossed up on its way, as a share of its width. */
const TOSS = 0.45;

const RAD = Math.PI / 180;
const between = (from: number, to: number, share: number) => from + (to - from) * share;

/**
 * Evenly spaced keyframes for one card. In the first it stands where it was held, facing the player. It
 * flies over the table, tips back until it lies flat, touches down, and slides to where it will rest.
 *
 * Every card has a perspective of its own. In a shared 3D space Safari cuts cards that pass through each
 * other; this way they are simply drawn in order, the way they were held and the way they will lie.
 */
export function flightFrames(from: Pose, rest: Rest): Keyframe[] {
  const to = {
    x: rest.shiftX + rest.along * Math.cos(rest.tilt * RAD),
    y: rest.shiftY + rest.along * Math.sin(rest.tilt * RAD),
  };
  return Array.from({ length: FLIGHT_STEPS + 1 }, (_, i) => {
    const time = i / FLIGHT_STEPS;
    const travelled = 1 - (1 - time) ** 2.3;
    const fallen = Math.min(1, time / LANDS_AT);
    const flat = fallen * fallen * (3 - 2 * fallen);
    const up = TOSS * rest.width * 4 * fallen * (1 - fallen);
    return {
      transform:
        `perspective(${EYE}px) rotateX(${TABLE_TIP}deg) translateZ(${up.toFixed(2)}px) rotateX(${(-TABLE_TIP * (1 - flat)).toFixed(3)}deg) ` +
        `translate(${between(from.x, to.x, travelled).toFixed(3)}px, ${between(from.y, to.y, travelled).toFixed(3)}px) ` +
        `rotate(${between(from.rotate, rest.tilt, travelled).toFixed(3)}deg) scale(${between(from.width / rest.width, 1, flat).toFixed(4)})`,
    };
  });
}
