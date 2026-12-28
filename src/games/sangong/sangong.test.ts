import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { sangong } from './index.ts';
import { apply, auto, compare, create, deal, needsDeal, rankOf, result, view, waitingFor, type Choice, type SangongMove, type SangongState } from './sangong.ts';

const rank = (text: string) => rankOf(parseCards(text));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

test('only the last digit counts, and tens and pictures add nothing to it', () => {
  const totals = ['Ad 2c 3h', '9d 9c Ah', '10d 10c 4h', 'Jd Kc 7h', '3d 4c Qh', '5d 5c 10h', '9d 9c 9h'].map((hand) => rank(hand).value);
  assert.deepEqual(totals, [6, 9, 4, 7, 7, 0, 7]);
});

test('the case in the notes: J-K-7 beats 3-4-Q, two pictures against one', () => {
  assert.ok(compare(rank('Jd Kc 7h'), rank('3d 4c Qh')) > 0);
  assert.deepEqual(rank('Jd Kc 7h'), { kind: 'total', value: 7, pictures: 2, times: 1 });
});

/** From the best to the worst. */
const LADDER: [hand: string, times: number][] = [
  ['Jd Qc Kh', 3],
  ['Jd Qc 9h', 2],
  ['Jd 4c 5h', 2],
  ['10d 4c 5h', 2],
  ['Jd Qc 8h', 1],
  ['Ad 2c 5h', 1],
  ['Jd Qc 7h', 1],
  ['Jd Ac 6h', 1],
  ['10d Ac 6h', 1],
  ['Jd Qc 6h', 1],
  ['Jd Qc 5h', 1],
  ['Jd Qc 4h', 1],
  ['Jd Qc 3h', 1],
  ['Jd Qc 2h', 1],
  ['Jd Qc Ah', 1],
  ['Jd Qc 10h', 1],
  ['Jd 10c 10h', 1],
  ['10d 10c 10h', 1],
];

test('three pictures beat a 9, a 9 beats an 8, and of equal totals the one with more pictures is better', () => {
  LADDER.forEach(([hand, times], i) => {
    assert.equal(rank(hand).times, times, hand);
    for (const [lower] of LADDER.slice(i + 1)) {
      assert.ok(compare(rank(hand), rank(lower)) > 0, `${hand} beats ${lower}`);
      assert.ok(compare(rank(lower), rank(hand)) < 0, `${lower} loses to ${hand}`);
    }
  });
});

test('with the same total and as many pictures two hands are equal, whichever cards they are', () => {
  assert.equal(compare(rank('Jd 3c 4h'), rank('Kc 2d 5h')), 0);
  assert.equal(compare(rank('Jd Jc Jh'), rank('Kd Kc Qh')), 0);
  assert.equal(compare(rank('8d 9c 10h'), rank('Ad 2c 4h')), 0);
});

test('over all 22,100 hands the odds are those worked out in the notes', () => {
  const totals = new Array<number>(10).fill(0);
  let pictures = 0;
  for (let a = 0; a < 50; a++)
    for (let b = a + 1; b < 51; b++)
      for (let c = b + 1; c < 52; c++) {
        const { kind, value } = rankOf([a, b, c]);
        if (kind === 'sangong') pictures++;
        else totals[value]!++;
      }
  const percent = (hands: number) => (hands / 221).toFixed(1);
  assert.equal(percent(pictures), '1.0');
  assert.deepEqual(new Set(totals.map(percent)), new Set(['9.8', '10.0']));
});

test('two hands are equal in 3.9% of comparisons, and would be in 9.8% if pictures did not decide', () => {
  const bytes = bytesFrom(6);
  const deals = 40_000;
  let equal = 0;
  let sameTotal = 0;
  for (let n = 0; n < deals; n++) {
    const pack = shuffledDeck(bytes);
    const [one, other] = [rankOf(pack.slice(0, 3)), rankOf(pack.slice(3, 6))];
    if (compare(one, other) === 0) equal++;
    if (one.kind === other.kind && one.value === other.value) sameTotal++;
  }
  // Four standard deviations of a sample this large.
  assert.ok(Math.abs(equal / deals - 0.039) < 0.004, `${equal / deals}`);
  assert.ok(Math.abs(sameTotal / deals - 0.098) < 0.006, `${sameTotal / deals}`);
});

/** A table just dealt, with these hands. The third card of each lies face down. */
const dealt = (...hands: string[]): SangongState => deal(create({}, hands.length), () => 0, hands.flatMap((hand) => parseCards(hand)));
const choose = (times: Choice): SangongMove => ({ t: 'choose', times });
const ok = (state: SangongState, seat: number, times: Choice): SangongState => {
  const done = apply(state, seat, choose(times));
  assert.ok(done.ok, `seat ${seat} ×${times}: ${done.ok ? '' : done.error}`);
  return done.state;
};
/** Everybody chooses, seat 0 first. */
const all = (state: SangongState, ...choices: Choice[]): SangongState => choices.reduce((now, times, seat) => ok(now, seat, times), state);
const ones = (state: SangongState): SangongState => all(state, ...state.points.map((): Choice => 1));
const payments = (state: SangongState) => state.last!.payments.map(({ from, to, points, why }) => `${from} pays ${to} ${points}: ${why}`);

/** Three pictures, a 9, and two hands of 7 with two pictures and with one. */
const FOUR = ['Jd Qc Kh', '4d 5c 10h', 'Js Ks 7h', '3d 4c Qh'];

test('everybody is dealt two cards for all to see and one face down, and all are asked at once', () => {
  const start = create({}, 4);
  assert.ok(needsDeal(start));
  assert.deepEqual(waitingFor(start), []);
  const state = dealt(...FOUR);
  assert.equal(needsDeal(state), false);
  assert.deepEqual(waitingFor(state), [0, 1, 2, 3]);
  const open = ['Jd Qc', '4d 5c', 'Js Ks', '3d 4c'].map((two) => parseCards(two));
  assert.deepEqual(state.open, open);
  assert.deepEqual(state.happened, [{ type: 'round', round: 1 }, ...open.map((two, seat) => ({ type: 'deal', seat, count: 3, open: two }))]);
  assert.throws(() => deal(state, bytesFrom(5)));
  const { open: shuffledOpen, thirds } = deal(start, bytesFrom(5));
  assert.equal(new Set([...shuffledOpen.flat(), ...thirds]).size, 12);
});

test('it is for two to eight', () => {
  assert.equal(deal(create({}, 8), bytesFrom(3)).open.length, 8);
  for (const seats of [0, 1, 9, 2.5]) assert.throws(() => create({}, seats), String(seats));
});

test('whoever has chosen is ready, and nobody learns what it was', () => {
  const state = ok(dealt(...FOUR), 2, 2);
  assert.deepEqual(state.happened, [{ type: 'ready', seat: 2 }]);
  assert.deepEqual(waitingFor(state), [0, 1, 3]);
  assert.deepEqual(view(state, 0).doubles, [3, 3, 3, 3], 'the ×2 that is gone would tell');
  assert.deepEqual(view(state, 0).ready, [false, false, true, false]);
});

test('when all have chosen the third cards are turned up, and of every two the better hand is paid its multiple times both choices', () => {
  const state = all(dealt(...FOUR), 1, 2, 2, 1);
  assert.deepEqual(payments(state), [
    '1 pays 0 6: sangong',
    '2 pays 0 6: sangong',
    '3 pays 0 3: sangong',
    '2 pays 1 8: total',
    '3 pays 1 4: total',
    '3 pays 2 2: pictures',
  ]);
  assert.deepEqual(state.last!.changes, [15, 6, -12, -9]);
  assert.deepEqual(state.points, [15, 6, -12, -9]);
  assert.deepEqual(state.doubles, [3, 2, 2, 3]);
  assert.deepEqual(state.open, FOUR.map((hand) => parseCards(hand)));
  assert.deepEqual(state.last!.hands[1], { cards: parseCards('4d 5c 10h'), choice: 2, rank: { kind: 'total', value: 9, pictures: 0, times: 2 } });
  assert.deepEqual(state.happened, [
    { type: 'ready', seat: 3 },
    ...state.last!.hands.map((hand, seat) => ({ type: 'show', seat, hand })),
    ...state.last!.payments.map((payment) => ({ type: 'pay', ...payment })),
  ]);
  assert.deepEqual(waitingFor(state), []);
  assert.ok(needsDeal(state));
});

test('equal hands pay each other nothing, whatever was chosen', () => {
  assert.deepEqual(payments(all(dealt('Jd 3c 4h', 'Kc 2d 5h'), 2, 2)), []);
  assert.deepEqual(payments(all(dealt('Jd Jc Jh', 'Kd Kc Qh', '10d 10c 10h'), 2, 2, 1)), ['2 pays 0 6: sangong', '2 pays 1 6: sangong']);
});

test('×2 can be chosen three times in a session, by each', () => {
  let state = create({}, 2);
  const bytes = bytesFrom(9);
  for (let used = 0; used < 3; used++) {
    state = deal(state, bytes);
    assert.deepEqual(view(state, 0).can, { times: [1, 2] });
    state = all(state, 2, 1);
  }
  state = deal(state, bytes);
  assert.deepEqual(state.doubles, [0, 3]);
  assert.deepEqual([view(state, 0).can, view(state, 1).can], [{ times: [1] }, { times: [1, 2] }]);
  assert.deepEqual(apply(state, 0, choose(2)), { ok: false, error: 'no_doubles_left' });
  assert.deepEqual(all(state, 1, 2).doubles, [0, 2]);
});

test('what is not allowed is refused, and the table stays as it was', () => {
  const state = dealt(...FOUR);
  const before = JSON.stringify(state);
  const refused = (at: SangongState, seat: number) => assert.deepEqual(apply(at, seat, choose(1)), { ok: false, error: 'not_your_turn' });
  refused(ok(state, 1, 2), 1);
  refused(state, 4);
  refused(create({}, 4), 0);
  assert.equal(JSON.stringify(state), before);
});

test('for somebody whose time is up it is ×1', () => {
  assert.deepEqual(auto(dealt(...FOUR), 0), { t: 'choose', times: 1 });
});

test('a session has eight rounds, and one keeps its number until the next is dealt', () => {
  let state = create({}, 3);
  const bytes = bytesFrom(8);
  for (let round = 1; round <= 8; round++) {
    assert.equal(result(state), null);
    state = deal(state, bytes);
    assert.equal(state.round, round);
    assert.equal(state.last?.round ?? 0, round - 1, 'the round before can still be looked at');
    state = ones(state);
    assert.deepEqual([state.round, state.last!.round], [round, round]);
  }
  assert.equal(state.phase, 'over');
  assert.deepEqual(state.happened.at(-1), { type: 'over' });
  assert.deepEqual([needsDeal(state), waitingFor(state)], [false, []]);
  assert.deepEqual(apply(state, 0, choose(1)), { ok: false, error: 'game_over' });
  assert.deepEqual(result(state)!.points, state.points);
});

test('most points win; of two with the same, who had the better hand more often; after that they share a place', () => {
  const after = all(dealt(...FOUR), 1, 1, 1, 1);
  assert.deepEqual(after.won, [3, 2, 1, 0]);
  const over: SangongState = { ...create({}, 5), phase: 'over', points: [4, -9, 4, 5, 4], won: [6, 9, 8, 2, 6] };
  assert.deepEqual(result(over), { places: [2, 4, 1, 0, 2], points: [4, -9, 4, 5, 4] });
});

test('what a seat is shown while it chooses, once it is ready, and when all cards are open', () => {
  let state = dealt(...FOUR);
  const choosing = view(state, 2);
  assert.deepEqual(choosing.yourHand, parseCards('Js Ks'));
  assert.deepEqual(choosing.can, { times: [1, 2] });
  assert.deepEqual([choosing.yourSeat, choosing.phase, choosing.round, choosing.rounds, choosing.last, choosing.yourChoice], [2, 'choose', 1, 8, null, null]);

  state = ok(state, 2, 2);
  const ready = view(state, 2);
  assert.deepEqual([ready.can, ready.yourChoice], [null, 2]);
  assert.deepEqual(ready.yourHand, parseCards('Js Ks'), 'not even your own third card');

  state = ok(ok(ok(state, 0, 1), 1, 1), 3, 1);
  const open = view(state, 2);
  assert.deepEqual(open.yourHand, parseCards('Js Ks 7h'));
  assert.deepEqual(open.open, FOUR.map((hand) => parseCards(hand)));
  assert.deepEqual(open.last, state.last);
  assert.equal(open.can, null);

  const next = view(deal(state, bytesFrom(2)), 2);
  assert.deepEqual([next.round, next.open.map((two) => two.length), next.yourChoice, next.last?.round], [2, [2, 2, 2, 2], null, 1]);
});

/** Everything a seat is sent, or could find out by asking. */
const shown = (state: SangongState, seat: number) => ({
  view: sangong.view(state, seat),
  happened: state.happened,
  turnOf: sangong.turnOf(state),
  waitingFor: sangong.waitingFor(state),
  seconds: sangong.seconds(state, seat),
  pause: sangong.pause(state),
  shows: sangong.shows!(state),
});

test('two deals that differ only in the third cards, and in what others chose, look the same until the last one is ready', () => {
  const bytes = bytesFrom(21);
  const any = (): Choice => (bytes() % 2 ? 1 : 2);
  for (let n = 0; n < 140; n++) {
    const seats = 2 + (n % 7);
    const me = bytes() % seats;
    let before = create({}, seats);
    for (let round = 0; round < n % 3; round++) before = ones(deal(before, bytes));
    const pack = shuffledDeck(bytes);
    // The first two cards of each seat stay. All others are mixed again, so that everybody's third is another one, mine too.
    const isOpen = (at: number) => at < 3 * seats && at % 3 < 2;
    const rest = shuffled(pack.filter((_, at) => !isOpen(at)), bytes);
    let tables = [pack, pack.map((card, at) => (isOpen(at) ? card : rest.pop()!))].map((cards) => deal(before, bytes, cards));
    const look = () => tables.map((state) => shown(state, me));
    assert.deepEqual(look()[0], look()[1]);
    const mine = any();
    const order = shuffled([...before.points.keys()], bytes);
    order.forEach((seat, answered) => {
      tables = tables.map((state) => ok(state, seat, seat === me ? mine : any()));
      if (answered < seats - 1) assert.deepEqual(look()[0], look()[1]);
      else assert.notDeepEqual(look()[0], look()[1], 'the cards were different after all');
    });
  }
});

test('whether a choice is refused depends only on how many ×2 are left, which everybody knows', () => {
  const tables = [dealt(...FOUR), dealt('Jd Qc 2h', '4d 5c 9h', 'Js Ks Kh', '3d 4c Ah')];
  const answers = (left: number, times: Choice) =>
    tables.map((state, i) => {
      const done = apply({ ...state, doubles: [left, 3, 3, 3], choices: [null, i === 0 ? 1 : 2, null, null] }, 0, choose(times));
      return done.ok ? 'ok' : done.error;
    });
  assert.deepEqual(answers(1, 2), ['ok', 'ok']);
  assert.deepEqual(answers(0, 2), ['no_doubles_left', 'no_doubles_left']);
  assert.deepEqual(answers(0, 1), ['ok', 'ok']);
});

test('points only move from one seat to another: they always add up to 0', () => {
  for (let seats = sangong.seats.min; seats <= sangong.seats.max; seats++) {
    const after = ({ points, doubles }: SangongState) => {
      assert.equal(sum(points), 0);
      assert.ok(doubles.every((left) => left >= 0 && left <= 3));
    };
    for (const state of playOut(sangong, { seats, sessions: 6, seed: seats, after })) assert.equal(state.round, 8);
  }
});

test('there is nothing to set, and what a page sends is a choice or nothing', () => {
  assert.deepEqual(sangong.readOptions({ rounds: 99 }), {});
  assert.deepEqual(sangong.readMove({ t: 'choose', times: 2, more: 1 }), { t: 'choose', times: 2 });
  assert.deepEqual(sangong.readMove({ t: 'choose', times: 1 }), { t: 'choose', times: 1 });
  for (const times of [undefined, 0, 3, 1.5, '2', true, [2]]) assert.equal(sangong.readMove({ t: 'choose', times }), null, String(times));
});

test('there is time to choose, and to look at the cards before the next deal', () => {
  const start = sangong.create(sangong.readOptions(null), 4);
  assert.equal(sangong.pause(start), 0);
  const state = sangong.deal(start, bytesFrom(1));
  assert.equal(sangong.seconds(state, 0), 10);
  assert.equal(sangong.turnOf(state), null);
  assert.equal(sangong.pause(ones(state)), 7);
});

test('no clock runs while the cards are being dealt', () => {
  const [two, eight] = [2, 8].map((seats) => deal(create({}, seats), bytesFrom(1))) as [SangongState, SangongState];
  assert.ok(sangong.shows!(two) >= 1 && sangong.shows!(eight) > sangong.shows!(two) && sangong.shows!(eight) <= 4);
  assert.equal(sangong.shows!(ok(eight, 3, 1)), 0);
});
