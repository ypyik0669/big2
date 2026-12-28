import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, fullDeck, parseCards, rankOf, sortCards, suitOf, THREE_OF_DIAMONDS } from './cards.ts';

test('3♦ is the lowest card and 2♠ the highest', () => {
  assert.deepEqual(parseCards('3d'), [0]);
  assert.equal(THREE_OF_DIAMONDS, 0);
  assert.deepEqual(parseCards('2s'), [51]);
});

test('labels use rank then suit symbol', () => {
  assert.equal(cardLabel(51), '2♠');
  assert.equal(cardLabel(parseCards('10h')[0]!), '10♥');
  assert.equal(cardLabel(0), '3♦');
});

test('suits order ♦ < ♣ < ♥ < ♠ within a rank', () => {
  const [d, c, h, s] = parseCards('7d 7c 7h 7s');
  assert.ok(d! < c! && c! < h! && h! < s!);
  assert.deepEqual([d, c, h, s].map((x) => suitOf(x!)), [0, 1, 2, 3]);
  assert.equal(rankOf(d!), rankOf(s!));
});

test('ranks order 3 lowest, then K, A, 2 highest', () => {
  const ranks = parseCards('3d 4d 10d Jd Qd Kd Ad 2d').map(rankOf);
  assert.deepEqual(ranks, [0, 1, 7, 8, 9, 10, 11, 12]);
});

test('sortCards returns a new ascending array', () => {
  const input = parseCards('2s 3d Ah');
  const sorted = sortCards(input);
  assert.deepEqual(sorted.map(cardLabel), ['3♦', 'A♥', '2♠']);
  assert.deepEqual(input.map(cardLabel), ['2♠', '3♦', 'A♥']);
});

test('fullDeck has 52 distinct cards', () => {
  const deck = fullDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck).size, 52);
  assert.deepEqual(deck, [...deck].sort((a, b) => a - b));
});

test('parseCards rejects unknown cards', () => {
  assert.throws(() => parseCards('1x'));
  assert.throws(() => parseCards('3z'));
});

test('parseCards of empty text is empty', () => {
  assert.deepEqual(parseCards(''), []);
});
