import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnyGame } from '../../games/game.ts';
import { GAMES } from '../../games/index.ts';
import { pointsBefore, tinBefore } from './earlier.ts';

/** The same games every time. */
function dice(seed: number): () => number {
  let at = seed;
  return () => (at = (at * 48271) % 2147483647) / 2147483647;
}
interface Seen {
  points: number[];
  pot?: number;
}
/** Bots play whole sessions, and `check` sees every step: what everybody had before, what happened, and what they have now. */
function through(game: AnyGame, seats: number, seed: number, check: (before: Seen, events: never[], after: Seen) => void) {
  const random = dice(seed);
  let state = game.create(game.readOptions({}), seats);
  const seen = (): Seen => game.view(state, 0) as Seen;
  while (!game.result(state)) {
    const before = seen();
    if (game.needsDeal(state)) state = game.deal(state, () => Math.floor(random() * 256));
    else {
      const seat = game.waitingFor(state)[0]!;
      const done = game.apply(state, seat, game.bot(state, seat, random));
      assert.ok(done.ok);
      state = done.state;
    }
    check(before, state.happened as never[], seen());
  }
}

for (const [id, game] of Object.entries(GAMES))
  test(`${id}: from what happened and what everybody has now, one can tell what they had before`, () => {
    for (const seats of new Set([game.seats.min, game.seats.max]))
      for (let seed = 1; seed <= 6; seed++)
        through(game, seats, seed * 7919, (before, events, after) => assert.deepEqual(pointsBefore(events, after.points), before.points, JSON.stringify(events)));
  });

test('gate: and what lay in the tin', () => {
  for (let seed = 1; seed <= 20; seed++) through(GAMES.gate!, 5, seed * 104729, (before, events, after) => assert.equal(tinBefore(events, after.pot!, 5), before.pot, JSON.stringify(events)));
});
