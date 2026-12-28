import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playOut } from './check.ts';
import { GAMES } from './index.ts';
import { gate } from './gate/index.ts';
import { my3, sg4 } from './mahjong/index.ts';

test('every game that is ready is listed under its own name', () => {
  for (const [id, game] of Object.entries(GAMES)) {
    assert.equal(game.id, id);
    const { min, max, fillTo } = game.seats;
    assert.ok(min <= fillTo && fillTo <= max, id);
  }
});

test('In-Between plays out with any number of people', () => {
  for (let seats = gate.seats.min; seats <= gate.seats.max; seats++)
    playOut(gate, { seats, sessions: 8, seed: seats, after: (state) => state.phase === 'over' || assert.equal(state.points.reduce((a, b) => a + b, 0) + state.pot, 100 * seats) });
});

test('both kinds of mahjong play out', () => {
  playOut(my3, { seats: 3, sessions: 6, seed: 2, after: (state) => assert.equal(state.points.reduce((a, b) => a + b, 0), 0) });
  playOut(sg4, { seats: 4, sessions: 4, seed: 4, after: (state) => assert.equal(state.points.reduce((a, b) => a + b, 0), 0) });
});

test('options that make no sense become the usual ones', () => {
  assert.deepEqual(gate.readOptions({ pairs: 7, seconds: 'soon' }), gate.readOptions(null));
  assert.equal(gate.readOptions({ pairs: 'skip' }).pairs, 'skip');
  assert.deepEqual(my3.readOptions('x'), { rules: 'my3', hands: 4, shooter: 'double', liability: true, least: 5, seconds: 25 });
  assert.deepEqual(sg4.readOptions({ hands: 8, shooter: 'all', liability: false, least: 2, rules: 'my3' }), { rules: 'sg4', hands: 8, shooter: 'all', liability: false, least: 2, seconds: 25 });
});
