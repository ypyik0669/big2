import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GameResult, ServerMsg } from '../shared/protocol.ts';
import { createInbox } from './inbox.ts';

const result = { winnerSeat: 0 } as GameResult;
const gameOver: ServerMsg = { t: 'gameOver', result };
const room: ServerMsg = { t: 'room', room: null };
const error: ServerMsg = { t: 'error', code: 'room_full' };
const lastPlay = { t: 'game', game: { seq: 40 } } as ServerMsg;

function setup() {
  const delivered: ServerMsg[] = [];
  const timers: Array<{ run: () => void; ms: number }> = [];
  const receive = createInbox((msg) => delivered.push(msg), 1500, (run, ms) => timers.push({ run, ms }));
  return { delivered, timers, receive };
}

test('ordinary messages are delivered at once', () => {
  const { delivered, timers, receive } = setup();
  receive(room);
  receive(error);
  assert.deepEqual(delivered, [room, error]);
  assert.equal(timers.length, 0);
});

test('the end of a game is held back so the last play can be seen and heard first', () => {
  const { delivered, timers, receive } = setup();
  receive(lastPlay);
  receive(gameOver);
  assert.deepEqual(delivered, [lastPlay]);
  assert.equal(timers.length, 1);
  assert.equal(timers[0]!.ms, 1500);
  timers[0]!.run();
  assert.deepEqual(delivered, [lastPlay, gameOver]);
});

test('a result that was missed is shown at once: there is no last play to wait for', () => {
  const { delivered, timers, receive } = setup();
  receive({ t: 'welcome', player: null });
  receive(gameOver);
  receive(room);
  assert.deepEqual(delivered.slice(1), [gameOver, room]);
  assert.equal(timers.length, 0);
});

test('everything that arrives during the hold waits its turn, in order', () => {
  const { delivered, timers, receive } = setup();
  receive(lastPlay);
  receive(gameOver);
  receive(room);
  receive(error);
  assert.deepEqual(delivered, [lastPlay]);
  timers[0]!.run();
  assert.deepEqual(delivered, [lastPlay, gameOver, room, error]);
  // After the hold, delivery is immediate again.
  receive(room);
  assert.equal(delivered.length, 5);
});
