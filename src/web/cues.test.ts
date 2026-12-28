import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../engine/index.ts';
import { cuesFor } from './cues.ts';
import type { TableEvent } from './events.ts';
import { LANDING_MS } from './flight.ts';

const play = (text: string, combo: Extract<TableEvent, { type: 'play' }>['combo'], left: number, seat = 2): TableEvent => ({
  type: 'play', seat, cards: parseCards(text), combo, left,
});
const names = (events: TableEvent[], yourSeat = 0) => cuesFor(events, yourSeat).cues.map((plan) => plan.cue);
const calls = (events: TableEvent[], yourSeat = 0) => cuesFor(events, yourSeat).callouts.map((call) => call.key);

test('dealing sounds like dealing', () => {
  assert.deepEqual(names([{ type: 'deal' }]), ['deal']);
});

test('a play is a throw followed by one landing per card', () => {
  const { cues } = cuesFor([play('5d 5s', 'pair', 7)], 0);
  assert.deepEqual(cues.map((plan) => plan.cue), ['throw', 'snap']);
  assert.equal(cues[1]!.count, 2);
  assert.equal(cues[1]!.atMs - cues[0]!.atMs, LANDING_MS, 'heard when the first card is seen to touch down');
});

test('a 2, four of a kind or a straight flush lands with a slam', () => {
  assert.deepEqual(names([play('2s', 'single', 7)]), ['throw', 'slam']);
  assert.deepEqual(names([play('5d 5c 5h 5s 3d', 'fourOfAKind', 7)]), ['throw', 'slam']);
  assert.deepEqual(names([play('3d 4d 5d 6d 7d', 'straightFlush', 7)]), ['throw', 'slam']);
  assert.deepEqual(names([play('Ad', 'single', 7)]), ['throw', 'snap']);
});

test('hand names are called for pairs and bigger, not for singles', () => {
  assert.deepEqual(calls([play('9d', 'single', 7)]), []);
  assert.deepEqual(calls([play('9d 9c', 'pair', 7)]), ['combo.pair']);
  assert.deepEqual(calls([play('3d 3c 3h 4d 4c', 'fullHouse', 7)]), ['combo.fullHouse']);
});

test('a callout carries the seat that played, so each seat can have its own voice', () => {
  assert.equal(cuesFor([play('9d 9c', 'pair', 7, 3)], 0).callouts[0]!.seat, 3);
});

test('going down to one card is announced after the hand name', () => {
  const { callouts } = cuesFor([play('9d 9c', 'pair', 1)], 0);
  assert.deepEqual(callouts.map((call) => call.key), ['combo.pair', 'voice.lastCard']);
  assert.ok(callouts[1]!.atMs > callouts[0]!.atMs);
});

test('the last card of a hand ends with a win for the player or a loss for everyone else', () => {
  assert.deepEqual(names([play('Ks', 'single', 0, 0), { type: 'out', seat: 0 }], 0), ['throw', 'snap', 'win']);
  assert.deepEqual(names([play('Ks', 'single', 0, 2), { type: 'out', seat: 2 }], 0), ['throw', 'snap', 'lose']);
});

test('a play the server has not confirmed yet is not celebrated', () => {
  assert.deepEqual(names([play('Ks', 'single', 0, 0)], 0), ['throw', 'snap']);
});

test('a pass is a knock on the table, and the end of a trick is the cards being swept away', () => {
  const { cues } = cuesFor([{ type: 'pass', seat: 1 }, { type: 'trickEnd', leader: 2 }], 0);
  assert.deepEqual(cues.map((plan) => plan.cue), ['knock', 'sweep']);
  assert.ok(cues[1]!.atMs > cues[0]!.atMs);
});

test('the turn chime comes after everything else that just happened', () => {
  const { cues } = cuesFor([{ type: 'pass', seat: 3 }, { type: 'trickEnd', leader: 0 }, { type: 'yourTurn' }], 0);
  assert.equal(cues.at(-1)!.cue, 'turn');
  assert.ok(cues.at(-1)!.atMs > cues.at(-2)!.atMs);
});

test('a plain redraw makes no sound', () => {
  assert.deepEqual(cuesFor([{ type: 'resync' }], 0), { cues: [], callouts: [] });
});
