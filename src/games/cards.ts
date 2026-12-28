/** Playing cards as most games count them. The numbering is that of `engine/cards.ts`, which all games share. */
import type { Card } from '../engine/cards.ts';

/** Ace 1, 2 to 10, jack 11, queen 12, king 13. */
export const pips = (card: Card): number => (((card >> 2) + 2) % 13) + 1;
export const isPicture = (card: Card): boolean => pips(card) > 10;
