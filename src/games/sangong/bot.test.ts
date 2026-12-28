import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards } from '../../engine/cards.ts';
import { bytesFrom } from '../check.ts';
import { chooseSangongMove, outlookOf } from './bot.ts';
import { sangong } from './index.ts';
import { apply, auto, create, deal, needsDeal, result, view, waitingFor, type Choice, type SangongState } from './sangong.ts';

/** A table where these cards lie open. If it does not matter which the third ones are, they are the first that are left. */
function table(open: string[], change: Partial<SangongState> = {}, thirds = unseenAt(open)): SangongState {
  const pack = open.flatMap((two, seat) => [...parseCards(two), thirds[seat]!]);
  return { ...deal(create({}, open.length), () => 0, pack), ...change };
}
function unseenAt(open: string[]) {
  const lying = open.flatMap((two) => parseCards(two));
  return fullDeck().filter((card) => !lying.includes(card));
}
const choiceOf = (state: SangongState, seat = 0) => chooseSangongMove(view(state, seat)).times;

/** Seat 0 has two pictures, two cards that make 7, or next to nothing. */
const STRONG = ['Kd Qc', '2d 3c', '4h 6s', 'Ac Ad'];
const FAIR = ['3d 4c', '2d 3c', '4h 6s', 'Ac Ad'];
const WEAK = ['2d Ac', 'Kd Qc', '4h 5s', 'Jh Js'];

test('what a bot expects of a round is what it brings on average over all third cards', () => {
  const open = ['3d 4c', 'Kh 2s'];
  const unseen = unseenAt(open);
  let sum = 0;
  let deals = 0;
  for (const mine of unseen)
    for (const other of unseen) {
      if (mine === other) continue;
      let state = table(open, {}, [mine, other]);
      for (const seat of [0, 1]) {
        const done = apply(state, seat, auto(state, seat));
        assert.ok(done.ok);
        state = done.state;
      }
      sum += state.points[0]!;
      deals++;
    }
  assert.equal(deals, 48 * 47);
  assert.ok(Math.abs(outlookOf(view(table(open), 0)) - sum / deals) < 1e-9);
});

test('what it expects is by the head, so that a full table is no reason to choose ×2, and what one gets the others give', () => {
  const state = table(STRONG);
  const outlooks = STRONG.map((_, seat) => outlookOf(view(state, seat)));
  assert.ok(outlooks[0]! > 0.9 && outlooks[0]! < 0.95, `${outlooks}`);
  assert.ok(Math.abs(outlooks.reduce((a, b) => a + b, 0)) < 1e-9, `${outlooks}`);
});

test('a bot chooses ×2 with good cards on the table and ×1 with bad ones', () => {
  assert.equal(choiceOf(table(STRONG)), 2);
  assert.equal(choiceOf(table(WEAK)), 1);
});

test('it keeps its last ×2 for something better while there are rounds to come, and uses it when few are left', () => {
  const last = { doubles: [1, 3, 3, 3] };
  assert.equal(choiceOf(table(FAIR, last)), 1);
  assert.equal(choiceOf(table(FAIR, { ...last, round: 6 })), 2);
  assert.equal(choiceOf(table(STRONG, last)), 2);
});

test('in the last round it has nothing to lose when it is behind, and goes by its cards when it is not', () => {
  const behind = { round: 8, points: [2, 5, -4, -3] };
  const ahead = { round: 8, points: [5, 2, -4, -3] };
  assert.equal(choiceOf(table(WEAK, behind)), 2);
  assert.equal(choiceOf(table(WEAK, ahead)), 1);
  assert.equal(choiceOf(table(STRONG, ahead)), 2);
});

test('without a ×2 left it chooses ×1, whatever it has', () => {
  assert.equal(choiceOf(table(STRONG, { doubles: [0, 3, 3, 3] })), 1);
  assert.equal(choiceOf(table(WEAK, { doubles: [0, 3, 3, 3], round: 8, points: [2, 5, -4, -3] })), 1);
});

test('what lies face down, and what others have chosen, makes no difference to it', () => {
  const unseen = unseenAt(FAIR);
  const others = (choice: Choice, seat: number) => FAIR.map((_, i) => (i === seat ? null : choice));
  for (const round of [1, 3, 5, 8])
    for (const seat of [0, 1, 2, 3]) {
      const one = table(FAIR, { round, choices: others(1, seat) }, unseen);
      const other = table(FAIR, { round, choices: others(2, seat) }, unseen.toReversed());
      assert.deepEqual(sangong.bot(one, seat, Math.random), sangong.bot(other, seat, Math.random));
    }
});

test('choosing pays: against three bots somebody who never does falls behind', () => {
  const bytes = bytesFrom(12);
  let points = 0;
  for (let session = 0; session < 300; session++) {
    let state = create({}, 4);
    while (!result(state)) {
      if (needsDeal(state)) state = deal(state, bytes);
      for (const seat of waitingFor(state)) {
        const done = apply(state, seat, seat === 0 ? auto(state, seat) : sangong.bot(state, seat, Math.random));
        assert.ok(done.ok, done.ok ? '' : done.error);
        state = done.state;
      }
    }
    points += state.points[0]!;
  }
  assert.ok(points / 300 < -1, `${points / 300} a session`);
});
