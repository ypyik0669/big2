/** For tests: lets bots play a game out, and checks after every step what has to be true of any game. */
import assert from 'node:assert/strict';
import type { Game } from './game.ts';

/** Repeatable bytes. */
export const bytesFrom = (seed: number) => (): number => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 16) & 255;
};

const GARBAGE: unknown[] = [null, undefined, 0, 'pass', [], {}, { t: 'nonsense' }, { t: 'pass', extra: {} }, { t: null }, { t: '__proto__' }, { t: 'constructor' }];

export interface PlayOut<S, O> {
  seats: number;
  sessions: number;
  seed?: number;
  options?: Partial<O>;
  /** More to check, after every deal and move. */
  after?(state: S): void;
}

/** Returns every session's last state. */
export function playOut<S extends { happened: readonly E[] }, M, O, V, E>(game: Game<S, M, O, V, E>, { seats, sessions, seed = 1, options = {}, after }: PlayOut<S, O>): S[] {
  const bytes = bytesFrom(seed);
  const random = () => bytes() / 256;
  const ends: S[] = [];
  for (let n = 0; n < sessions; n++) {
    let state = game.create({ ...game.readOptions(undefined), ...options }, seats);
    assert.ok(game.needsDeal(state), 'a session begins with a deal');
    for (let step = 0; !game.result(state); step++) {
      assert.ok(step < 5000, 'a session ends');
      const waiting = game.waitingFor(state);
      const before = step % 7 === 0 ? JSON.stringify(state) : '';
      let next: S;
      if (game.needsDeal(state)) {
        assert.deepEqual(waiting, [], 'nobody is asked before the deal');
        next = game.deal(state, bytes);
      } else {
        assert.ok(waiting.length > 0, 'somebody is asked');
        assert.equal(new Set(waiting).size, waiting.length);
        assert.ok(waiting.every((seat) => Number.isInteger(seat) && seat >= 0 && seat < seats));
        const on = game.turnOf(state);
        assert.ok(on === null || waiting.includes(on), 'whoever is on is asked');
        // They may answer in any order, and now and then somebody's time runs out.
        const seat = waiting[bytes() % waiting.length]!;
        assert.ok(game.seconds(state, seat) > 0);
        const move = bytes() < 26 ? game.auto(state, seat) : game.bot(state, seat, random);
        assert.deepEqual(game.readMove(JSON.parse(JSON.stringify(move))), move, 'a move survives the way to the server');
        for (let other = 0; other < seats; other++) if (!waiting.includes(other)) assert.equal(game.apply(state, other, move).ok, false, 'only those who are asked may move');
        if (step % 11 === 0)
          for (const raw of GARBAGE) {
            const read = game.readMove(raw);
            if (read) game.apply(state, seat, read);
          }
        const done = game.apply(state, seat, move);
        assert.ok(done.ok, `${done.ok ? '' : done.error}: ${JSON.stringify(move)}`);
        next = done.state;
      }
      if (before) assert.equal(JSON.stringify(state), before, 'the state that was given stays as it was');
      state = next;
      for (let seat = 0; seat < seats; seat++) {
        const seen = game.view(state, seat);
        if (step % 5 === 0) assert.deepEqual(JSON.parse(JSON.stringify(seen)), seen, 'a view survives the way to the page');
      }
      if (step % 5 === 0) assert.deepEqual(JSON.parse(JSON.stringify(state)), state, 'and so does the state');
      after?.(state);
    }
    const { places, points } = game.result(state)!;
    assert.equal(places.length, seats);
    assert.equal(points.length, seats);
    assert.ok(places.includes(0));
    assert.deepEqual([game.waitingFor(state), game.turnOf(state)], [[], null], 'it is over for everyone');
    ends.push(state);
  }
  return ends;
}
