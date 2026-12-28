import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesFrom } from '../check.ts';
import { chooseFishPrawnMove } from './bot.ts';
import { apply, create, deal, PICTURES, type FishPrawnState, type Picture } from './fishprawn.ts';
import { fishprawn } from './index.ts';

const USUAL = fishprawn.readOptions(null);
const table = (change: Partial<FishPrawnState> = {}): FishPrawnState => deal({ ...create(USUAL, 4), ...change }, () => 0, ['fish', 'fish', 'crab']);
/** Where it puts its markers, many times over, each time with other luck. */
const choices = (state: FishPrawnState, seat = 0): Picture[][] =>
  Array.from({ length: 1200 }, (_, n) => {
    const bytes = bytesFrom(Math.imul(n + 1, 2654435761));
    const move = chooseFishPrawnMove(state, seat, () => bytes() / 256);
    assert.ok(move.t === 'mark' && move.on.length === 3);
    return move.on;
  });
/** On how many pictures: 1 is all on one, 3 one on each. */
const spreads = (all: Picture[][]) => new Set(all.map((on) => new Set(on).size));

test('it does now this and now that, and has no favourite picture', () => {
  const all = choices(table());
  assert.deepEqual([...spreads(all)].sort(), [1, 2, 3]);
  for (const picture of PICTURES) {
    const part = all.flat().filter((on) => on === picture).length / 3600;
    assert.ok(Math.abs(part - 1 / 6) < 0.04, `${picture}: ${part}`);
  }
});

test('far behind when little is left it puts everything on one picture, and in front it takes no chances', () => {
  assert.deepEqual([...spreads(choices(table({ round: 10, points: [-3, 9, 2, 0] })))], [1]);
  assert.deepEqual([...spreads(choices(table({ round: 10, points: [9, 5, 2, 0] })))], [3]);
  assert.deepEqual([...spreads(choices(table({ round: 9, points: [-6, 9, 2, 0] })))], [1]);
  assert.equal(spreads(choices(table({ round: 3, points: [-6, 9, 2, 0] }))).size, 3, 'early on there is time');
  assert.equal(spreads(choices(table({ round: 10, points: [5, 5, 2, 0] }))).size, 3, 'nor when it is level');
});

test('it knows neither the dice nor what the others have chosen', () => {
  const state = table();
  const others = apply(state, 1, { t: 'mark', on: ['crab', 'crab', 'coin'] });
  assert.ok(others.ok);
  const usual = choices(others.state);
  assert.deepEqual(choices({ ...others.state, dice: ['coin', 'gourd', 'prawn'] }), usual);
  assert.deepEqual(choices({ ...others.state, markers: [null, ['fish', 'fish', 'fish'], null, null] }), usual);
});

test('it lifts the cup when that is asked of it', () => {
  const on: Picture[] = ['fish', 'crab', 'coin'];
  const all: FishPrawnState = { ...table(), phase: 'lift', markers: [on, on, on, on] };
  assert.deepEqual(chooseFishPrawnMove(all, 0, () => 0.5), { t: 'lift' });
});
