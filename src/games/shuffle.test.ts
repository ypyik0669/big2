import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck } from '../engine/cards.ts';
import { shuffledDeck } from '../engine/shuffle.ts';
import { shuffled } from './shuffle.ts';

const bytes = (seed: number) => () => (seed = (seed * 109 + 57) % 256);

test('it is the shuffle the card table uses, for a list of any length up to 256', () => {
  assert.deepEqual(shuffled(fullDeck(), bytes(9)), shuffledDeck(bytes(9)));
  const list = Array.from({ length: 148 }, (_, i) => i);
  const mixed = shuffled(list, bytes(3));
  assert.notDeepEqual(mixed, list);
  assert.deepEqual([...mixed].sort((a, b) => a - b), list);
  assert.deepEqual(list[0], 0, 'the list it is given stays as it was');
  assert.throws(() => shuffled(new Array(257).fill(0), bytes(1)));
});
