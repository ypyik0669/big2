/** Arranging thirteen cards: the hint that the page offers, what bots lay, and what is laid for somebody whose time is up. */
import type { Card } from '../../engine/cards.ts';
import { handOf, rankIn, strength, strengthFrom, type HandRank } from '../pokerhands.ts';
import { ROWS, SIZES, specialOf, SPECIALS, worthOf, type Row, type Rows, type ThirteenMove } from './thirteen.ts';

/** A rank, the height of the card that counts first, 15 being past the ace, and how many of a hundred rows this beats. */
type Mark = readonly [rank: HandRank, height: number, beats: number];
/**
 * How often a row beats the same row of another player. From one mark to the next it rises evenly. Measured on 7,000
 * hands that were themselves arranged for the best, and right within five in a hundred for those arranged by it now.
 */
const MARKS: Record<Row, readonly Mark[]> = {
  front: [
    ['high', 0, 0], ['high', 9, 2], ['high', 13, 10], ['high', 14, 21], ['high', 15, 45],
    ['pair', 2, 45], ['pair', 7, 55], ['pair', 11, 72], ['pair', 14, 92], ['pair', 15, 99],
    ['three', 2, 99], ['three', 15, 100],
  ],
  middle: [
    ['high', 0, 0], ['high', 14, 0], ['high', 15, 2],
    ['pair', 2, 2], ['pair', 7, 5], ['pair', 11, 14], ['pair', 14, 29], ['pair', 15, 38],
    ['twoPairs', 3, 38], ['twoPairs', 7, 44], ['twoPairs', 13, 63], ['twoPairs', 15, 65],
    ['three', 2, 66], ['three', 15, 75],
    ['straight', 5, 75], ['straight', 14, 91],
    ['flush', 7, 92], ['flush', 11, 93], ['flush', 15, 97],
    ['fullHouse', 2, 98], ['fullHouse', 15, 100],
  ],
  back: [
    ['high', 0, 0], ['pair', 2, 0], ['pair', 15, 2],
    ['twoPairs', 3, 2], ['twoPairs', 13, 14],
    ['three', 2, 15], ['three', 15, 16],
    ['straight', 5, 16], ['straight', 14, 36],
    ['flush', 7, 37], ['flush', 11, 39], ['flush', 13, 46], ['flush', 14, 54], ['flush', 15, 67],
    ['fullHouse', 2, 67], ['fullHouse', 15, 95],
    ['four', 2, 95], ['four', 15, 98],
    ['straightFlush', 5, 98], ['straightFlush', 14, 100],
  ],
};
const marksIn = (row: Row) => MARKS[row].map(([rank, height, beats]) => [strengthFrom(rank, [height]), beats / 100] as const);
const SHARES = { front: marksIn('front'), middle: marksIn('middle'), back: marksIn('back') };

/** What a row brings on average from one other player: all it is worth when it wins, and a point less when it does not. */
function expected(row: Row, number: number): number {
  const marks = SHARES[row];
  const next = marks.findIndex(([at]) => at > number);
  let beats = 1;
  if (next > 0) {
    const [[low, few], [high, many]] = [marks[next - 1]!, marks[next]!];
    beats = few + ((many - few) * (number - low)) / (high - low);
  }
  return beats * worthOf(row, rankIn(number)) - (1 - beats);
}

/** Every choice of so many of thirteen cards, each as thirteen bits. */
const choicesOf = (size: number): number[] => Array.from({ length: 1 << 13 }, (_, bits) => bits).filter((bits) => bits.toString(2).replaceAll('0', '').length === size);
const THREES = choicesOf(SIZES.front);
const FIVES = choicesOf(SIZES.back);
const ALL = (1 << 13) - 1;

/**
 * Goes through all 72,072 ways to lay the cards, and finds the one that brings the most on average. The chance to beat
 * everybody in all rows is left out: weighing it changes few hands and brings a hundredth of a point.
 */
function bestRows(hand: readonly Card[]): { rows: Rows; points: number } {
  const taken = (bits: number) => hand.filter((_, i) => bits & (1 << i));
  const each = () => new Float64Array(ALL + 1);
  const number = each();
  const brings = { front: each(), middle: each(), back: each() };
  for (const [choices, rows] of [[THREES, ['front']], [FIVES, ['middle', 'back']]] as const)
    for (const bits of choices) {
      number[bits] = strength(taken(bits));
      for (const row of rows) brings[row][bits] = expected(row, number[bits]);
    }

  let points = -Infinity;
  let best = { front: 0, middle: 0, back: 0 };
  for (const back of FIVES)
    for (const front of THREES) {
      if (front & back) continue;
      const middle = ALL ^ front ^ back;
      if (number[front]! > number[middle]! || number[middle]! > number[back]!) continue;
      const sum = brings.front[front]! + brings.middle[middle]! + brings.back[back]!;
      if (sum <= points) continue;
      points = sum;
      best = { front, middle, back };
    }
  const [front, middle, back] = ROWS.map((row) => handOf(taken(best[row])).cards) as [Card[], Card[], Card[]];
  return { rows: { front, middle, back }, points };
}

/** The arrangement that does best against people who arrange well too. It may always be laid. */
export const suggest = (hand: readonly Card[]): Rows => bestRows(hand).rows;

/** What a bot does. It knows these thirteen cards and nothing else. */
export function chooseThirteenMove(hand: readonly Card[]): ThirteenMove {
  const { rows, points } = bestRows(hand);
  const special = specialOf(hand)?.special;
  // Now and then the rows are worth more, with four of a kind in the middle for example.
  return special && SPECIALS[special] >= points ? { t: 'special' } : { t: 'arrange', ...rows };
}
