import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { niuniu } from './index.ts';
import { apply, auto, bestArrangement, compare, create, deal, needsDeal, result, view, waitingFor, type HandRules, type NiuniuMove, type NiuniuState } from './niuniu.ts';

const MALAYSIAN: HandRules = { swap: true, specials: true };
const PRINTED: HandRules = { swap: false, specials: true };
const PLAIN: HandRules = { swap: false, specials: false };

const best = (text: string, rules = MALAYSIAN) => bestArrangement(parseCards(text), rules);
/** 'pair 8', 'total 10', 'none'. */
const name = (text: string, rules = MALAYSIAN) => {
  const { kind, value } = best(text, rules).rank;
  return value ? `${kind} ${value}` : kind;
};

test('three cards that add up to 10, 20 or 30 are the passport, and the last digit of the other two is what counts', () => {
  assert.equal(name('Ad 2c 7h 4s 5d'), 'total 9');
  assert.equal(name('Kd 9c Ah 8s 5d'), 'total 3');
  assert.equal(name('Kd Qc 10h 2s 9d'), 'total 1');
  assert.equal(name('Kd Qc 10h 9s Ad'), 'total 10');
  assert.equal(name('Kd Qc 2h 4s 5d'), 'none');
});

test('the case in the notes: 3-6-8-4-8 is a pair of eights, because 3+3+4 makes the passport', () => {
  const { cards, counted, rank } = best('3d 6c 8d 4h 8s');
  assert.deepEqual(cards, parseCards('3d 6c 4h 8d 8s'));
  assert.deepEqual(counted, [3, 3, 4, 8, 8]);
  assert.deepEqual(rank, { kind: 'pair', value: 8, times: 2 });
});

test('every 3 may be a 6 and every 6 a 3, each for itself, and the two that are left count as whatever is best', () => {
  // The only passport is 1+3+6: one three stays what it is, the other does not.
  assert.deepEqual(best('Ad 3c 3h Kd Qs').counted, [1, 3, 6, 10, 10]);
  assert.deepEqual(best('Kd Qc 10h 3s Ad').counted, [10, 10, 10, 6, 1]);
  assert.equal(name('Kd Qc 10h 3s Ad'), 'total 7');
  assert.deepEqual(best('Kd Qc 10h 6s 8d').counted, [10, 10, 10, 6, 8]);
  assert.equal(name('Kd Qc 10h 6s 8d'), 'total 4');
  assert.equal(name('Kd Qc 10h 3s 4d'), 'total 10');
  assert.equal(name('Kd Qc 10h 6s 7d'), 'total 10');
});

test('without the swap a 3 is a 3 and a 6 is a 6', () => {
  assert.equal(name('Ad 3c 3h Kd Qs', PRINTED), 'none');
  assert.equal(name('Kd Qc 10h 3s Ad', PRINTED), 'total 4');
  assert.equal(name('Kd Qc 10h 6s 7d', PRINTED), 'total 3');
  assert.equal(name('3d 6c 8d 4h 8s', PRINTED), 'total 9');
});

test('a 3 and a 6 are a pair of sixes, and so are two threes, as each may be a 6', () => {
  for (const two of ['3s 6d', '3s 3d', '6s 6d']) {
    const { counted, rank } = best(`Kd Qc 10h ${two}`);
    assert.deepEqual(rank, { kind: 'pair', value: 6, times: 2 }, two);
    assert.deepEqual(counted.slice(3), [6, 6], two);
  }
  assert.equal(name('Kd Qc 10h 3s 6d', PRINTED), 'total 9');
  assert.equal(name('Kd Qc 10h 3s 3d', PRINTED), 'pair 3');
});

/** From the best to the worst. */
const LADDER: [hand: string, rank: string, times: number][] = [
  ['Jd Qc Kh Js Qd', 'pictures', 5],
  ['2d 3c 5h As Jd', 'tonku', 3],
  ['2d 3c 5h Ks Kd', 'pair 13', 2],
  ['2d 3c 5h Qs Qd', 'pair 12', 2],
  ['2d 3c 5h Js Jd', 'pair 11', 2],
  ['2d 3c 5h 10s 10d', 'pair 10', 2],
  ['2d 3c 5h 9s 9d', 'pair 9', 2],
  ['2d 3c 5h 8s 8d', 'pair 8', 2],
  ['2d 3c 5h 7s 7d', 'pair 7', 2],
  ['2d 3c 5h 6s 6d', 'pair 6', 2],
  ['Ad 9c Kh 5s 5d', 'pair 5', 2],
  ['Ad 9c Kh 4s 4d', 'pair 4', 2],
  ['Ad 9c Kh 2s 2d', 'pair 2', 2],
  ['2d 3c 5h Ac Ad', 'pair 1', 2],
  ['Kd Qc 10h 2s 8d', 'total 10', 1],
  ['Kd Qc 10h 2s 7d', 'total 9', 1],
  ['Kd Qc 10h Js 8d', 'total 8', 1],
  ['Kd Qc 10h 2s 5d', 'total 7', 1],
  ['Kd Qc 10h 2s 4d', 'total 6', 1],
  ['Kd Qc 10h Ac 4d', 'total 5', 1],
  ['Kd Qc 10h 5s 9d', 'total 4', 1],
  ['Kd Qc 10h Ac 2d', 'total 3', 1],
  ['Kd Qc 10h 4s 8d', 'total 2', 1],
  ['Kd Qc 10h 2s 9d', 'total 1', 1],
  ['Kd Qc 2h 4s 5d', 'none', 1],
];

test('the ranks, from five pictures down to no passport, and how many times each one pays', () => {
  LADDER.forEach(([hand, expected, times], i) => {
    const { rank } = best(hand);
    assert.equal(name(hand), expected, hand);
    assert.equal(rank.times, times, hand);
    assert.equal(compare(rank, best(hand).rank), 0);
    for (const [lower] of LADDER.slice(i + 1)) {
      assert.ok(compare(rank, best(lower).rank) > 0, `${hand} beats ${lower}`);
      assert.ok(compare(best(lower).rank, rank) < 0, `${lower} loses to ${hand}`);
    }
  });
});

test('of several passports the one that leaves the most is found', () => {
  // K+K+10 leaves 9+A, a total of 10. 9+A+10 leaves the two kings.
  assert.equal(name('9d Ac 10h Ks Kd'), 'pair 13');
  // 5+5+K leaves a total of 1. 5+5+10 leaves the ace of spades with the king.
  assert.equal(name('5d As 10h Ks 5c'), 'tonku');
});

test('only J, Q and K are pictures, and only the ace of spades is worth more with one', () => {
  assert.equal(name('10d Jd Qc Kh Js'), 'pair 11');
  assert.equal(name('2d 3c 5h As 10d'), 'total 1');
  assert.equal(name('2d 3c 5h Ah Kd'), 'total 1');
  assert.equal(name('2d 3c 5h Js Qd'), 'total 10');
});

test('some houses have more rules, which are not played here: five small cards, three of a kind as a passport, two of one suit', () => {
  assert.equal(name('Ad Ac Ah 2d 2c'), 'none');
  assert.equal(name('2d 2c 2h Kd 9c'), 'none');
  assert.equal(best('2d 3c 5h 4s 5s').rank.times, 1);
  assert.equal(best('Kd Qc 10h 3s 6s').rank.times, 2);
});

test('by the plain rules there are only totals', () => {
  assert.equal(name('Jd Qc Kh Js Qd', PLAIN), 'total 10');
  assert.equal(name('2d 3c 5h As Jd', PLAIN), 'total 1');
  assert.equal(name('2d 3c 5h 8s 8d', PLAIN), 'total 6');
  assert.equal(name('Kd Qc 10h 3s 6d', PLAIN), 'total 9');
});

test('over all 2,598,960 hands the odds are those worked out in the notes', () => {
  const tally = (rules: HandRules) => {
    const hands = { pictures: 0, tonku: 0, pair: 0, ten: 0, high: 0, low: 0, none: 0 };
    for (let a = 0; a < 48; a++)
      for (let b = a + 1; b < 49; b++)
        for (let c = b + 1; c < 50; c++)
          for (let d = c + 1; d < 51; d++)
            for (let e = d + 1; e < 52; e++) {
              const { kind, value } = bestArrangement([a, b, c, d, e], rules).rank;
              hands[kind !== 'total' ? kind : value === 10 ? 'ten' : value >= 7 ? 'high' : 'low']++;
            }
    return hands;
  };
  const percent = (hands: Record<string, number>) => Object.entries(hands).map(([kind, count]) => `${kind} ${(count / 25989.6).toFixed(count < 2600 ? 2 : 1)}`);
  assert.deepEqual(percent(tally(MALAYSIAN)), ['pictures 0.03', 'tonku 1.0', 'pair 8.9', 'ten 9.4', 'high 25.7', 'low 32.1', 'none 22.9']);
  assert.deepEqual(percent(tally({ swap: true, specials: false })), ['pictures 0.00', 'tonku 0.00', 'pair 0.00', 'ten 12.5', 'high 29.5', 'low 35.2', 'none 22.9']);
  assert.deepEqual(percent(tally(PLAIN)), ['pictures 0.00', 'tonku 0.00', 'pair 0.00', 'ten 7.4', 'high 19.7', 'low 39.4', 'none 33.6']);
});

/** A table just dealt, with these hands. */
const dealt = (...hands: string[]): NiuniuState => deal(create(MALAYSIAN, hands.length), () => 0, hands.flatMap((hand) => parseCards(hand)));
const ok = (state: NiuniuState, seat: number, move: NiuniuMove): NiuniuState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
const passport = (text: string): NiuniuMove => ({ t: 'passport', cards: parseCards(text) });
const NONE: NiuniuMove = { t: 'none' };
/** Everybody who is still looking runs out of time. */
const timeUp = (state: NiuniuState): NiuniuState => waitingFor(state).reduce((now, seat) => ok(now, seat, auto(now, seat)), state);
const payments = (state: NiuniuState) => state.last!.payments.map(({ from, to, points, why }) => `${from} pays ${to} ${points}: ${why}`);

/** A pair of kings, a total of 9, and two hands without a passport. */
const FOUR = ['2d 3c 5h Ks Kd', 'Ad 9c Kh 4s 5d', 'Qd Jc 2h 4c 5c', 'Qh Jh 2c 4h 5s'];

test('everybody is dealt five cards, face down, and all are asked at once', () => {
  const start = create(MALAYSIAN, 4);
  assert.ok(needsDeal(start));
  assert.deepEqual(waitingFor(start), []);
  const state = deal(start, bytesFrom(5));
  assert.equal(needsDeal(state), false);
  assert.deepEqual(state.hands.map((hand) => hand.length), [5, 5, 5, 5]);
  assert.equal(new Set(state.hands.flat()).size, 20);
  assert.deepEqual(waitingFor(state), [0, 1, 2, 3]);
  assert.deepEqual(state.happened, [{ type: 'round', round: 1 }, ...[0, 1, 2, 3].map((seat) => ({ type: 'deal', seat, count: 5, open: [] }))]);
  assert.throws(() => deal(state, bytesFrom(5)));
});

test('eight can play with one pack, and nobody alone or as the ninth', () => {
  assert.equal(new Set(deal(create(MALAYSIAN, 8), bytesFrom(3)).hands.flat()).size, 40);
  for (const seats of [0, 1, 9, 2.5]) assert.throws(() => create(MALAYSIAN, seats), String(seats));
});

test('whoever names a passport, in any order, is ready, and the others learn no more than that', () => {
  const state = ok(dealt(...FOUR), 0, passport('5h 2d 3c'));
  assert.deepEqual(state.happened, [{ type: 'ready', seat: 0 }]);
  assert.deepEqual(waitingFor(state), [1, 2, 3]);
  assert.deepEqual(state.points, [0, 0, 0, 0]);
});

test('somebody who says there is no passport, but has one, is told so and may look again', () => {
  const state = dealt(...FOUR);
  assert.deepEqual(apply(state, 1, NONE), { ok: false, error: 'look_again' });
  assert.deepEqual(waitingFor(state), [0, 1, 2, 3]);
  assert.deepEqual(waitingFor(ok(state, 1, passport('Ad 9c Kh'))), [0, 2, 3]);
  assert.deepEqual(waitingFor(ok(state, 2, NONE)), [0, 1, 3]);
});

test('the passport that was named is the one that counts, even if another would have left more', () => {
  const state = timeUp(ok(dealt('9d Ac 10h Ks Kd', 'Qd Jc 2h 4c 5c'), 0, passport('Ks Kd 10h')));
  assert.deepEqual(state.last!.hands[0], { cards: parseCards('Ks Kd 10h 9d Ac'), counted: [10, 10, 10, 9, 1], rank: { kind: 'total', value: 10, times: 1 } });
});

test('what is not allowed is refused, and the table stays as it was', () => {
  const state = dealt(...FOUR);
  const before = JSON.stringify(state);
  const refused = (seat: number, move: NiuniuMove, error: string, at = state) => assert.deepEqual(apply(at, seat, move), { ok: false, error }, JSON.stringify(move));
  refused(0, passport('2d 3c Ks'), 'no_passport');
  // Ad 9c Kh is a passport, but in the next hand. 7d 7c 6d lies in nobody's.
  refused(0, passport('Ad 9c Kh'), 'not_your_cards');
  refused(0, passport('7d 7c 6d'), 'not_your_cards');
  refused(0, passport('5h 5h 5h'), 'not_your_cards');
  refused(0, passport('Ks Kd Ks'), 'not_your_cards');
  refused(0, passport('2d 3c'), 'not_your_cards');
  refused(0, passport('2d 3c 5h Ks'), 'not_your_cards');
  refused(4, NONE, 'not_your_turn');
  refused(2, NONE, 'not_your_turn', ok(state, 2, NONE));
  refused(0, NONE, 'not_your_turn', create(MALAYSIAN, 4));
  assert.equal(JSON.stringify(state), before);
});

test('when the last one is ready all hands are turned up, and of every two the better one is paid', () => {
  let state = dealt(...FOUR);
  state = ok(ok(ok(state, 3, NONE), 2, NONE), 0, passport('2d 3c 5h'));
  assert.equal(state.last, null);
  state = ok(state, 1, passport('Ad 9c Kh'));
  // Nobody pays between the two who have no passport.
  assert.deepEqual(payments(state), ['null pays 0 1: first', '1 pays 0 2: pair', '2 pays 0 2: pair', '3 pays 0 2: pair', '2 pays 1 1: total', '3 pays 1 1: total']);
  assert.deepEqual(state.last!.changes, [7, 0, -3, -3]);
  assert.deepEqual(state.points, [7, 0, -3, -3]);
  assert.deepEqual(state.happened, [
    { type: 'ready', seat: 1 },
    ...state.last!.hands.map((hand, seat) => ({ type: 'show', seat, hand })),
    ...state.last!.payments.map((payment) => ({ type: 'pay', ...payment })),
  ]);
  assert.deepEqual(state.last!.hands.map(({ cards, rank }) => [cards.length, rank.kind]), [[5, 'pair'], [5, 'total'], [5, 'none'], [5, 'none']]);
  assert.deepEqual(waitingFor(state), []);
  assert.ok(needsDeal(state));
});

test('the ace of spades with a picture takes 3 from every lower hand, and five pictures take 5', () => {
  const state = timeUp(dealt('Jd Qc Kh Js Qd', '2d 3c 5h As Jh', 'Ad 9c Kd 5s 5d'));
  assert.deepEqual(payments(state), ['1 pays 0 5: pictures', '2 pays 0 5: pictures', '2 pays 1 3: tonku']);
  assert.deepEqual(state.points, [10, -2, -8]);
});

test('equal hands pay each other nothing, such as two threes and two sixes', () => {
  const state = timeUp(dealt('Kd Qc 10h 3s 3d', 'Kh Qs 10d 6s 6d', 'Ks Qd 10s 3h 6h', '2d 3c 5h 5s Kc'));
  assert.deepEqual(payments(state), ['3 pays 0 2: pair', '3 pays 1 2: pair', '3 pays 2 2: pair']);
});

test('the first to find a passport gets a point from nobody, once all hands lie open', () => {
  let state = dealt(...FOUR);
  state = ok(state, 2, NONE);
  state = ok(state, 1, passport('Ad 9c Kh'));
  state = ok(state, 0, passport('2d 3c 5h'));
  assert.deepEqual(state.points, [0, 0, 0, 0]);
  state = ok(state, 3, NONE);
  assert.deepEqual(state.last!.payments[0], { from: null, to: 1, points: 1, why: 'first' });
  assert.deepEqual(state.firsts, [0, 1, 0, 0]);
  assert.equal(state.points.reduce((a, b) => a + b, 0), 1);
});

test('every round has a first of its own, or none', () => {
  const again = (state: NiuniuState) => deal(state, () => 0, FOUR.flatMap((hand) => parseCards(hand)));
  let state = timeUp(ok(dealt(...FOUR), 1, passport('Ad 9c Kh')));
  state = timeUp(ok(again(state), 0, passport('2d 3c 5h')));
  assert.deepEqual(state.firsts, [1, 1, 0, 0]);
  assert.deepEqual(timeUp(again(state)).firsts, [1, 1, 0, 0], 'nobody found one in time');
});

test('for somebody whose time is up the best is made of their cards, but that is not finding it', () => {
  const state = dealt(...FOUR);
  assert.deepEqual(auto(state, 0), { t: 'passport', cards: parseCards('2d 3c 5h'), late: true });
  assert.deepEqual(auto(state, 2), NONE);
  const nobody = timeUp(state);
  assert.equal(nobody.last!.hands[0]!.rank.kind, 'pair');
  assert.deepEqual(nobody.firsts, [0, 0, 0, 0]);
  assert.equal(nobody.points.reduce((a, b) => a + b, 0), 0);
  // Seat 0 lost its connection early on. Seat 1 is still the first to find one.
  const found = timeUp(ok(ok(state, 0, auto(state, 0)), 1, passport('Ad 9c Kh')));
  assert.deepEqual(found.firsts, [0, 1, 0, 0]);
});

test('a session has eight rounds, and one keeps its number until the next is dealt', () => {
  let state = create(MALAYSIAN, 3);
  const bytes = bytesFrom(8);
  for (let round = 1; round <= 8; round++) {
    assert.equal(result(state), null);
    state = deal(state, bytes);
    assert.equal(state.round, round);
    assert.equal(state.last?.round ?? 0, round - 1, 'the round before can still be looked at');
    state = timeUp(state);
    assert.deepEqual([state.round, state.last!.round], [round, round]);
  }
  assert.equal(state.phase, 'over');
  assert.deepEqual(state.happened.at(-1), { type: 'over' });
  assert.deepEqual([needsDeal(state), waitingFor(state)], [false, []]);
  assert.deepEqual(apply(state, 0, NONE), { ok: false, error: 'game_over' });
  assert.deepEqual(result(state)!.points, state.points);
});

test('most points win; of two with the same, who was first with a passport more often; after that they share a place', () => {
  const over: NiuniuState = { ...create(MALAYSIAN, 5), phase: 'over', points: [4, -9, 4, 5, 4], firsts: [1, 0, 2, 0, 1] };
  assert.deepEqual(result(over), { places: [2, 4, 1, 0, 2], points: [4, -9, 4, 5, 4] });
});

test('what a seat is shown while it looks, once it is ready, and when all hands are open', () => {
  let state = dealt(...FOUR);
  const looking = view(state, 1);
  assert.deepEqual(looking.yourHand, parseCards(FOUR[1]!));
  assert.deepEqual(looking.can, { passport: true, none: true });
  assert.deepEqual([looking.yourSeat, looking.phase, looking.round, looking.rounds, looking.last, looking.yourAnswer], [1, 'arrange', 1, 8, null, null]);

  state = ok(state, 1, passport('Ad 9c Kh'));
  const ready = view(state, 1);
  assert.equal(ready.can, null);
  assert.deepEqual(ready.ready, [false, true, false, false]);
  assert.deepEqual(ready.yourAnswer?.rank, { kind: 'total', value: 9, times: 1 });
  assert.deepEqual(ready.open, [[], [], [], []]);
  assert.equal(view(state, 0).yourAnswer, null);

  state = timeUp(state);
  const open = view(state, 1);
  assert.deepEqual(open.open, FOUR.map(parseCards));
  assert.deepEqual(open.last, state.last);
  assert.equal(open.can, null);

  const next = view(deal(state, bytesFrom(2)), 1);
  assert.deepEqual([next.round, next.open, next.yourAnswer, next.last?.round], [2, [[], [], [], []], null, 1]);
});

/** Everything a seat is sent, or could find out by asking. */
const shown = (state: NiuniuState, seat: number) => ({
  view: niuniu.view(state, seat),
  happened: state.happened,
  turnOf: niuniu.turnOf(state),
  waitingFor: niuniu.waitingFor(state),
  seconds: niuniu.seconds(state, seat),
  pause: niuniu.pause(state),
  shows: niuniu.shows!(state),
});

test('while people are looking, nobody can tell whether somebody who is ready has found a passport', () => {
  const mine = 'Kd Qc 10h 2s 9d';
  // Seats 1 and 2 have both found one at the first table. At the second there was none for them to find.
  const found = ok(ok(dealt(mine, '2d 3c 5h Ks 8d', 'Ad 9c Kh 4s 5d'), 1, passport('2d 3c 5h')), 2, passport('Ad 9c Kh'));
  const none = ok(ok(dealt(mine, 'Qd Jc 2h 4c 5c', 'Qh Jh 2c 4h 5s'), 1, NONE), 2, NONE);
  assert.deepEqual(shown(found, 0), shown(none, 0));
});

test('two deals that differ only in what the others hold look the same until the last one is ready', () => {
  const bytes = bytesFrom(21);
  for (let n = 0; n < 140; n++) {
    const seats = 2 + (n % 7);
    const me = bytes() % seats;
    let before = create(MALAYSIAN, seats);
    for (let round = 0; round < n % 3; round++) before = timeUp(deal(before, bytes));
    const pack = shuffledDeck(bytes);
    const mine = pack.slice(5 * me, 5 * me + 5);
    const others = shuffled(pack.filter((card) => !mine.includes(card)), bytes);
    let tables = [pack, [...others.slice(0, 5 * me), ...mine, ...others.slice(5 * me)]].map((cards) => deal(before, bytes, cards));
    const look = () => tables.map((state) => shown(state, me));
    assert.deepEqual(look()[0], look()[1]);
    const order = shuffled([...before.points.keys()], bytes);
    order.forEach((seat, answered) => {
      tables = tables.map((state) => ok(state, seat, bytes() % 2 ? auto(state, seat) : niuniu.bot(state, seat, Math.random)));
      if (answered < seats - 1) assert.deepEqual(look()[0], look()[1]);
      else assert.notDeepEqual(look()[0], look()[1], 'the hands were different after all');
    });
  }
});

test('a refused move does not tell where a card is', () => {
  // Seat 0 holds the same at both tables and tries every three cards of the pack.
  const tables = [dealt(...FOUR), dealt(FOUR[0]!, '7d 7c 6d 9h 9s', '8d 8c 8h 6s 10d', '3s 3h Ac Ah As')];
  const answers = (move: NiuniuMove) => tables.map((state) => apply(state, 0, move)).map((done) => (done.ok ? 'ok' : done.error));
  let accepted = 0;
  for (let a = 0; a < 50; a++)
    for (let b = a + 1; b < 51; b++)
      for (let c = b + 1; c < 52; c++) {
        const [one, other] = answers({ t: 'passport', cards: [a, b, c] });
        assert.equal(one, other);
        if (one === 'ok') accepted++;
      }
  assert.equal(accepted, 1);
  assert.deepEqual(answers(NONE), ['look_again', 'look_again']);
});

test('points only move from one seat to another, apart from the one for the first passport', () => {
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  for (let seats = niuniu.seats.min; seats <= niuniu.seats.max; seats++)
    for (const options of [MALAYSIAN, PRINTED, PLAIN]) {
      const after = ({ points, firsts, round }: NiuniuState) => {
        assert.equal(sum(points), sum(firsts));
        assert.ok(sum(firsts) <= round);
      };
      for (const state of playOut(niuniu, { seats, sessions: 3, seed: seats, options, after })) assert.equal(state.round, 8);
    }
});

test('options that make no sense become the usual ones', () => {
  assert.deepEqual(niuniu.readOptions(null), { swap: true, specials: true, seconds: 15 });
  assert.deepEqual(niuniu.readOptions({ swap: 'no', specials: 0, seconds: 99 }), niuniu.readOptions(null));
  assert.deepEqual(niuniu.readOptions({ swap: false, specials: false, seconds: 25, more: 1 }), { swap: false, specials: false, seconds: 25 });
});

test('what a page sends is one of the two answers, or nothing', () => {
  assert.deepEqual(niuniu.readMove({ t: 'passport', cards: [0, 51, 7], late: 'yes', more: 1 }), { t: 'passport', cards: [0, 51, 7] });
  assert.deepEqual(niuniu.readMove({ t: 'passport', cards: [0, 51, 7], late: true }), { t: 'passport', cards: [0, 51, 7], late: true });
  assert.deepEqual(niuniu.readMove({ t: 'none', cards: [1] }), NONE);
  const nonsense = [undefined, 'abc', [1, 2], [1, 2, 3, 4], [1, 2, 52], [1, 2, -1], [1, 2, 2.5], [1, 2, '3'], { length: 3 }];
  for (const cards of nonsense) assert.equal(niuniu.readMove({ t: 'passport', cards }), null, JSON.stringify(cards));
});

test('there is time to look for a passport, and to look at the hands before the next deal', () => {
  const start = niuniu.create(niuniu.readOptions(null), 4);
  assert.equal(niuniu.pause(start), 0);
  const state = niuniu.deal(start, bytesFrom(1));
  assert.equal(niuniu.seconds(state, 0), 15);
  assert.equal(niuniu.seconds({ ...state, options: { ...MALAYSIAN, seconds: 25 } }, 0), 25);
  assert.equal(niuniu.turnOf(state), null);
  assert.equal(niuniu.pause(timeUp(state)), 7);
});

test('no clock runs and no bot looks while the cards are being dealt, or the bots would be the first to look', () => {
  const [two, eight] = [2, 8].map((seats) => deal(create(MALAYSIAN, seats), bytesFrom(1))) as [NiuniuState, NiuniuState];
  assert.ok(niuniu.shows!(two) >= 1 && niuniu.shows!(eight) > niuniu.shows!(two) && niuniu.shows!(eight) <= 4);
  // Somebody else being ready does not hold up those who are still looking.
  assert.equal(niuniu.shows!(ok(eight, 3, auto(eight, 3))), 0);
});
