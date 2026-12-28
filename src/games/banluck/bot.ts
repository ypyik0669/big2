/** Plays Ban Luck for a computer-controlled seat. It is given what a person in that seat would see, and nothing else. */
import { countOf, type BanluckMove, type BanluckView, type Hand } from './banluck.ts';

/** How often two cards that make 16 tempt it to take another, by the higher of the two. Two eights never do. */
const TEMPTED: Record<number, number> = { 10: 0.26, 9: 0.21 };

/** An ace counts for more than one. With the next card it shrinks, so that card cannot take the hand over 21. */
const aceHigh = ({ cards, total }: Hand): boolean => total > cards.reduce((sum, card) => sum + countOf(card), 0);

export function chooseBanluckMove(seen: BanluckView, random: () => number = Math.random): BanluckMove {
  const can = seen.can!;
  // Playing on with 15 loses almost half a hand, and far more as banker. With an ace and a four it gains a little.
  if (can.stay) return { t: can.run && !aceHigh(seen.yours) ? 'run' : 'stay' };
  if (seen.phase === 'bank') return bankerMove(seen);
  return { t: can.draw && (!can.stand || wantsMore(seen.yours, random)) ? 'draw' : 'stand' };
}

/** Whether a player who may stand takes another card. */
function wantsMore(hand: Hand, random: () => number): boolean {
  const { cards, total } = hand;
  if (aceHigh(hand)) return total <= (cards.length === 3 ? 19 : 18);
  if (total !== 16 || cards.length > 3) return false;
  return cards.length === 3 || random() < (TEMPTED[Math.max(...cards.map(countOf))] ?? 0);
}

/**
 * Those who have taken cards are often over 21 or barely above 16, and those who stand on two are mostly strong. So
 * with a poor total it opens the first kind, and then draws against the second.
 */
function bankerMove({ can, yours, counts }: BanluckView): BanluckMove {
  const { cards, total } = yours;
  const { open } = can!;
  if (open.length === 0 || (aceHigh(yours) && total <= 18)) return { t: 'draw' };
  const two = cards.length === 2;
  const tenSeven = two && total === 17 && cards.some((card) => countOf(card) === 7);
  if (total !== 16 && !tenSeven) return { t: 'openAll' };
  const weak = open.find((seat) => counts[seat]! >= (two && total === 16 ? 4 : 3));
  return weak === undefined ? { t: 'draw' } : { t: 'open', seat: weak };
}
