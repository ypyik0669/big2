import { fullDeck, type Card } from './cards.ts';

/**
 * Deterministic Fisher–Yates shuffle driven by a byte stream, so anyone holding
 * the same bytes can reproduce the deal.
 *
 * Start from the deck in order (0..51). For i from 51 down to 1: let n = i + 1
 * and limit = 256 - (256 % n); read bytes until one is below limit (rejection
 * sampling, so every index is equally likely); swap deck[i] with deck[byte % n].
 */
export function shuffledDeck(nextByte: () => number): Card[] {
  const deck = fullDeck();
  for (let i = deck.length - 1; i >= 1; i--) {
    const n = i + 1;
    const limit = 256 - (256 % n);
    let byte = nextByte();
    while (byte >= limit) byte = nextByte();
    const j = byte % n;
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}
