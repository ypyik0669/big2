/** Plays fish, prawn and crab for a computer-controlled seat. It sees what a player in its place would see, and nothing else. */
import { shuffled } from '../shuffle.ts';
import { PICTURES, view, type FishPrawnMove, type FishPrawnState } from './fishprawn.ts';

/** In so many rounds at the end it looks at who is in front. */
const LATE = 2;
/** Whoever is further behind than this will hardly catch up with one marker here and one there. */
const FAR = 4;

export function chooseFishPrawnMove(state: FishPrawnState, seat: number, random: () => number = Math.random): FishPrawnMove {
  const seen = view(state, seat);
  if (seen.can!.lift) return { t: 'lift' };
  const together = howManyTogether(seen, random());
  const some = shuffled(PICTURES, () => Math.floor(random() * 256));
  // The first picture gets that many, and each of the others one.
  return { t: 'mark', on: [0, 1, 2].map((i) => some[Math.max(0, i - together + 1)]!) };
}

/**
 * How many markers go on the same picture. On average that changes nothing, but the more there are, the further it goes up
 * or down. Near the end somebody far behind needs just that, and whoever leads does not. Before that it goes by mood.
 */
function howManyTogether({ points, yourSeat, round, rounds }: ReturnType<typeof view>, mood: number): number {
  const lead = points[yourSeat]! - Math.max(...points.filter((_, seat) => seat !== yourSeat));
  const late = rounds - round < LATE;
  if (late && lead < -FAR) return 3;
  if (late && lead > 0) return 1;
  return mood < 0.4 ? 1 : mood < 0.8 ? 2 : 3;
}
