/** Plays for a computer-controlled seat. It is given what a person in its place would see, and nothing else. */
import { bestArrangement, type NiuniuMove, type NiuniuView } from './niuniu.ts';

/** Always finds the best passport. What people can beat it at is finding one first. */
export function chooseNiuniuMove({ yourHand, options }: NiuniuView): NiuniuMove {
  const { cards, rank } = bestArrangement(yourHand, options);
  return rank.kind === 'none' ? { t: 'none' } : { t: 'passport', cards: cards.slice(0, 3) };
}
