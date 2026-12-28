import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesFrom, playOut } from '../check.ts';
import { big2, type Big2State } from './index.ts';

const OPTIONS = { timerSec: 20, rules: { flushCompare: 'suit', passRule: 'reenter' } } as const;
const dealt = (): Big2State => big2.deal(big2.create(OPTIONS, 4), bytesFrom(3));
/** Nothing of this is a pass or a play of one to five cards. */
const NOT_MOVES: unknown[] = [
  null,
  undefined,
  0,
  'pass',
  [],
  {},
  { t: 'pass' },
  { type: 'fold' },
  { type: '__proto__' },
  { type: 'play' },
  { type: 'play', cards: 'x' },
  { type: 'play', cards: [] },
  { type: 'play', cards: [99] },
  { type: 'play', cards: [1.5] },
  { type: 'play', cards: [1, 2, 3, 4, 5, 6] },
];

test('what a player sends is a move only if it can be read as one: a pass, or one to five cards', () => {
  for (const raw of NOT_MOVES) assert.equal(big2.readMove(raw), null, String(JSON.stringify(raw)));
  assert.deepEqual(big2.readMove({ type: 'pass', more: 1 }), { type: 'pass' });
  assert.deepEqual(big2.readMove({ type: 'play', cards: [0, 51], more: 1 }), { type: 'play', cards: [0, 51] });
});

test('whatever is not a move is refused: it is not taken as a pass, and nothing is thrown', () => {
  let state = dealt();
  const first = state.table!.turn;
  const opened = big2.apply(state, first, big2.bot(state, first, Math.random));
  assert.ok(opened.ok);
  state = opened.state;
  // Somebody has played, so whoever is on now may pass.
  const next = state.table!.turn;
  for (const raw of NOT_MOVES) assert.deepEqual(big2.apply(state, next, raw as never), { ok: false, error: 'bad_message' }, String(JSON.stringify(raw)));
  assert.equal(state.table!.turn, next);
  const passed = big2.apply(state, next, { type: 'pass' });
  assert.ok(passed.ok && passed.state.table!.turn !== next);
});

test('cards that are not in the hand, or twice the same, are refused as the rules say', () => {
  const state = dealt();
  const { turn, hands } = state.table!;
  const missing = Array.from({ length: 52 }, (_, card) => card).find((card) => !hands[turn]!.includes(card))!;
  assert.deepEqual(big2.apply(state, turn, { type: 'play', cards: [missing] }), { ok: false, error: 'cards_not_in_hand' });
  assert.deepEqual(big2.apply(state, turn, { type: 'play', cards: [hands[turn]![0]!, hands[turn]![0]!] }), { ok: false, error: 'cards_not_in_hand' });
  assert.deepEqual(big2.apply(state, (turn + 1) % 4, { type: 'pass' }), { ok: false, error: 'not_your_turn' });
});

test('nothing can be played before the cards are dealt', () => {
  const start = big2.create(OPTIONS, 4);
  assert.deepEqual(big2.apply(start, 0, { type: 'pass' }), { ok: false, error: 'no_game' });
  assert.deepEqual(big2.apply(start, 0, { type: 'play', cards: [0] }), { ok: false, error: 'no_game' });
});

test('it plays out like any other game, whatever is sent in between', () => {
  const ends = playOut(big2, { seats: 4, sessions: 3, options: OPTIONS });
  for (const { table } of ends) assert.ok(table!.hands[table!.winner!]!.length === 0);
});
