import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownFan, waitsOf } from './hints.ts';
import { create, optionsFor, view, type MahjongState } from './mahjong.ts';
import { kinds, label, tiles } from './notation.ts';
import type { RuleSet, Tile } from './tiles.ts';

/** What a player sees who holds these tiles. */
function seen(rules: RuleSet, hand: string, { bonus = '', pool = '', least, dealer = 0 }: { bonus?: string; pool?: string; least?: number; dealer?: number } = {}) {
  const taken = new Set<Tile>();
  const state: MahjongState = { ...create({ ...optionsFor(rules), ...(least ? { least } : {}) }), phase: 'claim', dealer };
  state.hands[0] = tiles(hand, taken);
  state.bonus[0] = tiles(bonus, taken);
  state.pool = tiles(pool, taken).map((tile) => ({ seat: 1, tile }));
  // Somebody has thrown a tile already, so nobody wins with the first one.
  state.thrown = state.thrown.map(() => 1);
  return view(state, 0);
}
const waits = (table: ReturnType<typeof seen>) => waitsOf(table).map(({ kind, left, thrown, drawn }) => [label(kind), left, thrown, drawn]);

test('a hand that waits knows for what, how many are left, and what it would be worth', () => {
  // Two pairs: either makes the fourth set. Dots 3, all threes 2, a face 1. Four hidden threes are worth the most there is.
  assert.deepEqual(waits(seen('my3', '111d 333d 555d 77d 99d', { bonus: 'face', pool: '7d 9d 9d' })), [['7d', 1, 6, 10], ['9d', 0, 6, 10]]);
});

test('tiles that complete a hand which is worth too little are told apart', () => {
  const table = seen('my3', '123d 456d EEE SSS G', { bonus: 'se3' });
  // East for the dealer counts twice, and mixed: 3. A flower of somebody else counts nothing.
  assert.deepEqual(waits(table), [['G', 3, null, null]]);
  assert.deepEqual(waits(seen('my3', '123d 456d EEE SSS G', { bonus: 'se3', least: 3 })), [['G', 3, 3, 3]]);
});

test('for four, a hidden hand may win only by drawing the tile itself', () => {
  const [wait] = waitsOf(seen('sg4', '123d 456b 789c 22c NN', { bonus: 'fl2' }));
  assert.equal(wait!.thrown, null);
  assert.equal(wait!.drawn, 1);
});

test('with three of a wind and a fei, the fourth one is waited for like any other tile, and is worth what it is', () => {
  // A fei makes a pair with anything. East counts twice for the dealer, with mixed and the cat: 4.
  const found = waitsOf(seen('my3', '111d 234d 567d EEE *', { bonus: 'cat', least: 3 }));
  assert.equal(found.length, 16);
  const east = found.find(({ kind }) => label(kind) === 'E')!;
  assert.deepEqual([east.left, east.thrown, east.drawn], [1, 4, 4]);
});

test('for four, thirteen orphans wait for the one that is missing, or for any of them if none is', () => {
  const any = waits(seen('sg4', '19d 19b 19c ESWN RGH'));
  assert.deepEqual(any.map(([name]) => name), ['1d', '9d', '1b', '9b', '1c', '9c', 'E', 'S', 'W', 'N', 'R', 'G', 'H']);
  // Three of each are left, and it is worth the most there is, thrown or drawn.
  assert.ok(any.every(([, left, thrown, drawn]) => left === 3 && thrown === 5 && drawn === 5), JSON.stringify(any));
  assert.deepEqual(waits(seen('sg4', '19d 19b 19c ESWN RGG')), [['H', 4, 5, 5]]);
  // Two are missing: that does not wait. And three players have no such hand.
  assert.deepEqual(waits(seen('sg4', '19d 19b 19c ESWN GGG')), []);
  assert.deepEqual(waits(seen('my3', '19d ESWN RGH EE SS R')), []);
});

test('a hand that does not wait has nothing to wait for', () => {
  assert.deepEqual(waits(seen('my3', '147d 258d EE SS W N R')), []);
});

test('thinking of a tile that could be thrown: what the rest would wait for', () => {
  const table = seen('my3', '111d 333d 555d 77d 99d W', { bonus: 'face' });
  const west = table.yourHand.find((tile) => label(tile >> 2) === 'W')!;
  assert.deepEqual(waitsOf(table), []);
  assert.deepEqual(waitsOf(table, west).map(({ kind }) => label(kind)), ['7d', '9d']);
});

test('what lies open is counted: own flowers, animals, sets of dragons and winds', () => {
  assert.equal(shownFan(seen('my3', '123d', { bonus: 'face cat fl1 se2' }), 0), 3);
  const table = seen('sg4', '123d', { bonus: 'fl1' });
  table.melds[0] = [{ type: 'pong', kind: kinds('R')[0]!, tiles: tiles('RRR'), concealed: false, from: 1 }];
  assert.equal(shownFan(table, 0), 2);
  assert.equal(shownFan(table, 1), 0);
});
