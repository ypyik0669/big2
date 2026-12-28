import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffledDeck } from './shuffle.ts';

function streamOf(bytes: number[]): () => number {
  let index = 0;
  return () => {
    if (index >= bytes.length) throw new Error('byte stream exhausted');
    return bytes[index++]!;
  };
}
const patterned = (length: number) => Array.from({ length }, (_, i) => (i * 37 + 11) % 256);

test('the shuffle returns every card exactly once', () => {
  const deck = shuffledDeck(streamOf(patterned(400)));
  assert.equal(deck.length, 52);
  assert.deepEqual([...deck].sort((a, b) => a - b), Array.from({ length: 52 }, (_, i) => i));
});

test('the same byte stream always gives the same deck', () => {
  assert.deepEqual(shuffledDeck(streamOf(patterned(400))), shuffledDeck(streamOf(patterned(400))));
});

test('different byte streams give different decks', () => {
  const other = patterned(400).map((b) => (b + 1) % 256);
  assert.notDeepEqual(shuffledDeck(streamOf(patterned(400))), shuffledDeck(streamOf(other)));
});

test('Fisher–Yates walks from the last card down, swapping with index byte % n', () => {
  // With every byte 0 each card in turn swaps with position 0, which rotates the deck by one.
  const expected = [...Array.from({ length: 51 }, (_, i) => i + 1), 0];
  assert.deepEqual(shuffledDeck(streamOf(new Array(51).fill(0))), expected);
});

test('bytes at or above the rejection limit are skipped', () => {
  // First draw is over 52 values: limit = 256 - (256 % 52) = 208, so 208 and 255 are rejected, 207 is not.
  const rest = patterned(400);
  assert.deepEqual(shuffledDeck(streamOf([255, 208, ...rest])), shuffledDeck(streamOf(rest)));
  assert.notDeepEqual(shuffledDeck(streamOf([207, ...rest])), shuffledDeck(streamOf(rest)));
});
