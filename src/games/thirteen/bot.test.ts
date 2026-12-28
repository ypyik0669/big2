import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { bytesFrom } from '../check.ts';
import { handOf, heightOf, strength } from '../pokerhands.ts';
import { chooseThirteenMove, suggest } from './bot.ts';
import { thirteen } from './index.ts';
import { apply, create, deal, faultIn, ROWS, type Rows, type ThirteenMove } from './thirteen.ts';

const heights = (cards: readonly Card[]) => cards.map(heightOf).sort((a, b) => a - b);
const suggested = (text: string) => suggest(parseCards(text.replaceAll('|', ' ')));

test('whatever the cards are, what it suggests may be laid', () => {
  const bytes = bytesFrom(21);
  for (let n = 0; n < 300; n++) {
    const hand = shuffledDeck(bytes).slice(0, 13);
    assert.equal(faultIn(suggest(hand), hand), null, `${hand}`);
  }
});

test('it finds what a good player would find', () => {
  for (const [why, text] of [
    ['a hand that has something for every row', 'Qd Qc 3s | 2h 6h 8h Jh Ah | 4s 4d Kd Kc Kh'],
    ['three of a kind in front are worth three points, if the other rows can do without them', 'Ad Ac Ah | 5s 6d 7c 8h 9s | 2h 4h 10h Jh Kh'],
    ['two full houses are better than one and a pair in front', 'Ah Kd Qh | 6h 6s 6d 3s 3d | 10c 10h 10d 7c 7s'],
    ['four of a kind stay together at the back', '3h 3c 2d | 10d Jc Qh Ks Ad | 9d 9c 9h 9s 2c'],
    ['with a full house at the back the better pair goes to the middle', '10s 10h 7d | Qs Qd 8c 6s 4d | Js Jd Jc 3c 3d'],
  ] as const) {
    const rows = suggested(text);
    assert.deepEqual(ROWS.map((row) => heights(rows[row])), text.split('|').map((row) => heights(parseCards(row))), why);
  }
});

test('the cards of a row are in the order in which one reads them', () => {
  const { front, back } = suggested('Qd Qc 3s | 2h 6h 8h Jh Ah | 4s 4d Kd Kc Kh');
  assert.deepEqual([front, back].map((row) => row.map(heightOf)), [[12, 12, 3], [13, 13, 13, 4, 4]]);
});

/** Every choice of five of these cards. */
const fives = (cards: readonly Card[], size = 5): Card[][] => (size === 0 ? [[]] : cards.flatMap((card, i) => fives(cards.slice(i + 1), size - 1).map((rest) => [card, ...rest])));
/** What beginners do: the strongest hand at the back, then the strongest that is left in the middle. */
function backFirst(hand: readonly Card[]): Rows {
  const strongest = (cards: readonly Card[]) => fives(cards).reduce((best, five) => (strength(five) > strength(best) ? five : best));
  const back = strongest(hand);
  const left = hand.filter((card) => !back.includes(card));
  const middle = strongest(left);
  return { front: left.filter((card) => !middle.includes(card)), middle, back };
}

test('it wins against somebody who only looks at the back row', () => {
  const bytes = bytesFrom(33);
  const wins = (row: Rows, other: Rows) => {
    const cards = [row, other].flatMap((rows) => ROWS.flatMap((name) => rows[name]));
    let state = deal(create({ seconds: 75 }, 2), () => 0, [...cards, ...fullDeck().filter((card) => !cards.includes(card))]);
    for (const [seat, rows] of [row, other].entries()) {
      const done = apply(state, seat, { t: 'arrange', ...rows });
      assert.ok(done.ok, done.ok ? '' : done.error);
      state = done.state;
    }
    return state.points[0]!;
  };
  let points = 0;
  const deals = 150;
  for (let n = 0; n < deals; n++) {
    const pack = shuffledDeck(bytes);
    const [one, two] = [pack.slice(0, 13), pack.slice(13, 26)];
    // Each side plays both hands, so that good cards help nobody.
    points += wins(suggest(one), backFirst(two)) + wins(suggest(two), backFirst(one));
  }
  assert.ok(points / (2 * deals) > 0.2, `${points} points in ${2 * deals} deals`);
});

test('a bot shows a special hand, unless its rows are worth more', () => {
  const move = (text: string) => chooseThirteenMove(parseCards(text));
  const special: ThirteenMove = { t: 'special' };
  assert.deepEqual(move('2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks Ad'), special);
  assert.deepEqual(move('2c 2h 4c 4d 6c 6h 8c 8d 10c 10h Qc Qd 3d'), special);
  // Small cards for three points, or four of a kind twice, for twelve.
  const rows = move('7h 6d 5c 8d 8c 8h 8s 2d 9d 9c 9h 9s 3d');
  assert.ok(rows.t === 'arrange');
  assert.deepEqual([handOf(rows.middle), handOf(rows.back)].map(({ rank, by }) => [rank, by[0]]), [['four', 8], ['four', 9]]);
});

test('for somebody whose time is up the same is laid', () => {
  const state = deal(create({ seconds: 75 }, 3), bytesFrom(8));
  for (const seat of [0, 1, 2]) {
    const move = thirteen.auto(state, seat);
    assert.deepEqual(move, thirteen.bot(state, seat, () => 0.5));
    assert.ok(apply(state, seat, move).ok);
  }
});

test('it takes no longer than a blink', () => {
  const bytes = bytesFrom(5);
  const hands = Array.from({ length: 100 }, () => shuffledDeck(bytes).slice(0, 13));
  const begin = performance.now();
  for (const hand of hands) suggest(hand);
  const each = (performance.now() - begin) / hands.length;
  assert.ok(each < 20, `${each.toFixed(1)} ms`);
});
