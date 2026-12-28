import { rankOf, suitOf, THREE_OF_DIAMONDS, type Card } from './cards.ts';
import { beats, classify, type Combo, type Rules } from './combos.ts';
import type { GameState } from './game.ts';

export type Move = { type: 'play'; cards: Card[] } | { type: 'pass' };

/** Every way to choose `size` items from `items`, in order. */
function choose<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [first, ...rest] = items;
  return [...choose(rest, size - 1).map((tail) => [first!, ...tail]), ...choose(rest, size)];
}

/** One card from each group, every combination. */
function product<T>(groups: readonly (readonly T[])[]): T[][] {
  return groups.reduce<T[][]>((acc, group) => acc.flatMap((prefix) => group.map((item) => [...prefix, item])), [[]]);
}

// Rank sets of the ten straights, A-2-3-4-5 first. Ranks: 0 = '3' … 11 = 'A', 12 = '2'.
const STRAIGHT_RANKS: readonly (readonly number[])[] = [
  [11, 12, 0, 1, 2],
  [12, 0, 1, 2, 3],
  ...Array.from({ length: 8 }, (_, low) => [low, low + 1, low + 2, low + 3, low + 4]),
];

function fiveCardCandidates(hand: readonly Card[]): Card[][] {
  const byRank = new Map<number, Card[]>();
  const bySuit = new Map<number, Card[]>();
  for (const card of hand) {
    byRank.set(rankOf(card), [...(byRank.get(rankOf(card)) ?? []), card]);
    bySuit.set(suitOf(card), [...(bySuit.get(suitOf(card)) ?? []), card]);
  }
  const candidates: Card[][] = [];

  // Straights, including straight flushes.
  for (const ranks of STRAIGHT_RANKS) {
    if (ranks.every((rank) => byRank.has(rank))) candidates.push(...product(ranks.map((rank) => byRank.get(rank)!)));
  }
  // Flushes. Straight flushes were already found above.
  for (const suited of bySuit.values()) {
    candidates.push(...choose(suited, 5).filter((cards) => !isStraight(cards)));
  }
  // Full houses and four of a kind with a kicker.
  for (const [rank, cards] of byRank) {
    const others = hand.filter((card) => rankOf(card) !== rank);
    if (cards.length === 4) candidates.push(...others.map((kicker) => [...cards, kicker]));
    if (cards.length >= 3) {
      const pairs = [...byRank].filter(([r]) => r !== rank).flatMap(([, held]) => choose(held, 2));
      for (const triple of choose(cards, 3)) candidates.push(...pairs.map((pair) => [...triple, ...pair]));
    }
  }
  return candidates;
}

function isStraight(cards: readonly Card[]): boolean {
  const ranks = new Set(cards.map(rankOf));
  return STRAIGHT_RANKS.some((straight) => straight.every((rank) => ranks.has(rank)));
}

/** Every single, pair, triple and five-card hand that can be made from `hand`. */
export function allCombos(hand: readonly Card[], rules: Rules): Combo[] {
  const byRank = new Map<number, Card[]>();
  for (const card of hand) byRank.set(rankOf(card), [...(byRank.get(rankOf(card)) ?? []), card]);

  const candidates: Card[][] = [
    ...hand.map((card) => [card]),
    ...[...byRank.values()].flatMap((cards) => [...choose(cards, 2), ...choose(cards, 3)]),
    ...fiveCardCandidates(hand),
  ];
  return candidates.map((cards) => classify(cards, rules)).filter((combo): combo is Combo => combo !== null);
}

/** Combinations `seat` may play right now. Empty when it is not their turn. */
export function legalPlays(state: GameState, seat: number): Combo[] {
  if (state.winner !== null || state.turn !== seat) return [];
  const { lastPlay } = state;
  return allCombos(state.hands[seat]!, state.rules).filter((combo) => {
    if (state.isOpening && !combo.cards.includes(THREE_OF_DIAMONDS)) return false;
    return !lastPlay || beats(combo, lastPlay.combo);
  });
}

/** What the server plays for a seat that ran out of time: pass, or lead the lowest single. */
export function safeAutoMove(state: GameState, seat: number): Move {
  if (state.lastPlay) return { type: 'pass' };
  return { type: 'play', cards: [state.hands[seat]![0]!] };
}
