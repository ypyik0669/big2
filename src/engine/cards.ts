/**
 * A card is an integer 0..51.
 *   rank = card >> 2   0 = '3' … 10 = 'K', 11 = 'A', 12 = '2' (highest)
 *   suit = card & 3    0 = ♦, 1 = ♣, 2 = ♥, 3 = ♠ (highest)
 * Comparing two card numbers compares rank first, then suit, so 3♦ (0) is the
 * lowest card and 2♠ (51) the highest.
 */
export type Card = number;

export const RANK_LABELS: readonly string[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const SUIT_SYMBOLS: readonly string[] = ['♦', '♣', '♥', '♠'];
const SUIT_LETTERS = 'dchs';

export const rankOf = (card: Card): number => card >> 2;
export const suitOf = (card: Card): number => card & 3;
export const makeCard = (rank: number, suit: number): Card => rank * 4 + suit;

export const THREE_OF_DIAMONDS: Card = 0;
export const RANK_TWO = 12;

export function isCard(value: unknown): value is Card {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 51;
}

export function cardLabel(card: Card): string {
  return `${RANK_LABELS[rankOf(card)]}${SUIT_SYMBOLS[suitOf(card)]}`;
}

/** Test and debug notation: '3d 10s Ah 2c', space separated, suits d c h s. */
export function parseCards(text: string): Card[] {
  return text
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .map((token) => {
      const rank = RANK_LABELS.indexOf(token.slice(0, -1).toUpperCase());
      const suit = SUIT_LETTERS.indexOf(token.slice(-1).toLowerCase());
      if (rank < 0 || suit < 0) throw new Error(`Unknown card: ${token}`);
      return makeCard(rank, suit);
    });
}

export function sortCards(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => a - b);
}

export function fullDeck(): Card[] {
  return Array.from({ length: 52 }, (_, index) => index);
}
