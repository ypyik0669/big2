/** Plays the turtle game for a computer-controlled seat. It sees what a player in its place would see, and nothing else. */
import type { Card } from '../../engine/cards.ts';
import { shuffled } from '../shuffle.ts';
import { view, type TurtleMove, type TurtleState } from './turtle.ts';

/** How often it pushes a card up, and how often it changes the order of its cards. If that hung on what it holds, one could tell from it who has the turtle. */
const PUSH = 0.25;
const MIX = 0.25;
/**
 * How much likelier it is to take a card that is pushed up than any other: enough for pushing one up to be worth a try,
 * and too little to live on. Whoever always pushes the turtle up gains next to nothing by it.
 */
const TEMPTED = 0.05;

const oneOf = (n: number, random: () => number): number => Math.floor(random() * n);

export function chooseTurtleMove(state: TurtleState, seat: number, random: () => number = Math.random): TurtleMove {
  const { can, yourHand, up } = view(state, seat);
  return can!.hold ? holdOut(yourHand, random) : { t: 'draw', at: pick(can!.draw, up, random) };
}

/** The card pushed up is any card: the turtle no more often than another, so that it says nothing to whoever draws. */
function holdOut(hand: Card[], random: () => number): TurtleMove {
  const order = random() < MIX ? shuffled(hand, () => oneOf(256, random)) : null;
  return { t: 'hold', order, up: random() < PUSH ? oneOf(hand.length, random) : null };
}

/** Any card is as good as another, but one that is pushed up is hard to ignore: a little, and of two cards not at all. */
function pick(count: number, up: number | null, random: () => number): number {
  if (up === null || count < 2) return oneOf(count, random);
  if (random() < Math.min(1 / 2, 1 / count + TEMPTED)) return up;
  const other = oneOf(count - 1, random);
  return other < up ? other : other + 1;
}
