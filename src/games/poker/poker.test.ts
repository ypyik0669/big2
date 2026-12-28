import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { strength } from '../pokerhands.ts';
import { shuffled } from '../shuffle.ts';
import { poker } from './index.ts';
import { apply, create, deal, needsDeal, result, view, waitingFor, type PokerMove, type PokerState } from './poker.ts';

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const START = { seconds: 20 };
interface Setting {
  dealer?: number;
  /** What everybody has before the hand. */
  points?: number[];
  /** A session under way. */
  from?: PokerState;
}
/** A hand in which the seats hold these cards and these come onto the table. Who has no points gets none: ''. */
function dealt(hands: string[], table = '', { dealer = 0, points, from }: Setting = {}): PokerState {
  const start = from ?? create(START, hands.length);
  const own = hands.map(parseCards);
  const order = hands.map((_, i) => (dealer + 1 + i) % hands.length).filter((seat) => own[seat]!.length > 0);
  const first = [...order.map((seat) => own[seat]![0]!), ...order.map((seat) => own[seat]![1]!), ...parseCards(table)];
  assert.equal(new Set(first).size, first.length, 'every card once');
  const state = deal({ ...start, points: points ?? start.points }, () => dealer, [...first, ...fullDeck().filter((card) => !first.includes(card))]);
  assert.equal(state.dealer, dealer);
  return state;
}
/** Cards for tests in which they do not matter. */
const ANY = ['2d 7c', '3d 8c', '4d 9c', '5d 10c', '6d Jc', '2h 7s', '3h 8s', '4h 9s'];
const seated = (seats: number, setting?: Setting) => dealt(ANY.slice(0, seats), 'Ad Kc Qh 10s 5s', setting);

const moveOf = (text: string): PokerMove => {
  const [t, to] = text.split(' ');
  return t === 'raise' ? { t, to: Number(to) } : ({ t } as PokerMove);
};
const ok = (state: PokerState, seat: number, move: PokerMove): PokerState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
/** Moves of whoever is on, one after the other. */
const play = (state: PokerState, ...moves: string[]) => moves.reduce((now, text) => ok(now, now.turn, moveOf(text)), state);
const refused = (state: PokerState, seat: number, text: string) => {
  const done = apply(state, seat, moveOf(text));
  return done.ok ? 'accepted' : done.error;
};
const can = (state: PokerState) => view(state, state.turn).can;
/** What happened, in short. */
const told = (state: PokerState) =>
  state.happened.map((event) => {
    switch (event.type) {
      case 'put':
        return `${event.seat} ${event.why} ${event.points}${event.all ? ' all' : ''}`;
      case 'back':
        return `${event.seat} back ${event.points}`;
      case 'pay':
        return `pot ${event.pot}: ${event.to} gets ${event.points} ${event.why}`;
      case 'table':
        return `table ${event.cards.length}`;
      case 'rank':
        return `${event.seat} has ${event.hand.rank} ${event.hand.by.join(' ')}`;
      case 'double':
        return `double ${event.small} ${event.big}`;
      case 'deal':
        return `deal ${event.to.join('')}`;
      case 'over':
        return 'over';
      default:
        return `${event.seat} ${event.type}`;
    }
  });
const allPoints = (state: PokerState) => sum(state.points) + sum(state.total);

// --- The deal, and who speaks when ---

test('everybody gets two cards, and the two after the dealer have to put something in', () => {
  const state = seated(5);
  assert.deepEqual(state.happened, [
    { type: 'deal', round: 1, dealer: 0, to: [1, 2, 3, 4, 0], cards: 2 },
    { type: 'put', seat: 1, points: 5, why: 'small', to: 5, all: false },
    { type: 'put', seat: 2, points: 10, why: 'big', to: 10, all: false },
  ]);
  assert.deepEqual(state.hands, ANY.slice(0, 5).map(parseCards));
  assert.deepEqual(state.points, [200, 195, 190, 200, 200]);
  assert.deepEqual([waitingFor(state), poker.turnOf(state)], [[3], 3]);
  assert.deepEqual(can(state), { check: false, call: 10, raise: { min: 20, max: 200 } });
});

test('a real shuffle gives everybody cards of their own, and the first dealer is drawn', () => {
  const dealers = new Set<number>();
  for (let seed = 1; seed < 40; seed++) {
    const start = create(START, 8);
    assert.ok(needsDeal(start));
    assert.deepEqual(waitingFor(start), []);
    const state = deal(start, bytesFrom(seed));
    assert.deepEqual(state.hands.map((hand) => hand.length), new Array(8).fill(2));
    assert.deepEqual([...state.hands.flat(), ...state.pack].sort((a, b) => a - b), fullDeck());
    dealers.add(state.dealer!);
  }
  assert.ok(dealers.size > 5, `${[...dealers]}`);
  // Of 256 bytes one is left over among three players. It is not used, or seat 0 would deal a little more often.
  const bytes = [255, 1];
  assert.equal(deal(create(START, 3), () => bytes.shift()!, fullDeck()).dealer, 1);
});

test('when only two play the dealer puts in the smaller part, speaks first, and last once cards lie on the table', () => {
  let state = seated(2);
  assert.deepEqual(told(state), ['deal 10', '0 small 5', '1 big 10']);
  assert.equal(state.turn, 0);
  state = play(state, 'call');
  assert.equal(state.turn, 1);
  state = play(state, 'check');
  assert.deepEqual([state.table.length, state.turn], [3, 1]);
  state = play(state, 'check');
  assert.equal(state.turn, 0);
});

test('whoever put in the big part may still raise when all others have only called', () => {
  const state = play(seated(3), 'call', 'call');
  assert.equal(state.turn, 2);
  assert.deepEqual(can(state), { check: true, call: 0, raise: { min: 20, max: 200 } });
  const raised = play(state, 'raise 30');
  assert.deepEqual([raised.turn, can(raised)!.call], [0, 20]);
  assert.equal(play(state, 'check').table.length, 3);
});

test('three cards come onto the table, then one and one more, and the first after the dealer speaks first', () => {
  let state = play(seated(4, { dealer: 1 }), 'call', 'call', 'call', 'check');
  assert.deepEqual(told(state).slice(-1), ['table 3']);
  assert.deepEqual([state.table, state.turn, state.put, can(state)], [parseCards('Ad Kc Qh'), 2, [0, 0, 0, 0], { check: true, call: 0, raise: { min: 10, max: 190 } }]);
  state = play(state, 'fold', 'check', 'check', 'check');
  assert.deepEqual([state.table.length, state.turn], [4, 3], 'seat 2 has folded');
  state = play(state, 'check', 'check', 'check');
  assert.deepEqual([state.table, state.turn], [parseCards('Ad Kc Qh 10s 5s'), 3]);
});

test('after a raise everybody who is still in has to answer again', () => {
  let state = play(seated(4), 'call', 'raise 40', 'fold', 'call');
  assert.deepEqual([state.turn, can(state)!.call], [3, 30]);
  state = play(state, 'call');
  assert.deepEqual([state.table.length, sum(state.total)], [3, 125]);
});

// --- How much ---

test('a raise is at least as big as the last one, and at most everything', () => {
  let state = seated(4);
  assert.deepEqual(['raise 19', 'raise 201', 'raise 20.5', 'raise -5', 'raise x'].map((text) => refused(state, 3, text)), new Array(5).fill('bad_amount'));
  state = play(state, 'raise 50');
  assert.deepEqual(can(state), { check: false, call: 50, raise: { min: 90, max: 200 } });
  assert.equal(refused(state, 0, 'raise 89'), 'bad_amount');
  state = play(state, 'raise 90');
  assert.deepEqual(can(state), { check: false, call: 85, raise: { min: 130, max: 200 } });
  state = play(state, 'raise 200');
  assert.deepEqual(told(state), ['1 raise 195 all']);
  assert.deepEqual(can(state), { check: false, call: 190, raise: null }, 'there is nothing left to raise with');
});

test('what is not possible is refused, and only whoever is on may move', () => {
  const state = seated(4);
  assert.equal(refused(state, 3, 'check'), 'cannot_check');
  assert.equal(refused(state, 0, 'fold'), 'not_your_turn');
  const later = play(state, 'call', 'call', 'call');
  assert.equal(refused(later, 2, 'call'), 'nothing_to_call');
  assert.equal(refused(later, 2, 'fold'), 'accepted');
});

test('raising by less is possible only with everything, and whoever has answered may then not raise again', () => {
  const start = seated(4, { points: [70, 90, 200, 200] });
  let state = play(start, 'raise 50');
  assert.deepEqual(can(state), { check: false, call: 50, raise: { min: 70, max: 70 } });
  state = play(state, 'raise 70', 'fold');
  assert.deepEqual(can(state), { check: false, call: 60, raise: { min: 110, max: 200 } }, 'seat 2 has not answered yet, and a full raise is still 40');
  state = play(state, 'call');
  assert.deepEqual([state.turn, can(state)], [3, { check: false, call: 20, raise: null }]);
  assert.equal(refused(state, 3, 'raise 110'), 'cannot_raise');
  // Two small raises that come to a full one together do count.
  const twice = play(start, 'raise 50', 'raise 70', 'raise 90', 'call');
  assert.deepEqual([twice.turn, can(twice)], [3, { check: false, call: 40, raise: { min: 130, max: 200 } }]);
});

test('nobody can raise when all others have put in everything', () => {
  const state = play(seated(3, { points: [50, 60, 200] }), 'raise 50', 'raise 60');
  assert.deepEqual([state.turn, can(state)], [2, { check: false, call: 50, raise: null }]);
});

test('with fewer points than are due, everything is due', () => {
  const small = dealt(ANY.slice(0, 3), 'Ad Kc Qh 10s 5s', { points: [200, 3, 200] });
  assert.deepEqual(told(small), ['deal 120', '1 small 3 all', '2 big 10']);
  const short = dealt(ANY.slice(0, 2), 'Ad Kc Qh 10s 5s', { points: [200, 8] });
  assert.deepEqual(told(short), ['deal 10', '0 small 5', '1 big 8 all']);
  assert.deepEqual(can(short), { check: false, call: 3, raise: null }, 'more than the other has cannot be won');
  // With three players the others still have to match the full ten.
  assert.equal(can(dealt(ANY.slice(0, 3), '', { points: [200, 200, 8] }))!.call, 10);
});

test('if what is due leaves nobody a choice, the hand is played out at once', () => {
  const state = dealt(['Ad Ac', '7h 2c'], 'Kd 9c 8h 4s 3d', { points: [396, 4] });
  assert.deepEqual(told(state), [
    'deal 10', '0 small 5', '1 big 4 all', '0 back 1',
    '1 show', '0 show',
    'table 3', 'table 1', 'table 1',
    '1 has high 13 9 8 7 4', '0 has pair 14 13 9 8',
    'pot 0: 0 gets 8 best',
    '1 out', 'over',
  ]);
  assert.deepEqual(result(state), { places: [0, 1], points: [400, 0] });
});

// --- Who wins what ---

test('whoever is left when all others have folded wins and shows nothing', () => {
  const state = play(seated(4), 'raise 40', 'fold', 'fold', 'fold');
  assert.deepEqual(told(state), ['2 fold', '3 back 30', 'pot 0: 3 gets 25 folded']);
  assert.deepEqual(state.points, [200, 195, 190, 215]);
  assert.deepEqual([state.last!.shown, state.last!.table, state.last!.changes], [[], [], [0, -5, -10, 15]]);
});

const RIVER = ['call', 'call', 'check', 'check', 'check', 'check', 'check', 'check', 'check'];
const BOARD = 'Ah 8s 3c 2d Jd';

test('at the end the last to raise shows first, and the others only if they are not beaten', () => {
  const start = play(dealt(['Ad Kc', '7h 7s', '10d 9c'], BOARD), ...RIVER);
  assert.deepEqual(told(play(start, 'raise 20', 'fold', 'call')), ['0 call 20', '1 show', '1 has pair 7 14 11 8', '0 show', '0 has pair 14 13 11 8', 'pot 0: 0 gets 70 best']);
  const other = play(start, 'check', 'check', 'raise 20', 'call', 'fold');
  assert.deepEqual(told(other), ['2 fold', '0 show', '0 has pair 14 13 11 8', '1 hide', 'pot 0: 0 gets 70 best']);
  assert.deepEqual(other.last!.shown.map(({ seat, cards }) => [seat, cards]), [[0, parseCards('Ad Kc')]]);
  assert.deepEqual(other.points, [240, 170, 190]);
});

test('if nobody raised in the last round, the first after the dealer shows first', () => {
  const state = play(dealt(['10d 9c', '7h 7s', 'Ad Kc'], BOARD), ...RIVER, 'check', 'check', 'check');
  assert.deepEqual(told(state).slice(1), ['1 show', '1 has pair 7 14 11 8', '2 show', '2 has pair 14 13 11 8', '0 hide', 'pot 0: 2 gets 30 best']);
  // Whoever raised earlier in the hand does not have to begin.
  const earlier = play(dealt(['10d 9c', '7h 7s', 'Ad Kc'], BOARD), 'raise 20', 'call', 'call', ...new Array(9).fill('check'));
  assert.deepEqual(told(earlier).slice(1, 3), ['1 show', '1 has pair 7 14 11 8']);
});

test('equal hands share, and an odd point goes to the first of them after the dealer', () => {
  const state = play(dealt(['Ad Kc', '5h 4s', 'Ah Ks'], 'Qd 9c 7s 4h 2d'), 'call', 'fold', 'check', ...new Array(6).fill('check'));
  assert.deepEqual(told(state).slice(-3), ['pot 0: 2 gets 12 shared', 'pot 0: 0 gets 12 shared', 'pot 0: 2 gets 1 odd']);
  assert.deepEqual(state.points, [202, 195, 203]);
  assert.deepEqual(state.last!.pots, [{ points: 25, seats: [2, 0], winners: [2, 0] }]);
});

test('a hand that lies on the table belongs to everybody', () => {
  const state = play(dealt(['2d 7c', '3d 8c', '4d 9c'], '10h Jh Qh Kh Ah'), ...RIVER, 'check', 'check', 'check');
  assert.deepEqual(state.points, [200, 200, 200]);
  assert.equal(state.last!.shown.length, 3);
});

test('who has put in everything can win from each of the others only as much, and the rest is a pot of its own', () => {
  const start = dealt(['Ad Ac', 'Kd Kc', 'Qd Qc'], '2h 5s 8h 9s Jd', { points: [50, 120, 200] });
  const state = play(start, 'raise 50', 'raise 120', 'call');
  assert.deepEqual(told(state), [
    '2 call 110',
    '1 show', '2 show', '0 show',
    'table 3', 'table 1', 'table 1',
    '1 has pair 13 11 9 8', '2 has pair 12 11 9 8', '0 has pair 14 11 9 8',
    'pot 1: 1 gets 140 best',
    'pot 0: 0 gets 150 best',
  ]);
  assert.deepEqual(state.points, [150, 140, 80]);
  assert.deepEqual(state.last!.pots, [{ points: 150, seats: [1, 2, 0], winners: [0] }, { points: 140, seats: [1, 2], winners: [1] }]);
});

test('while somebody has put in everything the others play on for a pot of their own', () => {
  const start = dealt(['2d 7c', 'Ad Ac', 'Kd Kc', '4d 10c'], '3h 5s 8h 9s Jd', { points: [200, 40, 200, 200] });
  let state = play(start, 'raise 30', 'call', 'raise 40', 'call', 'call', 'call');
  assert.deepEqual([state.table.length, state.turn], [3, 2], 'seat 1 is not asked any more');
  assert.ok(!state.happened.some((event) => event.type === 'show'), 'nobody shows while there is something to decide');
  state = play(state, 'raise 50', 'call', 'fold', 'check', 'check');
  assert.deepEqual(view(state, 0).pots, [{ points: 160, seats: [1, 2, 3] }, { points: 100, seats: [2, 3] }]);
  assert.deepEqual(view(state, 0).status, ['folded', 'all', 'in', 'in']);
  state = play(state, 'raise 60', 'fold');
  assert.deepEqual(told(state), [
    '3 fold', '2 back 60',
    '1 show', '2 show', '1 has pair 14 11 9 8', '2 has pair 13 11 9 8',
    'pot 1: 2 gets 100 folded',
    'pot 0: 1 gets 160 best',
  ]);
  assert.deepEqual(state.points, [160, 160, 210, 110]);
});

test('every point goes to the best hand among those who have matched it, whatever is played', () => {
  const bytes = bytesFrom(99);
  const seen = { pots: 0, shared: 0 };
  for (let n = 0; n < 1500; n++) {
    const seats = 2 + (n % 7);
    const points = Array.from({ length: seats }, () => 1 + (bytes() % 120));
    let state = deal({ ...create(START, seats), points }, bytes);
    let before = state;
    const total = new Array<number>(seats).fill(0);
    const note = () => {
      for (const event of state.happened) if (event.type === 'put') total[event.seat]! += event.points;
      for (const event of state.happened) if (event.type === 'back') total[event.seat]! -= event.points;
    };
    note();
    for (let steps = 0; !state.last; steps++) {
      assert.ok(steps < 300, 'a hand ends');
      const { check, raise } = can(state)!;
      const dice = bytes() % 10;
      before = state;
      if (raise && dice < 4) state = play(state, `raise ${dice < 2 ? raise.max : raise.min + (bytes() % (raise.max - raise.min + 1))}`);
      else state = play(state, dice < 5 ? 'fold' : check ? 'check' : 'call');
      note();
    }
    const table = [...before.table, ...before.pack].slice(0, 5);
    const folded = before.folded.map((gone, seat) => gone || state.happened.some((event) => event.type === 'fold' && event.seat === seat));
    const worth = before.hands.map((hand, seat) => (folded[seat] ? -1 : strength([...hand, ...table])));
    // Point by point: the seats that have put in so much, and the best of them. That is slow, but there is nothing to get wrong.
    const due = new Array<number>(seats).fill(0);
    for (let level = 1; level <= Math.max(...total); level++) {
      const matched = total.flatMap((put, seat) => (put >= level ? [seat] : []));
      const alone = folded.filter((gone) => !gone).length === 1;
      const best = Math.max(...matched.map((seat) => worth[seat]!));
      const winners = matched.filter((seat) => (alone ? !folded[seat] : worth[seat] === best));
      for (const seat of winners) due[seat]! += matched.length / winners.length;
      if (winners.length > 1) seen.shared++;
    }
    const pots = state.last.pots.length;
    seen.pots = Math.max(seen.pots, pots);
    for (const [seat, held] of state.points.entries()) {
      const right = points[seat]! - total[seat]! + due[seat]!;
      // A pot that cannot be shared evenly makes a difference of less than one point.
      assert.ok(Math.abs(held - right) < pots + 0.001, `hand ${n}, seat ${seat}: ${held}, not ${right}`);
    }
    assert.equal(allPoints(state), sum(points));
  }
  assert.ok(seen.pots >= 5 && seen.shared > 20, JSON.stringify(seen));
});

// --- A session ---

/** Everybody folds, so that a hand is over quickly and only what was due changes hands. */
const foldAll = (state: PokerState) => {
  let now = state;
  for (let steps = 0; now.phase === 'play' && steps < 8; steps++) now = play(now, 'fold');
  assert.notEqual(now.phase, 'play', 'a hand ends');
  return now;
};
const next = (state: PokerState) => deal(state, bytesFrom(state.seq));

test('what is due doubles after every full turn of the table, or after four hands', () => {
  const smalls = (seats: number) => {
    const seen: number[] = [];
    let state = create(START, seats);
    for (; !result(state) && seen.length < 12; state = foldAll(state)) {
      state = next(state);
      seen.push(state.small);
    }
    return seen.join(' ');
  };
  assert.equal(smalls(2), '5 5 10 10 20 20 40 40 80 80');
  assert.equal(smalls(3), '5 5 5 10 10 10 20 20 20 40');
  assert.equal(smalls(4), '5 5 5 5 10 10 10 10 20 20');
  for (const seats of [5, 6, 7, 8]) assert.equal(smalls(seats), '5 5 5 5 10 10 10 10');
});

test('with fewer players left, the table has gone round sooner', () => {
  const twice = foldAll(next(foldAll(next(create(START, 4)))));
  assert.equal(next(twice).small, 5);
  const gone = { round: 2, had: 200 };
  assert.equal(next({ ...twice, points: [400, 0, 0, 400], out: [null, gone, gone, null] }).small, 10);
});

test('when it doubles everybody is told', () => {
  let state = foldAll(next(foldAll(next(create(START, 2)))));
  state = next(state);
  assert.deepEqual([told(state)[0], view(state, 0).small, view(state, 0).big], ['double 10 20', 10, 20]);
});

test('the deal goes round, and whoever has nothing left gets no cards', () => {
  let state = foldAll(seated(5));
  assert.equal(state.phase, 'deal');
  state = next(state);
  assert.deepEqual([state.dealer, told(state).slice(0, 3)], [1, ['deal 23401', '2 small 5', '3 big 10']]);
  state = next({ ...foldAll(state), points: [200, 400, 0, 200, 200], out: [null, null, { round: 2, had: 200 }, null, null] });
  assert.deepEqual([state.hands[2], view(state, 2).can, view(state, 2).hand, view(state, 2).status[2]], [[], null, [], 'out']);
  assert.deepEqual(state.happened[0], { type: 'deal', round: 3, dealer: 2, to: [3, 4, 0, 1], cards: 2 });
});

/** Four players after a first hand in which seat 0 dealt, seat 1 put in the small part and seat 2 the big one. This seat has lost everything in it. */
const without = (gone: number): PokerState => {
  const points = [200, 200, 200, 200].map((held, seat) => (seat === gone ? 0 : held + (seat === 3 ? 200 : 0)));
  return { ...foldAll(seated(4)), points, out: points.map((held) => (held ? null : { round: 1, had: 200 })) };
};
/** The next hands, everybody folding: who deals, and who puts in what. */
const hands = (state: PokerState, count: number): string[][] =>
  Array.from({ length: count }, () => {
    state = next(state);
    const start = [`dealer ${state.dealer}`, ...told(state).filter((line) => / (small|big) /.test(line))];
    state = foldAll(state);
    return start;
  });

test('when whoever put in the big part runs out, the next player puts it in all the same, and for once nobody puts in the small part', () => {
  // Otherwise seat 3, who was next, would deal and never put in the big part in this turn of the table.
  assert.deepEqual(hands(without(2), 3), [
    ['dealer 1', '3 big 10'],
    ['dealer 2', '3 small 5', '0 big 10'],
    // The three who are left have all dealt once, so from here on twice as much is due.
    ['dealer 3', '0 small 10', '1 big 20'],
  ]);
});

test('when whoever put in the small part runs out, the deal stays before their empty seat for a hand', () => {
  assert.deepEqual(hands(without(1), 3), [
    ['dealer 1', '2 small 5', '3 big 10'],
    ['dealer 2', '3 small 5', '0 big 10'],
    ['dealer 3', '0 small 10', '2 big 20'],
  ]);
});

test('when the dealer or somebody further on runs out, nothing changes for the others', () => {
  assert.deepEqual(hands(without(0), 2), [
    ['dealer 1', '2 small 5', '3 big 10'],
    ['dealer 2', '3 small 5', '1 big 10'],
  ]);
  assert.deepEqual(hands(without(3), 2), [
    ['dealer 1', '2 small 5', '0 big 10'],
    ['dealer 2', '0 small 5', '1 big 10'],
  ]);
});

test('the big part moves on by one player every hand, whoever runs out: nobody is passed over, and nobody puts it in twice in a row', () => {
  for (let seats = 3; seats <= 8; seats++) {
    let before: { big: number; held: number[] } | null = null;
    let deals = 0;
    playOut(poker, {
      seats,
      sessions: 12,
      seed: seats * 31,
      after(state) {
        const [first] = state.happened;
        if (first?.type !== 'deal' && first?.type !== 'double') return;
        const big = state.happened.find((event) => event.type === 'put' && event.why === 'big');
        assert.ok(big?.type === 'put');
        if (state.round === 1) before = null;
        if (before) {
          const due = Array.from({ length: seats }, (_, i) => (before!.big + 1 + i) % seats).find((seat) => state.had[seat]! > 0);
          assert.equal(big.seat, due, `${seats} seats, hand ${state.round}: after seat ${before.big}, with ${state.had} points`);
          deals++;
        }
        before = { big: big.seat, held: [...state.had] };
      },
    });
    assert.ok(deals > 40, `${deals} deals`);
  }
});

test('when three become two, nobody has to put in the big part twice in a row', () => {
  // Seat 0 deals, seat 1 puts in the small part, seat 2 the big one. Then one of them has nothing left.
  const after = (gone: number) => {
    const points = [250, 250, 250];
    points[gone] = 0;
    const out = points.map((held) => (held ? null : { round: 1, had: 1 }));
    const state = next({ ...foldAll(seated(3)), points, out });
    return told(state).slice(1, 3);
  };
  assert.deepEqual(after(0), ['2 small 5', '1 big 10']);
  assert.deepEqual(after(1), ['2 small 5', '0 big 10']);
  assert.deepEqual(after(2), ['1 small 5', '0 big 10']);
});

test('who has nothing left is out, and placed by when that was', () => {
  // Seat 3 loses everything to seat 0 in the first hand, seats 1 and 2 in the second.
  let state = play(dealt(['Ad Ac', '2h 7s', '3h 8s', 'Kd Kc'], '4h 5s 9h 10s Jd', { points: [200, 200, 200, 200] }), 'raise 200', 'call', 'fold', 'fold');
  assert.deepEqual([state.points, told(state).at(-1), state.phase], [[415, 195, 190, 0], '3 out', 'deal']);
  state = play(dealt(['Ad Ac', 'Kd Kc', 'Qd Qc', ''], '4h 5s 9h 10s 2d', { from: state, dealer: 1 }), 'raise 195', 'call', 'call');
  assert.deepEqual(told(state).slice(-3), ['1 out', '2 out', 'over']);
  // Of two in the same hand, whoever had more before it comes first.
  assert.deepEqual(result(state), { places: [0, 1, 2, 3], points: [800, 0, 0, 0] });
  assert.deepEqual([needsDeal(state), waitingFor(state), poker.turnOf(state), refused(state, 0, 'check')], [false, [], null, 'game_over']);
});

test('equal points share a place, and so do two who had as much when they ran out together', () => {
  const over = { ...create(START, 5), phase: 'over' as const, points: [500, 0, 500, 0, 0], out: [null, { round: 3, had: 80 }, null, { round: 3, had: 80 }, { round: 4, had: 10 }] };
  assert.deepEqual(result(over)!.places, [0, 3, 0, 3, 2]);
});

test('a session has ten hands with up to four players, and eight with more', () => {
  for (const [seats, hands] of [[2, 10], [4, 10], [5, 8], [8, 8]] as const) {
    let state = create(START, seats);
    let dealtHands = 0;
    for (; !result(state) && dealtHands < 12; dealtHands++) state = foldAll(next(state));
    assert.deepEqual([dealtHands, state.round, state.rounds, state.happened.at(-1)], [hands, hands, hands, { type: 'over' }]);
    assert.throws(() => next(state));
  }
});

// --- What a seat may know ---

/** The same table with every card that this seat cannot see exchanged for another one it cannot see. */
function mixed(state: PokerState, seat: number, bytes: () => number): PokerState {
  const hidden = shuffled([...state.pack, ...state.hands.filter((_, other) => other !== seat).flat()], bytes);
  return { ...state, hands: state.hands.map((hand, other) => (other === seat ? hand : hidden.splice(0, hand.length))), pack: hidden };
}

test('what a seat sees, may do and does never depends on cards it cannot see', () => {
  const bytes = bytesFrom(7);
  const other = bytesFrom(8);
  let checked = 0;
  for (const seats of [2, 3, 6]) {
    playOut(poker, {
      seats,
      sessions: 3,
      seed: seats,
      after(state) {
        for (let seat = 0; seat < seats; seat++) {
          const changed = mixed(state, seat, other);
          assert.deepEqual(view(changed, seat), view(state, seat));
          assert.deepEqual([waitingFor(changed), poker.turnOf(changed)], [waitingFor(state), poker.turnOf(state)]);
          for (const move of [{ t: 'raise', to: 7 }, { t: 'raise', to: 100_000 }, { t: 'check' }, { t: 'call' }] as PokerMove[]) {
            const [one, two] = [apply(state, seat, move), apply(changed, seat, move)];
            if (!one.ok) assert.deepEqual(two, one);
          }
          if (!waitingFor(state).includes(seat)) continue;
          const luck = bytes() / 256;
          assert.deepEqual(poker.bot(changed, seat, () => luck), poker.bot(state, seat, () => luck));
          assert.deepEqual(poker.auto(changed, seat), poker.auto(state, seat));
          checked++;
        }
      },
    });
  }
  assert.ok(checked > 200, `${checked}`);
});

/** All that seat 0 is told in a hand with these cards and moves. */
function heard(hands: string[], table: string, moves: string[]): unknown[] {
  let state = dealt(hands, table);
  const all: unknown[] = [[view(state, 0), state.happened]];
  for (const move of moves) {
    state = play(state, move);
    all.push([view(state, 0), state.happened]);
  }
  return all;
}

test('two hands that differ only in cards that are never turned up look the same to everybody else', () => {
  const table = '4h 5s 9h 10s Jd';
  // Seats 1 and 2 fold on the way, and seat 3 loses without showing.
  const moves = ['call', 'call', 'fold', 'check', 'raise 20', 'call', 'call', 'fold', 'check', 'check', 'check', 'raise 30', 'call'];
  const hands = ['Ad Ac', '2h 7s', '3h 8s', 'Kd Kc'];
  assert.deepEqual(play(dealt(hands, table), ...moves).happened.map(({ type }) => type), ['put', 'show', 'rank', 'hide', 'pay']);
  assert.deepEqual(heard(hands, table, moves), heard(['Ad Ac', 'Ks Kh', 'Qs Qh', '2c 2s'], table, moves));
  // Seat 3 raises, and wins because everybody folds. With what, nobody finds out.
  const bold = ['raise 60', 'fold', 'fold', 'fold'];
  assert.deepEqual(heard(hands, '', bold), heard(['Ad Ac', '2h 7s', '3h 8s', '2c 7d'], '', bold));
});

test('a view has everything a table shows, and of the cards only your own', () => {
  const state = play(seated(3), 'call', 'raise 30');
  assert.deepEqual(view(state, 0), {
    options: START,
    yourSeat: 0,
    phase: 'play',
    round: 1,
    rounds: 10,
    dealer: 0,
    small: 5,
    big: 10,
    points: [190, 170, 190],
    put: [10, 30, 10],
    pot: 50,
    pots: [],
    status: ['in', 'in', 'in'],
    out: [null, null, null],
    table: [],
    hand: parseCards('2d 7c'),
    turn: 2,
    can: null,
    last: null,
    seq: 3,
  });
});

test('between hands your own cards and the last outcome stay in sight', () => {
  const state = play(seated(3), 'fold', 'fold');
  const seen = view(state, 0);
  assert.deepEqual([seen.phase, seen.round, seen.hand, seen.can, seen.turn], ['deal', 2, parseCards('2d 7c'), null, null]);
  assert.deepEqual(seen.last, { round: 1, dealer: 0, table: [], shown: [], pots: [{ points: 10, seats: [2], winners: [2] }], changes: [0, -5, 5], out: [] });
});

// --- What the server asks of every game ---

test('it is for two to eight players', () => {
  assert.deepEqual(poker.seats, { min: 2, max: 8, fillTo: 5 });
  for (const seats of [1, 9]) assert.throws(() => create(START, seats));
});

test('bots play it out with any number of seats, and no point is ever lost or made', () => {
  for (let seats = 2; seats <= 8; seats++) {
    let known: number[] = [];
    const ends = playOut(poker, {
      seats,
      sessions: 6,
      seed: 10 + seats,
      after(state) {
        assert.equal(allPoints(state), 200 * seats);
        assert.ok(state.points.every((held) => Number.isInteger(held) && held >= 0));
        if (state.seq === 1) known = new Array<number>(seats).fill(200);
        for (const event of state.happened) {
          if (event.type === 'put') known[event.seat]! -= event.points;
          if (event.type === 'back') known[event.seat]! += event.points;
          if (event.type === 'pay') known[event.to]! += event.points;
        }
        assert.deepEqual(known, state.points, 'everybody has been told where every point went');
        const cards: Card[] = [...state.hands.flat(), ...state.table, ...state.pack];
        assert.equal(new Set(cards).size, cards.length);
        if (state.phase !== 'play') assert.equal(sum(state.total), 0);
      },
    });
    for (const state of ends) assert.ok(state.round === state.rounds || state.points.filter((held) => held > 0).length === 1);
  }
});

test('options and moves that make no sense are not taken', () => {
  assert.deepEqual([poker.readOptions(undefined), poker.readOptions({ seconds: '15' }), poker.readOptions({ seconds: 30 })], [{ seconds: 20 }, { seconds: 20 }, { seconds: 30 }]);
  assert.deepEqual([poker.readMove({ t: 'raise', to: 40, all: true }), poker.readMove({ t: 'call', to: 3 })], [{ t: 'raise', to: 40 }, { t: 'call' }]);
  for (const raw of [{ t: 'raise' }, { t: 'raise', to: '40' }, { t: 'win' }, 'fold', null]) assert.equal(poker.readMove(raw), null);
});

test('who runs out of time checks if that is free, and folds if not', () => {
  const state = seated(3);
  assert.deepEqual(poker.auto(state, 0), { t: 'fold' });
  assert.deepEqual(poker.auto(play(state, 'call', 'call'), 2), { t: 'check' });
});

test('there is time to decide, and to look at the end of a hand, but no wait before the first', () => {
  const state = seated(2);
  assert.deepEqual([poker.seconds(state, 0), poker.pause(create(START, 2)), poker.pause(play(state, 'fold'))], [20, 0, 6]);
});
