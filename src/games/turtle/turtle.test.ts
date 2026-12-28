import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { pips } from '../cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { turtle } from './index.ts';
import { apply, auto, create, deal, needsDeal, result, turnOf, TURTLE, view, waitingFor, type TurtleMove, type TurtleState } from './turtle.ts';

/** Cards as in all tests, '5d 10s Ah', and T for the turtle. */
const cards = (text: string): Card[] => text.split(' ').flatMap((name) => (name === 'T' ? TURTLE : parseCards(name)));
const zero = () => 0;

/** The middle of a round: seat 0 is about to draw from seat 1. A drawn card that stays goes to the front of the hand. */
function table(...hands: string[]): TurtleState {
  const held = hands.map(cards);
  return { ...create(hands.length), phase: held[1]!.length > 1 ? 'hold' : 'draw', hands: held, turn: 0, from: 1, luck: new Array<number>(64).fill(0) };
}
/** A round that has just been dealt, with these hands before anybody lays down a pair. Seat 0 draws first. */
function dealt(...hands: string[]): TurtleState {
  const held = hands.map(cards);
  const seats = held.length;
  const start = held[0]!.length < held[1]!.length ? 1 : 0;
  const pack: Card[] = [];
  for (let row = 0; row < 10; row++)
    for (let i = 0; i < seats; i++) {
      const card = held[(start + i) % seats]![row];
      if (card !== undefined) pack.push(card);
    }
  return deal(create(seats), zero, pack, 0);
}

const hold: TurtleMove = { t: 'hold', order: null, up: null };
const ready: TurtleMove = { t: 'ready' };
const draw = (at: number): TurtleMove => ({ t: 'draw', at });
const ok = (state: TurtleState, seat: number, move: TurtleMove): TurtleState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
const refused = (state: TurtleState, seat: number, move: TurtleMove): string => {
  const done = apply(state, seat, move);
  return done.ok ? 'accepted' : done.error;
};
/** Every card of this round, wherever it is. */
const census = ({ hands, pairs }: TurtleState): Card[] => [...hands.flat(), ...pairs.flat(2)].sort((a, b) => a - b);
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

// --- Dealing ---

test('three or four share the whole pack and the turtle, five to seven ace to seven, and eight ace to eight', () => {
  for (const [seats, size, top] of [[3, 53, 13], [4, 53, 13], [5, 29, 7], [6, 29, 7], [7, 29, 7], [8, 33, 8]] as const) {
    const start = create(seats);
    assert.ok(needsDeal(start));
    const all = census(deal(start, bytesFrom(seats)));
    assert.deepEqual([all.length, new Set(all).size, all.at(-1)], [size, size, TURTLE], `${seats} players`);
    assert.equal(Math.max(...all.slice(0, -1).map(pips)), top);
  }
  for (const seats of [2, 9]) assert.throws(() => create(seats));
});

test('whoever has a card more or a card fewer than everybody else draws first', () => {
  // With ace to seven, eight would get five hands of four and three of three, and the short ones would hardly ever keep the turtle.
  for (const [seats, first, others] of [[3, 17, 18], [4, 14, 13], [5, 5, 6], [6, 4, 5], [7, 5, 4], [8, 5, 4]] as const) {
    const event = deal(create(seats), bytesFrom(seats)).happened.find(({ type }) => type === 'deal')!;
    assert.ok(event.type === 'deal');
    assert.deepEqual(event.counts, event.counts.map((_, seat) => (seat === event.first ? first : others)), `${seats} players`);
  }
});

test('pairs are laid down before the first draw: two of three alike, and all of four', () => {
  const state = dealt('5d 7c 5h 9s 5s 3d 3c', '5c T 6d 6c 6h 6s', '7d Kd Kc 9h 10d 10h');
  const pairs = [[cards('5d 5h'), cards('3d 3c')], [cards('6d 6c'), cards('6h 6s')], [cards('Kd Kc'), cards('10d 10h')]];
  assert.deepEqual(state.hands, ['7c 9s 5s', '5c T', '7d 9h'].map(cards), 'what is left stays in the order in which it came');
  assert.deepEqual(state.pairs, pairs);
  assert.deepEqual(state.happened, [{ type: 'deal', round: 1, first: 0, counts: [7, 6, 6], pairs }]);
  assert.deepEqual([state.turn, state.from], [0, 1]);
});

test('the turtle has no partner, not even a three', () => {
  assert.deepEqual(dealt('3d T 4d', '3c 8d', '4c 8c').hands, ['3d T 4d', '3c 8d', '4c 8c'].map(cards));
  const drew = ok(ok(table('3d 4d', 'T 3c', '4c'), 1, hold), 0, draw(0));
  assert.deepEqual(drew.hands[0], cards('T 3d 4d'));
});

test('somebody who can lay everything down is out before the first draw, and the next one begins if it was their turn', () => {
  const second = dealt('7d 9c T', '5d 5c', '7h 9s');
  assert.deepEqual([second.out, second.points, second.turn, second.from], [[1], [0, 2, 0], 0, 2]);
  assert.deepEqual(second.happened.slice(1), [{ type: 'out', seat: 1, place: 0, change: 2 }]);
  const first = dealt('5d 5c', '7d', '7h', 'T');
  assert.deepEqual([first.out, first.points, first.turn, first.from], [[0], [3, 0, 0, 0], 1, 2]);
});

test('if nobody but the one with the turtle has a card left after the deal, the round is over', () => {
  const state = dealt('5d 5c T', '7d 7c', '9d 9c');
  assert.deepEqual(state.happened.slice(1), [
    { type: 'out', seat: 1, place: 0, change: 2 },
    { type: 'out', seat: 2, place: 1, change: 1 },
    { type: 'turtle', seat: 0, change: -1 },
  ]);
  assert.ok(needsDeal(state));
  assert.deepEqual(waitingFor(state), []);
});

// --- Drawing ---

const FOUR = ['5d 7c', '9h Kd T', '5h 9s', '7d Kc'];

test('whoever is drawn from is asked first, and then a card is taken by its place', () => {
  const start = table(...FOUR);
  assert.deepEqual([waitingFor(start), turnOf(start)], [[1], 1]);
  assert.deepEqual([view(start, 0).can, view(start, 1).can], [null, { hold: true, draw: 0 }]);
  assert.equal(refused(start, 0, draw(1)), 'not_your_turn');
  const held = ok(start, 1, hold);
  assert.deepEqual([waitingFor(held), turnOf(held)], [[0], 0]);
  assert.deepEqual([view(held, 0).can, view(held, 1).can], [{ hold: false, draw: 3 }, null]);
  assert.equal(refused(held, 1, hold), 'not_your_turn', 'nothing is moved under the finger of whoever draws');
  const drew = ok(held, 0, draw(1));
  assert.deepEqual(drew.hands, ['Kd 5d 7c', '9h T', '5h 9s', '7d Kc'].map(cards));
  assert.deepEqual(drew.happened, [{ type: 'draw', seat: 0, from: 1, at: 1 }]);
  assert.deepEqual([drew.turn, drew.from, waitingFor(drew)], [1, 2, [2]], 'and the next one draws from the one after');
});

test('a card that makes a pair is laid down with its partner at once', () => {
  const drew = ok(ok(table('5d 7c', '9h 5h T', '9s 7d'), 1, hold), 0, draw(1));
  assert.deepEqual(drew.hands, ['7c', '9h T', '9s 7d'].map(cards));
  assert.deepEqual(drew.pairs, [[cards('5d 5h')], [], []]);
  assert.deepEqual(drew.happened, [{ type: 'draw', seat: 0, from: 1, at: 1 }, { type: 'pair', seat: 0, cards: cards('5d 5h') }]);
});

test('the first one out gets a point for everybody who is still in, the next one a point less, and the turtle costs one', () => {
  let state = table('5d 7c 9h', '5h', '7d T', '9s');
  state = ok(state, 0, draw(0));
  assert.deepEqual(state.happened, [
    { type: 'draw', seat: 0, from: 1, at: 0 },
    { type: 'out', seat: 1, place: 0, change: 3 },
    { type: 'pair', seat: 0, cards: cards('5d 5h') },
  ]);
  assert.deepEqual([state.points, state.turn, state.from], [[0, 3, 0, 0], 2, 3], 'whoever is out is passed over');
  state = ok(state, 2, draw(0));
  assert.deepEqual([state.points, state.out, state.hands[2]], [[0, 3, 0, 2], [1, 3], cards('9s 7d T')]);
  assert.deepEqual([state.turn, state.from], [0, 2]);
  state = ok(ok(state, 2, hold), 0, draw(1));
  assert.deepEqual(state.hands, ['9h', '', '9s T', ''].map(cards));
  state = ok(state, 2, draw(0));
  assert.deepEqual(state.happened, [
    { type: 'draw', seat: 2, from: 0, at: 0 },
    { type: 'out', seat: 0, place: 2, change: 1 },
    { type: 'pair', seat: 2, cards: cards('9h 9s') },
    { type: 'turtle', seat: 2, change: -1 },
  ]);
  assert.deepEqual([state.points, state.turtles], [[1, 3, -1, 2], [0, 0, 1, 0]]);
  assert.deepEqual(state.last, { round: 1, places: [2, 0, 3, 1], turtle: 2, changes: [1, 3, -1, 2] });
  assert.ok(needsDeal(state));
});

test('of two who lose their last cards in one draw, the one it was taken from is out first', () => {
  const state = ok(table('5d', '5h', 'T'), 0, draw(0));
  assert.deepEqual(state.happened.map((event) => [event.type, 'seat' in event ? event.seat : null]), [['draw', 0], ['out', 1], ['pair', 0], ['out', 0], ['turtle', 2]]);
  assert.deepEqual(state.points, [1, 2, -1]);
});

// --- Holding the cards out ---

test('whoever is drawn from may change the order of their cards and push one up; the others see that, and not which cards they are', () => {
  const held = ok(table(...FOUR), 1, { t: 'hold', order: cards('T 9h Kd'), up: 0 });
  assert.deepEqual(held.happened, [{ type: 'hold', seat: 1, mixed: true, up: 0 }]);
  assert.deepEqual([view(held, 0).up, view(held, 3).up], [0, 0]);
  const drew = ok(held, 0, draw(0));
  assert.deepEqual(drew.hands.slice(0, 2), ['T 5d 7c', '9h Kd'].map(cards));
  assert.equal(view(drew, 2).up, null, 'it was for this draw only');
});

test('a hand held out in the order it was in has not been mixed', () => {
  const held = ok(table(...FOUR), 1, { t: 'hold', order: cards('9h Kd T'), up: 2 });
  assert.deepEqual(held.happened, [{ type: 'hold', seat: 1, mixed: false, up: 2 }]);
});

test('an order holds exactly the cards of that hand, and only one of them can be pushed up or taken', () => {
  const start = table(...FOUR);
  const before = JSON.stringify(start);
  for (const order of ['', '9h Kd', '9h Kd Kd', '9h Kd 5h', '9h Kd T T']) assert.equal(refused(start, 1, { t: 'hold', order: cards(order), up: null }), 'not_allowed', order);
  for (const up of [-1, 3, 0.5, NaN]) assert.equal(refused(start, 1, { t: 'hold', order: null, up }), 'not_allowed', String(up));
  assert.equal(refused(start, 1, draw(0)), 'not_allowed');
  const held = ok(start, 1, hold);
  for (const at of [-1, 3, 0.5, NaN, Infinity]) assert.equal(refused(held, 0, draw(at)), 'not_allowed', String(at));
  for (const move of [hold, ready]) assert.equal(refused(held, 0, move), 'not_allowed');
  assert.equal(JSON.stringify(start), before);
});

test('nobody is asked to arrange a single card', () => {
  const state = table('5d 7c', '9h', '5h 9s', '7d T');
  assert.deepEqual([state.phase, waitingFor(state)], ['draw', [0]]);
  const drew = ok(ok(ok(table('5d 7c', '9h Kd', '5h', '9s T', '7d Kc'), 1, hold), 0, draw(0)), 1, draw(0));
  assert.deepEqual(drew.out, [2], 'seat 1 has drawn the only card of seat 2 without a question to it');
});

test('whoever has said "ready" is not asked again in this round, but is in the next one', () => {
  const bytes = bytesFrom(5);
  let state = create(4);
  const asked: number[][] = [[], [], []];
  while (!result(state)) {
    if (needsDeal(state)) state = deal(state, bytes);
    const seat = waitingFor(state)[0]!;
    if (state.phase === 'hold') asked[state.round - 1]!.push(seat);
    state = ok(state, seat, state.phase === 'hold' ? ready : auto(state, seat));
  }
  for (const seats of asked) assert.deepEqual(seats.toSorted(), [0, 1, 2, 3]);
});

test('for somebody whose time is up the hand stays as it is, and the table does not wait for them again in this round', () => {
  const start = table(...FOUR);
  const held = ok(start, 1, auto(start, 1));
  assert.deepEqual([held.hands, held.up, held.ready], [start.hands, null, [false, true, false, false]]);
  assert.deepEqual(held.happened, [{ type: 'hold', seat: 1, mixed: false, up: null }]);
});

// --- Chance, and what it must not give away ---

/** Rounds of people who draw whatever comes and never touch their own cards. */
function rounds(seats: number, count: number) {
  const bytes = bytesFrom(seats);
  let draws = 0;
  /** How often the turtle stayed with each seat, counted from the one who drew first. */
  const left = new Array<number>(seats).fill(0);
  /** How often a card came from, or went to, the end of a hand, and how often it would if all places were equal. */
  const ends = { from: 0, fromEven: 0, to: 0, toEven: 0 };
  for (let n = 0; n < count; n++) {
    let state = deal(create(seats), bytes);
    const { first } = state;
    while (!needsDeal(state)) {
      const seat = waitingFor(state)[0]!;
      const { phase, from } = state;
      const size = state.hands[from]!.length;
      const move = auto(state, seat);
      state = ok(state, seat, move);
      if (phase === 'hold' || move.t !== 'draw') continue;
      draws++;
      ends.from += Number(move.at === size - 1);
      ends.fromEven += 1 / size;
      const hand = state.hands[seat]!;
      if (!hand.includes(state.drawn!.card)) continue;
      ends.to += Number(hand.at(-1) === state.drawn!.card);
      ends.toEven += 1 / hand.length;
    }
    left[(state.last!.turtle - first + seats) % seats]!++;
  }
  return { draws: draws / count, left: left.map((times) => times / count), ends };
}

test('a round takes about as many draws as in the notes, and leaves the turtle with everybody equally often', () => {
  // The notes have 21 and 36 for 3 and 4 players. Three need two more here, because whoever has a card less begins.
  // For eight they have 50, with ace to seven. With the eights, which make their hands alike, it is 81.
  for (const [seats, expected] of [[3, 23], [4, 36], [5, 35], [6, 28], [7, 57], [8, 81]] as const) {
    const { draws, left } = rounds(seats, 500);
    assert.ok(Math.abs(draws / expected - 1) < 0.08, `${seats} players: ${draws} draws`);
    assert.ok(left.every((share) => Math.abs(share - 1 / seats) < 0.07), `${seats} players: ${left}`);
  }
});

test('nobody can tell which card is taken when time runs out, nor where a drawn card goes in the hand', () => {
  const { ends } = rounds(4, 200);
  assert.ok(Math.abs(ends.from / ends.fromEven - 1) < 0.15, JSON.stringify(ends));
  assert.ok(Math.abs(ends.to / ends.toEven - 1) < 0.15, JSON.stringify(ends));
});

test('a byte from the uneven end of the range is passed over, so that no place is likelier than another', () => {
  // Of three places a byte of 255 would favour the first, and of thirteen the bytes from 247 on the first nine.
  for (const [hand, uneven] of [['5d 7c T', [255]], ['2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks T', [247, 249, 251, 253, 255]]] as const) {
    const size = cards(hand).length;
    const taken = new Array<number>(size).fill(0);
    for (const byte of uneven)
      for (let n = 0; n < 60 * size; n++) {
        const state: TurtleState = { ...table('5h', hand, '9d'), phase: 'draw', luck: [byte, n & 255, n >> 8, 7] };
        const move = auto(state, 0);
        assert.ok(move.t === 'draw');
        taken[move.at]!++;
      }
    const even = (uneven.length * 60 * size) / size;
    assert.ok(taken.every((times) => times > even * 0.6 && times < even * 1.4), `${size} places: ${taken}`);
  }
});

test('should a round take longer than the bytes laid out for it, none of them is used a second time', () => {
  const state = deal(create(4), bytesFrom(4));
  const hand = cards('2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks');
  const pick = (draws: number) => auto({ ...state, phase: 'draw', turn: 0, from: 1, hands: state.hands.with(1, hand), draws }, 0);
  const later = state.luck.length / 2;
  const same = Array.from({ length: 64 }, (_, draws) => isDeepStrictEqual(pick(draws), pick(draws + later))).filter(Boolean).length;
  // One in twelve by chance.
  assert.ok(same < 20, `${same} of 64 draws go the way they went ${later} draws before`);
});

test('only the two who had it in their hands are told which card was drawn', () => {
  const drew = ok(ok(table(...FOUR), 1, hold), 0, draw(2));
  assert.deepEqual([0, 1, 2, 3].map((seat) => view(drew, seat).drawn), [TURTLE, TURTLE, null, null]);
});

/** All that reaches this seat: what it is shown, whom the table waits for, and the answers to moves it may not make. */
function reaching(state: TurtleState, seat: number) {
  const waiting = waitingFor(state);
  const tries: TurtleMove[] = [draw(-1), draw(99), { t: 'hold', order: [], up: null }, { t: 'hold', order: [TURTLE], up: null }, { t: 'hold', order: null, up: 99 }];
  if (!waiting.includes(seat)) tries.push(draw(0), hold, ready);
  return { view: view(state, seat), happened: state.happened, waiting, turn: turnOf(state), refused: tries.map((move) => refused(state, seat, move)) };
}

test('two deals that differ only in what two players hold look the same to everybody else, for as long as the cards stay down', () => {
  let compared = 0;
  let turtles = 0;
  for (let seats = 3; seats <= 8; seats++)
    for (let seed = 1; seed <= 6; seed++) {
      const pack = shuffled([...fullDeck().filter((card) => seats < 5 || pips(card) <= (seats < 8 ? 7 : 8)), TURTLE], bytesFrom(seed));
      const one = deal(create(seats), bytesFrom(seats), pack, 0);
      const holder = one.hands.findIndex((hand) => hand.includes(TURTLE));
      // The turtle, or whatever comes first in that hand, changes places with a card of somebody else.
      for (const mine of new Set([TURTLE, one.hands[holder]![0]!]))
        for (const [other, hand] of one.hands.entries()) {
          if (other === holder) continue;
          for (const theirs of hand) {
            const swapped = pack.map((card) => (card === mine ? theirs : card === theirs ? mine : card));
            const two = deal(create(seats), bytesFrom(seats), swapped, 0);
            if (!isDeepStrictEqual(two.pairs, one.pairs)) continue;
            const seen = follow(one, two, new Set([holder, other]), bytesFrom(seed));
            assert.notDeepEqual(view(two, holder).yourHand, view(one, holder).yourHand, 'they do differ');
            compared += seen;
            if (mine === TURTLE) turtles += seen;
          }
        }
    }
  assert.ok(turtles > 2000 && compared > turtles, `${compared} comparisons, ${turtles} of them about the turtle`);
});

/** Plays both on with the same moves until everybody can see a difference. `known`: who has had one of the exchanged cards. */
function follow(one: TurtleState, two: TurtleState, known: Set<number>, bytes: () => number): number {
  const open = ({ pairs, hands, out }: TurtleState) => [pairs, hands.map((hand) => hand.length), out];
  let compared = 0;
  while (isDeepStrictEqual(open(one), open(two))) {
    for (const seat of one.points.keys()) {
      if (known.has(seat)) continue;
      assert.deepEqual(reaching(two, seat), reaching(one, seat));
      compared++;
    }
    if (needsDeal(one)) break;
    const seat = waitingFor(one)[0]!;
    const [which, place] = [bytes() % 4, bytes()];
    const move = ({ phase, from, hands }: TurtleState): TurtleMove => {
      const hand = hands[from]!;
      if (phase === 'draw') return draw(place % hand.length);
      return which === 0 ? ready : { t: 'hold', order: which === 1 ? hand.toReversed() : null, up: which === 2 ? place % hand.length : null };
    };
    one = ok(one, seat, move(one));
    two = ok(two, seat, move(two));
    if (one.drawn && one.drawn.card !== two.drawn!.card) known.add(one.drawn.to);
  }
  return compared;
}

/** The same table to this seat, with everything it cannot see changed: who of the others has which cards, in which order, and the chance to come. */
function otherwise(state: TurtleState, seat: number, bytes: () => number): TurtleState {
  const others = shuffled(state.hands.filter((_, other) => other !== seat).flat(), bytes);
  const { drawn } = state;
  return {
    ...state,
    hands: state.hands.map((hand, other) => (other === seat ? hand : others.splice(0, hand.length))),
    drawn: drawn && drawn.from !== seat && drawn.to !== seat ? { ...drawn, card: bytes() % 53 } : drawn,
    luck: shuffled(state.luck.slice(0, 256), bytes),
  };
}

test('it plays out with any number of people, no card is ever lost, and nobody is shown more than they may know', () => {
  for (let seats = 3; seats <= 8; seats++) {
    const bytes = bytesFrom(seats);
    const pack = [...fullDeck().filter((card) => seats < 5 || pips(card) <= (seats < 8 ? 7 : 8)), TURTLE];
    const ends = playOut(turtle, {
      seats,
      sessions: 3,
      seed: seats,
      after(state) {
        assert.deepEqual(census(state), pack);
        for (const [seat, hand] of state.hands.entries()) {
          assert.equal(new Set(hand.map((card) => card >> 2)).size, hand.length, 'no pair stays in a hand');
          assert.equal(hand.length === 0, state.out.includes(seat));
          assert.deepEqual(view(otherwise(state, seat, bytes), seat), view(state, seat));
        }
        if (state.last) assert.equal(sum(state.last.changes), (seats * (seats - 1)) / 2 - 1);
      },
    });
    const rounds = seats === 8 ? 2 : 3;
    for (const { points, turtles } of ends) assert.deepEqual([sum(points), sum(turtles)], [rounds * ((seats * (seats - 1)) / 2 - 1), rounds], `${rounds} rounds`);
  }
});

// --- The session ---

test('a session is three rounds, and two for eight, who need as many draws for two as seven for three', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map((seats) => create(seats).rounds), [3, 3, 3, 3, 3, 2]);
});

test('the round that has ended stays on the screen until the next deal', () => {
  let deals = 0;
  playOut(turtle, {
    seats: 5,
    sessions: 1,
    after(state) {
      if (state.happened[0]?.type === 'deal') deals++;
      if (state.last) assert.deepEqual([state.last.round, state.round], [deals, deals]);
    },
  });
  assert.equal(deals, 3);
});

test('chance decides who draws first, in every round anew: with hands that cannot all be alike, no seat is better than another over a session', () => {
  const bytes = bytesFrom(9);
  for (const before of [null, { round: 1, places: [0, 1, 2, 3, 4, 5, 6, 7], turtle: 7, changes: [7, 6, 5, 4, 3, 2, 1, -1] }]) {
    const times = new Array<number>(8).fill(0);
    // Seat 3 drew first in the round before, if there was one.
    for (let n = 0; n < 800; n++) times[deal({ ...create(8), first: 3, last: before }, bytes).first]!++;
    assert.ok(times.every((often) => often > 65 && often < 135), `${before ? 'a later' : 'the first'} round: ${times}`);
  }
  // And whoever draws first is told with the deal.
  const state = deal(create(8), bytes);
  assert.deepEqual([state.happened[0]!.type, state.turn], ['deal', state.first]);
});

test('at the end of a round the turtle is turned up for everybody', () => {
  const before = table('5d', '5h', 'T');
  assert.ok(!JSON.stringify(view(before, 0)).includes(String(TURTLE)));
  const after = ok(before, 0, draw(0));
  for (const seat of [0, 1, 2]) assert.equal(view(after, seat).last!.turtle, 2);
});

test('most points win; with the same points whoever had the turtle less often, and then whoever did better in the last round', () => {
  const last = { round: 3, places: [0, 2, 1, 3], turtle: 3, changes: [3, 1, 2, -1] };
  const over: TurtleState = { ...create(4), phase: 'over', points: [5, 5, 5, 2], turtles: [1, 0, 0, 2], last };
  assert.deepEqual(result(over), { places: [2, 1, 0, 3], points: [5, 5, 5, 2] });
  assert.equal(refused(over, 0, draw(0)), 'game_over');
  assert.equal(result(create(4)), null);
});

test('ten seconds to draw, five to hold the cards out, and seven to look at a round that is over', () => {
  const start = table(...FOUR);
  assert.deepEqual([turtle.seconds(start, 1), turtle.seconds(ok(start, 1, hold), 0)], [5, 10]);
  assert.deepEqual([turtle.pause(create(4)), turtle.pause(ok(table('5d', '5h', 'T'), 0, draw(0)))], [0, 7]);
});

test('what a player sends is a move only if it can be read as one', () => {
  const read = (raw: unknown) => turtle.readMove(raw);
  assert.deepEqual(read({ t: 'draw', at: 2, more: 1 }), draw(2));
  assert.deepEqual(read({ t: 'ready', at: 2 }), ready);
  assert.deepEqual(read({ t: 'hold' }), hold);
  assert.deepEqual(read({ t: 'hold', order: [52, 3], up: 1 }), { t: 'hold', order: [52, 3], up: 1 });
  const others = [{ t: 'draw' }, { t: 'draw', at: '2' }, { t: 'hold', order: 'T' }, { t: 'hold', order: [1, '2'] }, { t: 'hold', up: '1' }, { t: 'lift' }];
  for (const raw of others) assert.equal(read(raw), null, JSON.stringify(raw));
});
