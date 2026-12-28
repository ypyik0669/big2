import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../engine/index.ts';
import type { GameView } from '../shared/protocol.ts';
import { diffGame } from './events.ts';

function view(overrides: Partial<GameView>): GameView {
  return {
    seq: 10, yourSeat: 0, hand: parseCards('4d 9d Ks'), counts: [3, 5, 5, 5], turn: 1, lastPlay: null,
    passed: [false, false, false, false], isOpening: false, deadline: 0, serverNow: 0, deckCommit: 'game-1',
    ...overrides,
  };
}
const pair = { seat: 1, cards: parseCards('5d 5s'), type: 'pair' as const };

test('the first view of a game that has not started is a deal', () => {
  assert.deepEqual(diffGame(null, view({ seq: 0 })), [{ type: 'deal' }]);
});

test('a deal to the player who opens also tells them it is their turn', () => {
  assert.deepEqual(diffGame(null, view({ seq: 0, turn: 0 })), [{ type: 'deal' }, { type: 'yourTurn' }]);
});

test('arriving at a game already under way, as after a reload, is a plain redraw and not a deal', () => {
  assert.deepEqual(diffGame(null, view({ seq: 10 })), [{ type: 'resync' }]);
  assert.deepEqual(diffGame(null, view({ seq: 10, turn: 0 })), [{ type: 'resync' }, { type: 'yourTurn' }]);
});

test('a different deck commitment means a new game was dealt', () => {
  assert.deepEqual(diffGame(view({ seq: 40 }), view({ seq: 0, deckCommit: 'game-2' })), [{ type: 'deal' }]);
});

test('the same view again changes nothing', () => {
  assert.deepEqual(diffGame(view({}), view({})), []);
});

test('a play is credited to the seat that was to act, with what they played and how many cards they have left', () => {
  const next = view({ seq: 11, counts: [3, 3, 5, 5], lastPlay: pair, turn: 2 });
  assert.deepEqual(diffGame(view({}), next), [{ type: 'play', seat: 1, cards: pair.cards, combo: 'pair', left: 3 }]);
});

test('a pass in the middle of a trick is just a pass', () => {
  const prev = view({ lastPlay: { ...pair, seat: 3 }, turn: 1 });
  const next = view({ seq: 11, lastPlay: { ...pair, seat: 3 }, turn: 2, passed: [false, true, false, false] });
  assert.deepEqual(diffGame(prev, next), [{ type: 'pass', seat: 1 }]);
});

test('the pass that ends a trick is followed by the trick ending, naming who leads next', () => {
  const prev = view({ lastPlay: { ...pair, seat: 3 }, turn: 2, passed: [true, true, false, false] });
  const next = view({ seq: 11, lastPlay: null, turn: 3 });
  assert.deepEqual(diffGame(prev, next), [{ type: 'pass', seat: 2 }, { type: 'trickEnd', leader: 3 }]);
});

test('when the turn comes round to the player they are told', () => {
  const prev = view({ turn: 3, counts: [3, 5, 5, 5] });
  const next = view({ seq: 11, turn: 0, counts: [3, 5, 5, 4], lastPlay: { ...pair, seat: 3 } });
  assert.deepEqual(diffGame(prev, next).at(-1), { type: 'yourTurn' });
});

test('winning a trick by everyone passing hands the player the lead and their turn', () => {
  const prev = view({ lastPlay: { ...pair, seat: 0 }, turn: 3, passed: [false, true, true, false] });
  const next = view({ seq: 11, lastPlay: null, turn: 0 });
  assert.deepEqual(diffGame(prev, next), [{ type: 'pass', seat: 3 }, { type: 'trickEnd', leader: 0 }, { type: 'yourTurn' }]);
});

test('the play that empties a hand is not followed by a turn prompt', () => {
  const prev = view({ turn: 0, counts: [1, 5, 5, 5], hand: parseCards('Ks') });
  const next = view({ seq: 11, turn: 0, counts: [0, 5, 5, 5], hand: [], lastPlay: { seat: 0, cards: parseCards('Ks'), type: 'single' } });
  assert.deepEqual(diffGame(prev, next), [
    { type: 'play', seat: 0, cards: parseCards('Ks'), combo: 'single', left: 0 },
    { type: 'out', seat: 0 },
  ]);
});

test('a jump of more than one move, as after a reconnect, asks for a plain redraw', () => {
  assert.deepEqual(diffGame(view({}), view({ seq: 14, turn: 2 })), [{ type: 'resync' }]);
  assert.deepEqual(diffGame(view({}), view({ seq: 14, turn: 0 })), [{ type: 'resync' }, { type: 'yourTurn' }]);
});
