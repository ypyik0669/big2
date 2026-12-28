/**
 * What cards are worth in poker: three or five of them, or the best five of six or seven. The ace is the highest card,
 * and the lowest only in A-2-3-4-5, which is the lowest straight. Suits never decide between two hands.
 */
import { suitOf, type Card } from '../engine/cards.ts';

/** Weakest first. Three cards are a high card, a pair or three of a kind, and nothing else. */
export const HAND_RANKS = ['high', 'pair', 'twoPairs', 'three', 'straight', 'flush', 'fullHouse', 'four', 'straightFlush'] as const;
export type HandRank = (typeof HAND_RANKS)[number];

/** A hand to be shown. */
export interface Hand {
  rank: HandRank;
  /** What decides between two hands of this rank, most important first: kings over fives are [13, 5], A-2-3-4-5 is [5]. */
  by: number[];
  /** The three or five cards that count, in the order in which one reads them. */
  cards: Card[];
}

/** Ace 14, king 13, down to 2. */
export const heightOf = (card: Card): number => (((card >> 2) + 1) % 13) + 2;

/** A set of heights, as bits: 1 << 14 stands for an ace. */
type Heights = number;
const highest = (heights: Heights): number => 31 - Math.clz32(heights);
const without = (heights: Heights, height: number): Heights => heights & ~(1 << height);
function countOf(heights: Heights): number {
  let count = 0;
  for (let left = heights; left; left = without(left, highest(left))) count++;
  return count;
}

/** The top of the highest straight among these heights, or 0. */
function straightIn(heights: Heights): number {
  // The ace also stands below the 2.
  const all = heights | ((heights >> 13) & 2);
  const bottoms = all & (all >> 1) & (all >> 2) & (all >> 3) & (all >> 4);
  return bottoms ? highest(bottoms) + 4 : 0;
}

/** A hand is written as a number of six digits, the rank and five heights, and each digit has to have room for an ace. */
const BASE = 15;
/** The strength of a hand of this rank, decided by these heights. */
export function strengthFrom(rank: HandRank, by: readonly number[]): number {
  let number = HAND_RANKS.indexOf(rank);
  for (let place = 0; place < 5; place++) number = number * BASE + (by[place] ?? 0);
  return number;
}
/** The other way round: the rank of a hand with this strength. */
export const rankIn = (number: number): HandRank => HAND_RANKS[Math.floor(number / BASE ** 5)]!;

/** The heights that make the rank, and then so many of the others, from the highest down. */
function numberFor(rank: HandRank, made: readonly number[], others: Heights = 0, count = 0): number {
  const by = [...made];
  for (let left = others; left && count > 0; count--) {
    by.push(highest(left));
    left = without(left, highest(left));
  }
  return strengthFrom(rank, by);
}

/** What these cards are worth, as one number: the greater one wins, and equal ones share. Takes three, five, six or seven cards. */
export function strength(cards: readonly Card[]): number {
  // The heights of which there are at least one, two, three and four.
  let one = 0;
  let two = 0;
  let three = 0;
  let four = 0;
  const suits = [0, 0, 0, 0];
  for (const card of cards) {
    const height = 1 << heightOf(card);
    four |= three & height;
    three |= two & height;
    two |= one & height;
    one |= height;
    suits[suitOf(card)]! |= height;
  }

  const flush = suits.find((heights) => countOf(heights) >= 5) ?? 0;
  const [inSuit, straight] = [straightIn(flush), straightIn(one)];
  if (inSuit) return numberFor('straightFlush', [inSuit]);
  if (four) return numberFor('four', [highest(four)], without(one, highest(four)), 1);
  const triple = three && highest(three);
  const pairs = triple ? without(two, triple) : two;
  if (triple && pairs) return numberFor('fullHouse', [triple, highest(pairs)]);
  if (flush) return numberFor('flush', [], flush, 5);
  if (straight) return numberFor('straight', [straight]);
  if (triple) return numberFor('three', [triple], without(one, triple), 2);
  if (!pairs) return numberFor('high', [], one, 5);
  const first = highest(pairs);
  const second = without(pairs, first) && highest(without(pairs, first));
  return second ? numberFor('twoPairs', [first, second], without(without(one, first), second), 1) : numberFor('pair', [first], without(one, first), 3);
}

/** These cards as a hand to be shown: of six or seven, the best five. */
export function handOf(cards: readonly Card[]): Hand {
  const number = strength(cards);
  const counted = [...cards];
  // A card can go if the others are worth as much without it.
  while (counted.length > 5) counted.splice(counted.findIndex((spare) => strength(counted.filter((card) => card !== spare)) === number), 1);

  const rank = rankIn(number);
  const by = [4, 3, 2, 1, 0].map((place) => Math.floor(number / BASE ** place) % BASE).filter((height) => height > 0);
  const aceIsLow = by[0] === 5 && (rank === 'straight' || rank === 'straightFlush');
  const height = (card: Card) => (aceIsLow && heightOf(card) === 14 ? 1 : heightOf(card));
  const alike = (card: Card) => counted.filter((other) => heightOf(other) === heightOf(card)).length;
  return { rank, by, cards: counted.sort((a, b) => alike(b) - alike(a) || height(b) - height(a)) };
}
