import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEI, isBonus, kindOf, numberOf, tilesFor } from './tiles.ts';
import { kinds, label } from './notation.ts';

const tally = (list: number[]) => list.reduce((n, kind) => ({ ...n, [kind]: (n[kind] ?? 0) + 1 }), {} as Record<number, number>);

test('the Malaysian set for three has 84 tiles: dots, honours, sixteen that score by themselves and four fei', () => {
  const set = tilesFor('my3');
  assert.equal(set.length, 84);
  assert.equal(new Set(set).size, 84);
  const count = tally(set.map(kindOf));
  for (const kind of kinds('123456789d ESWN RGH')) assert.equal(count[kind], 4, label(kind));
  assert.equal(count[FEI], 4);
  assert.equal(set.filter((tile) => isBonus(kindOf(tile))).length, 16);
  assert.equal(count[kinds('1b')[0]!], undefined);
});

test('the Singapore set for four has 148: three suits, honours, flowers, seasons and four animals', () => {
  const set = tilesFor('sg4');
  assert.equal(set.length, 148);
  const count = tally(set.map(kindOf));
  for (const kind of kinds('123456789d 123456789b 123456789c ESWN RGH')) assert.equal(count[kind], 4, label(kind));
  assert.equal(count[FEI], undefined);
  assert.equal(set.filter((tile) => isBonus(kindOf(tile))).length, 12);
});

test('flowers and seasons carry the number of the seat they belong to, animals and faces none', () => {
  assert.deepEqual(kinds('fl1 fl4 se1 se3 cat face').map(numberOf), [1, 4, 1, 3, 0, 0]);
});
