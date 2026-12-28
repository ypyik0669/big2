import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../engine/cards.ts';
import { bytesFrom } from './check.ts';
import { handOf, heightOf, strength } from './pokerhands.ts';
import { shuffled } from './shuffle.ts';

const worth = (text: string) => strength(parseCards(text));
const read = (text: string) => {
  const { rank, by } = handOf(parseCards(text));
  return [rank, ...by];
};

test('the ace is the highest card and the 2 the lowest', () => {
  assert.deepEqual(parseCards('Ad Kc Qh Js 10d 3c 2h').map(heightOf), [14, 13, 12, 11, 10, 3, 2]);
});

test('every kind of five cards is known by its name and what decides between two of them', () => {
  assert.deepEqual(read('9d 10d Jd Qd Kd'), ['straightFlush', 13]);
  assert.deepEqual(read('7d 7c 7h 7s 2d'), ['four', 7, 2]);
  assert.deepEqual(read('5d Kc 5h Ks Kd'), ['fullHouse', 13, 5]);
  assert.deepEqual(read('2h 9h Ah 5h 6h'), ['flush', 14, 9, 6, 5, 2]);
  assert.deepEqual(read('4d 8c 6h 5s 7d'), ['straight', 8]);
  assert.deepEqual(read('4d 4c 6h 4s Kd'), ['three', 4, 13, 6]);
  assert.deepEqual(read('4d 4c Ah As Kd'), ['twoPairs', 14, 4, 13]);
  assert.deepEqual(read('10d 3c 10h 2s Kd'), ['pair', 10, 13, 3, 2]);
  assert.deepEqual(read('10d 3c Ah 2s Kd'), ['high', 14, 13, 10, 3, 2]);
});

test('hands go up from a high card to a straight flush, and within a kind by the most important cards first', () => {
  const upwards = [
    '2d 3c 4h 5s 7d',
    '3d 4c 5h 7s 8d',
    'Ad 9c 5h 3s 2d',
    'Ad 9c 5h 4s 2d',
    '2d 2c 3h 4s 5d',
    '2d 2c Ah 4s 5d',
    '3d 3c 2h 4s 5d',
    'Ad Ac Kh Qs Jd',
    '2d 2c 3h 3s 4d',
    '5d 5c 3h 3s 4d',
    '5d 5c 4h 4s 2d',
    '5d 5c 4h 4s Ad',
    '2d 2c 2h 3s 4d',
    '2d 2c 2h Ks 4d',
    'Ad Ac Ah 2s 3d',
    'Ad 2c 3h 4s 5d',
    '2d 3c 4h 5s 6d',
    '10d Jc Qh Ks Ad',
    '2d 3d 4d 5d 7d',
    'Ah 3h 4h 5h 7h',
    'Ah 3h 4h 6h 7h',
    '2d 2c 2h 3s 3d',
    '2d 2c 2h As Ad',
    '3d 3c 3h 2s 2d',
    '2d 2c 2h 2s 3d',
    '2d 2c 2h 2s Ad',
    '3d 3c 3h 3s 2d',
    'Ad 2d 3d 4d 5d',
    '2s 3s 4s 5s 6s',
    '10d Jd Qd Kd Ad',
  ];
  for (let i = 1; i < upwards.length; i++) assert.ok(worth(upwards[i]!) > worth(upwards[i - 1]!), `${upwards[i]} beats ${upwards[i - 1]}`);
});

test('suits never decide between two hands', () => {
  assert.equal(worth('Ah 3h 4h 5h 7h'), worth('As 3s 4s 5s 7s'));
  assert.equal(worth('10d Jc Qh Ks Ad'), worth('10s Js Qd Kc Ah'));
  assert.equal(worth('9d 9c 4h 3s 2d'), worth('9h 9s 4c 3d 2s'));
});

test('a straight does not go round the ace', () => {
  assert.equal(read('Qd Kc Ah 2s 3d')[0], 'high');
  assert.equal(read('Jd Qc Kh As 2d')[0], 'high');
});

test('three cards make a pair or three of a kind and nothing more', () => {
  assert.deepEqual(read('Qd Kd Ad'), ['high', 14, 13, 12]);
  assert.deepEqual(read('5d 6c 7h'), ['high', 7, 6, 5]);
  assert.deepEqual(read('5d Kc 5h'), ['pair', 5, 13]);
  assert.deepEqual(read('5d 5c 5h'), ['three', 5]);
});

test('three cards can be compared with five: when all three are equalled, the five are ahead', () => {
  assert.ok(worth('Ad Kc Qh') < worth('Ac Kh Qs 3d 2c'));
  assert.ok(worth('Ad Kc Qh') > worth('Ac Kh Js 10d 9c'));
  assert.ok(worth('9d 9c Kh') < worth('9h 9s Kd 3d 2c'));
  assert.ok(worth('9d 9c Ah') > worth('9h 9s Kd Qd Jc'));
  assert.ok(worth('2d 2c 2h') > worth('Ad Ac Kh Ks Qd'));
});

test('of all five-card hands there are as many of each kind as the books say', () => {
  // The weakest of every kind. Everything from there up to the next one has to be of that kind.
  const weakest = ['2d 2c 3h 4s 5d', '3d 3c 2h 2s 4d', '2d 2c 2h 3s 4d', 'Ad 2c 3h 4s 5d', '2d 3d 4d 5d 7d', '2d 2c 2h 3s 3d', '2d 2c 2h 2s 3d', 'Ad 2d 3d 4d 5d'].map(worth);
  const counts = new Array<number>(9).fill(0);
  const cards: Card[] = [0, 0, 0, 0, 0];
  const pick = (place: number, from: number) => {
    if (place === 5) {
      const value = strength(cards);
      let kind = 0;
      while (kind < weakest.length && value >= weakest[kind]!) kind++;
      counts[kind]!++;
      return;
    }
    for (let card = from; card < 52; card++) {
      cards[place] = card;
      pick(place + 1, card + 1);
    }
  };
  pick(0, 0);
  assert.deepEqual(counts, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
});

/** Every choice of five of these cards. */
const fives = (cards: Card[]): Card[][] => {
  const out: Card[][] = [];
  const pick = (from: number, taken: Card[]) => {
    if (taken.length === 5) return void out.push(taken);
    for (let i = from; i < cards.length; i++) pick(i + 1, [...taken, cards[i]!]);
  };
  pick(0, []);
  return out;
};

test('of six or seven cards the best five count, and those five are named', () => {
  const bytes = bytesFrom(5);
  for (let round = 0; round < 3000; round++) {
    const cards = shuffled(fullDeck(), bytes).slice(0, 6 + (round % 2));
    const best = Math.max(...fives(cards).map(strength));
    assert.equal(strength(cards), best, `${cards}`);
    const hand = handOf(cards);
    assert.equal(hand.cards.length, 5);
    assert.ok(hand.cards.every((card) => cards.includes(card)));
    assert.equal(strength(hand.cards), best);
  }
});

test('what is easily missed among seven cards', () => {
  assert.deepEqual(read('9d 9c 5h 5s 2d 2c Kh'), ['twoPairs', 9, 5, 13]);
  assert.deepEqual(read('9d 9c 5h 5s 7d 7c 6h'), ['twoPairs', 9, 7, 6]);
  assert.deepEqual(read('9d 9c 9h 5s 5d 5c Kh'), ['fullHouse', 9, 5]);
  assert.deepEqual(read('9d 9c 9h 5s 5d Kc Kh'), ['fullHouse', 9, 13]);
  assert.deepEqual(read('9d 9c 9h 9s 5d 5c 5h'), ['four', 9, 5]);
  assert.deepEqual(read('Ad 2d 3d 4d 5d 6c 7h'), ['straightFlush', 5]);
  assert.deepEqual(read('2h 3h 4d 5h 6h 7s Kh'), ['flush', 13, 6, 5, 3, 2]);
  assert.deepEqual(read('Ad 2c 3h 4s 5d Kc Qh'), ['straight', 5]);
});

test('a hand is laid out as one reads it: what counts first, first', () => {
  const laid = (text: string) => handOf(parseCards(text)).cards.map(heightOf);
  assert.deepEqual(laid('5d Kc 5h Ks Kd'), [13, 13, 13, 5, 5]);
  assert.deepEqual(laid('4d 4c Ah As Kd'), [14, 14, 4, 4, 13]);
  assert.deepEqual(laid('10d 3c 10h 2s Kd'), [10, 10, 13, 3, 2]);
  assert.deepEqual(laid('4d 8c 6h 5s 7d'), [8, 7, 6, 5, 4]);
  assert.deepEqual(laid('3d Ac 4h 5s 2d'), [5, 4, 3, 2, 14]);
  assert.deepEqual(laid('3d Ac 3h'), [3, 3, 14]);
});
