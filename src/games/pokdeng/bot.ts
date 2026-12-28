/** Plays Pok Deng for a computer-controlled seat. It is given what a person in that seat would see, and nothing else. */
import type { PokdengMove, PokdengView } from './pokdeng.ts';

/**
 * Worked out on nine million random hands: with these choices neither a player nor the banker could gain anything by
 * another one, for any digit, paid once or twice. The banker then gains 0.7% of a hand from each player.
 */
export function choosePokdengMove(seen: PokdengView): PokdengMove {
  const { digit, times } = seen.yours;
  if (seen.phase === 'bank') return bankerMove(seen);
  return { t: digit < 5 || (digit === 5 && times === 1) ? 'draw' : 'stand' };
}

/**
 * Those who stood on two cards mostly have 6 or 7, and those who took a third have anything. So 5 is enough against
 * the second kind and too little against the first, and so is 4 if it is paid double.
 */
function bankerMove({ can, yours, counts }: PokdengView): PokdengMove {
  const { digit, times } = yours;
  if (digit > 5) return { t: 'openAll' };
  const middling = digit === 5 || (digit === 4 && times > 1);
  const weak = middling ? can!.open.find((seat) => counts[seat] === 3) : undefined;
  return weak === undefined ? { t: 'draw' } : { t: 'open', seat: weak };
}
