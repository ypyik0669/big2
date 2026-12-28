/** Plays for a computer-controlled seat. It is given what a person in its place would see, and nothing else. */
import { fullDeck } from '../../engine/cards.ts';
import { compare, rankOf, type SangongMove, type SangongView } from './sangong.ts';

/**
 * A bot with a ×2 for every round that is left uses it on any round that promises something. For every round more that a
 * ×2 has to last, the round has to promise this much more. Found by letting bots play each other: 0.03 or 0.09 would
 * hardly make a difference.
 */
const PATIENCE = 0.06;

/** What this round brings on average from each of the others if all choose ×1. Any card that does not lie open can be anybody's third. */
export function outlookOf({ open, yourSeat }: SangongView): number {
  const lying = new Set(open.flat());
  const unseen = fullDeck().filter((card) => !lying.has(card));
  const ranks = open.map((two) => unseen.map((third) => rankOf([...two, third])));
  let sum = 0;
  ranks.forEach((theirs, seat) => {
    if (seat === yourSeat) return;
    ranks[yourSeat]!.forEach((mine, i) =>
      theirs.forEach((other, j) => {
        // One card cannot be the third of both.
        if (i === j) return;
        const lead = compare(mine, other);
        sum += lead > 0 ? mine.times : lead < 0 ? -other.times : 0;
      }),
    );
  });
  return sum / (unseen.length * (unseen.length - 1) * (open.length - 1));
}

/** Keeps its ×2 for the better rounds, and is content with less the fewer rounds are left. */
export function chooseSangongMove(seen: SangongView): SangongMove {
  const { can, doubles, points, round, rounds, yourSeat } = seen;
  if (!can?.times.includes(2)) return { t: 'choose', times: 1 };
  // The last round is the last chance to catch up, whatever the cards are.
  const isBehind = points[yourSeat]! < Math.max(...points);
  if (round === rounds && isBehind) return { t: 'choose', times: 2 };
  const roundsForEach = (rounds - round + 1) / doubles[yourSeat]!;
  return { t: 'choose', times: outlookOf(seen) > PATIENCE * Math.max(0, roundsForEach - 1) ? 2 : 1 };
}
