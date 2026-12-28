import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, type Card } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { chooseTurtleMove } from './bot.ts';
import { turtle } from './index.ts';
import { create, TURTLE, waitingFor, type TurtleState } from './turtle.ts';

const cards = (text: string): Card[] => text.split(' ').flatMap((name) => (name === 'T' ? TURTLE : parseCards(name)));
/** Seat 1 is asked to hold its cards out, and seat 0 will draw. */
const holding = (hand: string): TurtleState => ({ ...create(3), phase: 'hold', hands: ['5d 7c 9h', hand, '5h 7d 9s'].map(cards), turn: 0, from: 1, luck: new Array<number>(64).fill(0) });
/** Seat 0 draws from this hand, in which the card at `up` is pushed up. */
const drawing = (hand: string, up: number | null): TurtleState => ({ ...holding(hand), phase: 'draw', up });
/** The same decision many times over, each time with other luck. The n-th time has the same luck for every table. */
const often = (state: TurtleState) =>
  Array.from({ length: 3000 }, (_, n) => {
    const bytes = bytesFrom(Math.imul(n + 1, 2654435761));
    return chooseTurtleMove(state, waitingFor(state)[0]!, () => bytes() / 256);
  });
const share = <T>(list: readonly T[], which: (one: T) => boolean): number => list.filter(which).length / list.length;
const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) < 0.04, `${what}: ${actual}, not ${expected}`);

/** How it holds out this hand every time: in a new order or not, and which card it pushes up, if any. */
const held = (hand: string): { mixed: boolean; up: Card | null }[] =>
  often(holding(hand)).map((move) => {
    assert.ok(move.t === 'hold', 'a bot never minds being asked');
    return { mixed: move.order !== null, up: move.up === null ? null : (move.order ?? cards(hand))[move.up]! };
  });

test('with the turtle in its hand a bot pushes it up no more often than any other card, whether it changes the order or not', () => {
  for (const mixed of [false, true]) {
    const pushed = held('Jd Qd Kd T Ad').filter((how) => how.mixed === mixed && how.up !== null);
    for (const card of cards('Jd Qd Kd T Ad')) {
      const part = share(pushed, ({ up }) => up === card);
      assert.ok(Math.abs(part - 1 / 5) < 0.07, `${card === TURTLE ? 'the turtle' : card}: ${part} of ${pushed.length}`);
    }
  }
});

test('it pushes cards up and changes their order just as often without the turtle, so that nobody can tell from it who has got it', () => {
  const pushed = (hand: string) => held(hand).map(({ up }) => up !== null);
  const mixed = (hand: string) => held(hand).map((how) => how.mixed);
  for (const does of [pushed, mixed]) {
    const turtled = does('Jd Qd Kd T Ad');
    assert.ok(share(turtled, Boolean) > 0.1 && share(turtled, Boolean) < 0.5, 'now and then');
    assert.deepEqual(does('Jd Qd Kd 10d Ad'), turtled);
  }
});

test('a card that is pushed up tempts it only a little: it is taken five times in a hundred more often than any other, and never more than every other time', () => {
  const taken = (hand: string, up: number | null) => {
    const moves = often(drawing(hand, up));
    return cards(hand).map((_, place) => share(moves, (move) => move.t === 'draw' && move.at === place));
  };
  for (const [at, part] of taken('Jd Qd Kd T Ad', null).entries()) near(part, 1 / 5, `place ${at}, nothing pushed up`);
  for (const [at, part] of taken('Jd Qd Kd T Ad', 3).entries()) near(part, at === 3 ? 0.25 : 0.75 / 4, `place ${at}, the fourth of five pushed up`);
  for (const [at, part] of taken('2d 3c 4h 5s 6d 7c 8h T', 7).entries()) near(part, at === 7 ? 0.175 : 0.825 / 7, `place ${at}, the last of eight pushed up`);
  for (const [at, part] of taken('Jd Qd T', 2).entries()) near(part, at === 2 ? 1 / 3 + 0.05 : (2 / 3 - 0.05) / 2, `place ${at}, the last of three pushed up`);
  for (const part of taken('Jd T', 1)) near(part, 1 / 2, 'one of two');
  assert.deepEqual(taken('T', null), [1]);
});

test('it decides by what somebody in its seat would know, and by nothing else', () => {
  let decisions = 0;
  for (let seats = 3; seats <= 8; seats++) {
    const bytes = bytesFrom(seats);
    playOut(turtle, {
      seats,
      sessions: 2,
      seed: seats + 10,
      after(state) {
        const [seat] = waitingFor(state);
        if (seat === undefined) return;
        const others = shuffled(state.hands.filter((_, other) => other !== seat).flat(), bytes);
        const hands = state.hands.map((hand, other) => (other === seat ? hand : others.splice(0, hand.length)));
        const seed = bytes();
        const decide = (at: TurtleState) => {
          const same = bytesFrom(seed);
          return chooseTurtleMove(at, seat, () => same() / 256);
        };
        assert.deepEqual(decide({ ...state, hands, luck: [bytes()] }), decide(state));
        decisions++;
      },
    });
  }
  assert.ok(decisions > 1000, `${decisions}`);
});
