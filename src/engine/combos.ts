import { rankOf, sortCards, suitOf, type Card } from './cards.ts';

export const COMBO_TYPES = [
  'single',
  'pair',
  'triple',
  'straight',
  'flush',
  'fullHouse',
  'fourOfAKind',
  'straightFlush',
] as const;
export type ComboType = (typeof COMBO_TYPES)[number];

/** The two house-rule switches a host can set. */
export interface Rules {
  /** 'suit': compare flushes by suit first (SG/MY). 'rank': by highest card first (HK). */
  flushCompare: 'suit' | 'rank';
  /** 'reenter': a player who passed may play again in the same trick. 'locked': a pass locks them out until the trick ends. */
  passRule: 'reenter' | 'locked';
}

export const DEFAULT_RULES: Rules = { flushCompare: 'suit', passRule: 'reenter' };

export interface Combo {
  type: ComboType;
  /** Sorted ascending. */
  cards: Card[];
  /** Strength within the same type, compared lexicographically. */
  key: number[];
}

/** Five-card hands, weakest first. */
const FIVE_CARD_ORDER: readonly ComboType[] = ['straight', 'flush', 'fullHouse', 'fourOfAKind', 'straightFlush'];

const RANK_FIVE = 2;
const RANK_SIX = 3;
const RANK_ACE = 11;
const RANK_TWO = 12;

/**
 * Sequence index of a straight and its top card, or null.
 * A-2-3-4-5 is 0, 2-3-4-5-6 is 1, 3-4-5-6-7 is 2 … 10-J-Q-K-A is 9. Nothing wraps
 * through the 2. The top card is the last card of the sequence as written, so
 * the 5 of A-2-3-4-5 and the 6 of 2-3-4-5-6.
 */
function straightOf(sorted: readonly Card[]): { seq: number; top: Card } | null {
  const ranks = sorted.map(rankOf);
  if (new Set(ranks).size !== 5) return null;
  const has = (rank: number) => ranks.includes(rank);
  const cardOfRank = (rank: number) => sorted[ranks.indexOf(rank)]!;

  if (has(RANK_ACE) && has(RANK_TWO) && has(0) && has(1) && has(RANK_FIVE)) {
    return { seq: 0, top: cardOfRank(RANK_FIVE) };
  }
  if (has(RANK_TWO) && has(0) && has(1) && has(RANK_FIVE) && has(RANK_SIX)) {
    return { seq: 1, top: cardOfRank(RANK_SIX) };
  }
  const low = ranks[0]!;
  const high = ranks[4]!;
  if (high - low === 4 && high <= RANK_ACE) {
    return { seq: low + 2, top: sorted[4]! };
  }
  return null;
}

function classifyFive(sorted: Card[], rules: Rules): Combo | null {
  const straight = straightOf(sorted);
  const suit = suitOf(sorted[0]!);
  const isFlush = sorted.every((card) => suitOf(card) === suit);

  if (straight && isFlush) return { type: 'straightFlush', cards: sorted, key: [straight.seq, suit] };

  const countByRank = new Map<number, number>();
  for (const card of sorted) countByRank.set(rankOf(card), (countByRank.get(rankOf(card)) ?? 0) + 1);
  const rankWithCount = (count: number) => [...countByRank].find(([, n]) => n === count)?.[0];

  const quad = rankWithCount(4);
  if (quad !== undefined) return { type: 'fourOfAKind', cards: sorted, key: [quad] };

  const triple = rankWithCount(3);
  if (triple !== undefined && rankWithCount(2) !== undefined) {
    return { type: 'fullHouse', cards: sorted, key: [triple] };
  }

  if (isFlush) {
    const ranksHighFirst = sorted.map(rankOf).reverse();
    const key = rules.flushCompare === 'suit' ? [suit, ...ranksHighFirst] : [...ranksHighFirst, suit];
    return { type: 'flush', cards: sorted, key };
  }

  if (straight) return { type: 'straight', cards: sorted, key: [straight.seq, suitOf(straight.top)] };
  return null;
}

/** Identifies a play, or returns null if the cards are not a legal combination. */
export function classify(cards: readonly Card[], rules: Rules): Combo | null {
  if (new Set(cards).size !== cards.length) return null;
  const sorted = sortCards(cards);
  const sameRank = sorted.every((card) => rankOf(card) === rankOf(sorted[0]!));

  switch (sorted.length) {
    case 1:
      return { type: 'single', cards: sorted, key: [sorted[0]!] };
    case 2:
      return sameRank ? { type: 'pair', cards: sorted, key: [rankOf(sorted[0]!), suitOf(sorted[1]!)] } : null;
    case 3:
      return sameRank ? { type: 'triple', cards: sorted, key: [rankOf(sorted[0]!)] } : null;
    case 5:
      return classifyFive(sorted, rules);
    default:
      return null;
  }
}

/**
 * Positive when `a` is stronger than `b`, negative when weaker, 0 when equal.
 * Only meaningful for plays of the same size, classified under the same rules.
 */
export function compareCombos(a: Combo, b: Combo): number {
  if (a.type !== b.type) return FIVE_CARD_ORDER.indexOf(a.type) - FIVE_CARD_ORDER.indexOf(b.type);
  for (let i = 0; i < a.key.length; i++) {
    const diff = a.key[i]! - b.key[i]!;
    if (diff !== 0) return diff;
  }
  return 0;
}

/** True when `a` can be played on top of `b`. */
export function beats(a: Combo, b: Combo): boolean {
  return a.cards.length === b.cards.length && compareCombos(a, b) > 0;
}
