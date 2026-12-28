import type { Card } from '../engine/index.ts';

/**
 * What one finger on the hand of cards is doing. No DOM here: positions and times in, meaning out.
 *
 * Sideways looks through the hand. Up pulls cards out of it: a little way picks a card, further, or
 * with a flick, throws. Everything can be taken back by moving back before letting go.
 */
export interface Touch {
  /** The card it landed on, or null beside the cards. */
  card: Card | null;
  kind: 'tap' | 'slide' | 'pull';
  /** It slid to a card first and pulled from there: `card` is no longer the one in question. */
  turned: boolean;
  /** Where the movement that counts began. */
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Where it has been in the last moments. */
  trail: { x: number; y: number; at: number }[];
}

/** What the finger finds: whether any cards are picked, and whether it landed on one of them. */
export interface Found {
  picks: boolean;
  onPicked: boolean;
}

export type Outcome = 'tap' | 'pick' | 'putBack' | 'throw' | 'nothing';

// Distances in CSS pixels, speeds in pixels per ms.
const SLIDE_START = 8;
const PULL_START = 12;
/** How far back a change of direction or a flick is judged. */
const TRAIL_MS = 120;
const FLICK_MS = 80;
/** A thumb swings in an arc: a pull this short that goes sideways was the start of a slide. */
const ARC_HEIGHT = 40;
const ARC_WIDTH = 24;
/** A slide that turns upwards this much is pulling out the card it came to. */
const TURN_HEIGHT = 28;
/** How far cards have to be pulled to be thrown, and how far with a flick: cards picked before, then a card straight from the hand. */
const THROW = { picks: { pull: 56, flick: 24, speed: 0.5 }, single: { pull: 90, flick: 50, speed: 0.6 } };
const PICK_PULL = 16;
const PUT_BACK = 24;
/** Going back down this fast, the player has changed their mind. */
const TAKEN_BACK = -0.25;

export function touchDown(card: Card | null, x: number, y: number, at: number): Touch {
  return { card, kind: 'tap', turned: false, startX: x, startY: y, x, y, trail: [{ x, y, at }] };
}

export function touchMove(touch: Touch, x: number, y: number, at: number): Touch {
  const trail = [...touch.trail.filter((point) => at - point.at <= TRAIL_MS), { x, y, at }];
  const next: Touch = { ...touch, x, y, trail };
  const across = Math.abs(x - touch.startX);
  const along = Math.abs(y - touch.startY);
  const lately = { across: Math.abs(x - trail[0]!.x), up: trail[0]!.y - y };

  if (touch.kind === 'tap') {
    if (across > SLIDE_START && across >= along) next.kind = 'slide';
    else if (along > PULL_START && along > across) next.kind = 'pull';
  } else if (touch.kind === 'pull') {
    if (along < ARC_HEIGHT && lately.across > ARC_WIDTH && lately.across > 2 * Math.abs(lately.up)) next.kind = 'slide';
  } else if (lately.up > TURN_HEIGHT && lately.up > 2 * lately.across) {
    return { ...next, kind: 'pull', turned: true, startX: trail[0]!.x, startY: trail[0]!.y };
  }
  return next;
}

/** Upwards speed at the moment `at`. A finger that has stopped sends nothing, so old positions do not count. */
function flick(touch: Touch, at: number): number {
  const recent = touch.trail.filter((point) => at - point.at <= FLICK_MS);
  const [first, last] = [recent[0], recent.at(-1)];
  return first && last && last.at > first.at ? (first.y - last.y) / (last.at - first.at) : 0;
}

/** Whether letting go here, without a flick, throws. */
export function wouldThrow(touch: Touch, found: Found): boolean {
  if (touch.kind !== 'pull' || (!found.picks && touch.card === null)) return false;
  return touch.startY - touch.y >= THROW[found.picks ? 'picks' : 'single'].pull;
}

/** What it meant, now that the finger has lifted. */
export function letGo(touch: Touch, found: Found, at: number = touch.trail.at(-1)!.at): Outcome {
  if (touch.kind === 'tap') return 'tap';
  if (touch.kind === 'slide') return 'nothing';
  const up = touch.startY - touch.y;
  const speed = flick(touch, at);
  if (up <= -PUT_BACK) return found.onPicked ? 'putBack' : 'nothing';
  if (speed < TAKEN_BACK || (!found.picks && touch.card === null)) return 'nothing';
  const enough = THROW[found.picks ? 'picks' : 'single'];
  if (wouldThrow(touch, found) || (up >= enough.flick && speed >= enough.speed)) return 'throw';
  return !found.picks && up >= PICK_PULL ? 'pick' : 'nothing';
}
