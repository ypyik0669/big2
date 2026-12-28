import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../engine/cards.ts';
import * as banluck from './banluck/banluck.ts';
import * as fishprawn from './fishprawn/fishprawn.ts';
import type { GameId } from './game.ts';
import { GAMES } from './index.ts';
import * as niuniu from './niuniu/niuniu.ts';
import * as pokdeng from './pokdeng/pokdeng.ts';
import * as sangong from './sangong/sangong.ts';
import { slamsIn } from './slams.ts';
import * as thirteen from './thirteen/thirteen.ts';

/** The same every time. */
function dice(seed: number): () => number {
  let at = seed;
  return () => (at = (at * 48271) % 2147483647) / 2147483647;
}
/** Everything that happens in so many sessions between bots, update by update. `round` counts the deals. */
function* sessions(id: GameId, n: number, seats = GAMES[id]!.seats.max) {
  const game = GAMES[id]!;
  const random = dice(id.length * 7919 + seats);
  const options = game.readOptions({});
  let round = 0;
  for (let session = 0; session < n; session++) {
    let state = game.create(options, seats);
    while (!game.result(state)) {
      if (game.needsDeal(state)) {
        round++;
        state = game.deal(state, () => Math.floor(random() * 256));
      } else {
        const [seat] = game.waitingFor(state);
        const done = game.apply(state, seat!, game.bot(state, seat!, random));
        assert.ok(done.ok);
        state = done.state;
      }
      yield { session, round, state, happened: state.happened as readonly { type: string }[] };
    }
  }
}

for (const id of Object.keys(GAMES) as GameId[]) {
  test(`${id}: somebody slams the table in most sessions, and nobody all the time`, () => {
    const SESSIONS = 14;
    const bySession = new Array<number>(SESSIONS).fill(0);
    let updates = 0;
    let loud = 0;
    for (const { session, happened } of sessions(id, SESSIONS)) {
      const slams = slamsIn(id, happened);
      updates++;
      if (slams.length > 0) loud++;
      bySession[session]! += slams.length;
      for (const { at, seat } of slams) {
        assert.ok(at >= 0 && at < happened.length, 'it belongs to something that has happened');
        assert.ok(Number.isInteger(seat) && seat >= 0 && seat < GAMES[id]!.seats.max, 'and to somebody at the table');
      }
      assert.ok(slams.length <= 3, `${slams.length} at once`);
      assert.deepEqual(slams.map(({ at }) => at), [...slams.map(({ at }) => at)].sort((a, b) => a - b), 'in order');
    }
    const quiet = bySession.filter((n) => n === 0).length;
    assert.ok(quiet <= SESSIONS / 2, `${quiet} of ${SESSIONS} sessions went by without one`);
    assert.ok(loud / updates < 0.4, `${loud} of ${updates} updates have one`);
  });
}

/**
 * Where a round takes seconds, a slam in most of them is only noise. (At 射龙门, 抽乌龟 and mahjong it belongs to a goal
 * or to the end of a round, which the table shows whatever is found here.)
 */
const QUICK: [GameId, number][] = [['banluck', 60], ['pokdeng', 80], ['niuniu', 80], ['sangong', 80], ['thirteen', 60], ['fishprawn', 80], ['poker', 30]];
for (const [id, n] of QUICK) {
  test(`${id}: a slam is for now and then: in at most about a third of the rounds at the usual table, and in fewer than half at a full one`, () => {
    const { fillTo, max } = GAMES[id]!.seats;
    const rate = (seats: number): number => {
      const loud = new Set<number>();
      let rounds = 0;
      for (const { round, happened } of sessions(id, n, seats)) {
        rounds = round;
        if (slamsIn(id, happened).length > 0) loud.add(round);
      }
      return loud.size / rounds;
    };
    const usual = rate(fillTo);
    assert.ok(usual >= 0.12 && usual <= 0.36, `${Math.round(usual * 100)}% of the rounds with ${fillTo}`);
    if (max > fillTo) assert.ok(rate(max) < 0.5, `${Math.round(rate(max) * 100)}% of the rounds with ${max}`);
  });
}

test('what the server and the pages do not know of has no slam', () => {
  assert.deepEqual(slamsIn('gate', [{ type: 'something new' }]), []);
  assert.deepEqual(slamsIn('big2', [{ type: 'play' }]), []);
  // Nor does anything that looks like what they know and is not, in any game.
  const odd = [{ type: 'show' }, { type: 'show', seat: 1 }, { type: 'pay', to: 1 }, { type: 'row' }, { type: 'special', seat: 0 }, { type: 'points' }, { type: 'end' }, { type: 'deal', cards: 13 }];
  for (const id of Object.keys(GAMES) as GameId[]) assert.deepEqual(slamsIn(id, odd), [], id);
});

// --- Who it is, with the cards laid out by hand ---

/** A pack with these cards on top, in this order. */
function pack(front: string): Card[] {
  const first = parseCards(front);
  assert.equal(new Set(first).size, first.length, 'no card twice');
  return [...first, ...fullDeck().filter((card) => !first.includes(card))];
}
const done = <S>(outcome: { ok: true; state: S } | { ok: false; error: string }): S => {
  assert.ok(outcome.ok, outcome.ok ? '' : outcome.error);
  return outcome.state;
};
/** Who slams over what has just happened, and over which of it. */
function slam(game: GameId, { happened }: { happened: readonly { type: string; seat?: number }[] }) {
  const found = slamsIn(game, happened);
  assert.ok(found.length <= 1);
  return found[0] ? { seat: found[0].seat, over: happened[found[0].at]!.type, of: happened[found[0].at]!.seat } : null;
}
const NOBODY = null;

/** 21点 with seat 0 as banker: the cards of seat 1, of seat 2 and of the banker, then those that will be taken. Nobody runs. */
function banluckDealt(front: string): banluck.BanluckState {
  const dealt = banluck.deal(banluck.create({}, 3), () => 0, pack(front));
  return [0, 1, 2].reduce((state, seat) => (banluck.waitingFor(state).includes(seat) ? done(banluck.apply(state, seat, { t: 'stay' })) : state), dealt);
}

test('21点: five cards that are not over 21 slam the table, when the fifth is turned up', () => {
  let state = banluckDealt('2d 3c  Kd 9c  10h 8h  4h 5s 6d');
  for (let i = 0; i < 3; i++) state = done(banluck.apply(state, 1, { t: 'draw' }));
  const shown = state.happened.flatMap((event) => (event.type === 'show' ? [[event.seat, event.cards.length, event.special]] : []));
  assert.deepEqual(shown, [[1, 4, null], [1, 5, 'dragon']], 'the hand is shown again as what it has become');
  assert.deepEqual(slam('banluck', state), { seat: 1, over: 'show', of: 1 });
  assert.equal(state.happened[slamsIn('banluck', state.happened)[0]!.at], state.happened.findLast((event) => event.type === 'show'));
});

test('21点: so do the five cards of a banker', () => {
  let state = banluckDealt('Kd 9c  10h 8h  2d 3c  4h 5s 6d');
  state = done(banluck.apply(state, 1, { t: 'stand' }));
  state = done(banluck.apply(state, 2, { t: 'stand' }));
  for (let i = 0; i < 3; i++) state = done(banluck.apply(state, 0, { t: 'draw' }));
  assert.deepEqual(state.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.why]] : [])), [[1, 0, 'dragon'], [2, 0, 'dragon']]);
  assert.deepEqual(slam('banluck', state), { seat: 0, over: 'show', of: 0 });
});

test('21点: a hand with a name slams only if it has won with it', () => {
  // Two aces against the banker's ban luck: the aces are paid, and the banker, who is paid by the third, has lost all the same.
  assert.deepEqual(slam('banluck', banluckDealt('Ah As  9d 8c  Ad Kc')), { seat: 1, over: 'show', of: 1 });
  // Ban luck against ban luck is even. The banker is paid by the third player and slams.
  assert.deepEqual(slam('banluck', banluckDealt('Ah Qs  9d 8c  Ad Kc')), { seat: 0, over: 'show', of: 0 });
  // Ban luck all round: nobody has won anything.
  const even = banluckDealt('Ah Qs  As Jc  Ad Kc');
  assert.deepEqual(even.happened.filter(({ type }) => type === 'pay'), []);
  assert.equal(slam('banluck', even), NOBODY);
});

/** 89点 with seat 0 as banker: the cards of seat 1, of seat 2 and of the banker, then those that will be taken. */
const pokdengDealt = (front: string): pokdeng.PokdengState => pokdeng.deal(pokdeng.create({}, 3), () => 0, pack(front));

test('89点: of an eight and a nine it is the nine that slams, and only if it counts more than once', () => {
  // The banker's eight is paid by seat 2 and pays the nine of one suit.
  assert.deepEqual(slam('pokdeng', pokdengDealt('9d 10d  2c 5h  Ks 8h')), { seat: 1, over: 'show', of: 1 });
  // A nine of two suits is seen in every other round.
  const plain = pokdengDealt('9d 10c  2c 5h  Ks 6h');
  assert.deepEqual(plain.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.points]] : [])), [[0, 1, 10]]);
  assert.equal(slam('pokdeng', plain), NOBODY);
});

test('89点: a banker who is paid by one and pays another keeps quiet', () => {
  const state = pokdengDealt('9h Kc  2c 3h  4d 4c');
  assert.deepEqual(state.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.points]] : [])), [[0, 1, 10], [2, 0, 20]]);
  assert.equal(slam('pokdeng', state), NOBODY);
});

test('89点: three alike that a banker makes with the third card slam, and not the hand that loses to them', () => {
  for (const [front, moves, paid] of [
    ['6c Jd  3c 4h  2s 2d  Kc 2h', ['draw', 'stand'], [[2, 0, 50, 'alike']]],
    // Seat 2 has made a run, which is paid three times over against anything less.
    ['6c Jd  3c 4h  2s 2d  Kc 5d 2h', ['draw', 'draw'], [[2, 0, 50, 'alike']]],
  ] as const) {
    let state = pokdengDealt(front);
    moves.forEach((t, i) => (state = done(pokdeng.apply(state, i + 1, { t }))));
    state = done(pokdeng.apply(state, 0, { t: 'open', seat: 1 }));
    assert.equal(slam('pokdeng', state), NOBODY, 'a pair of twos that loses to six');
    state = done(pokdeng.apply(state, 0, { t: 'draw' }));
    assert.deepEqual(state.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.points, event.why]] : [])), paid);
    assert.deepEqual(state.happened.flatMap((event) => (event.type === 'show' && event.seat === 0 ? [event.kind] : [])), ['alike'], 'the banker is shown again, with three cards');
    assert.deepEqual(slam('pokdeng', state), { seat: 0, over: 'show', of: 0 });
  }
});

/** 牛牛: five cards for each seat, and everybody finds the best that can be made of them. */
function niuniuShown(...hands: string[]): niuniu.NiuniuState {
  let state = niuniu.deal(niuniu.create({ swap: true, specials: true }, hands.length), () => 0, pack(hands.join(' ')));
  hands.forEach((_, seat) => (state = done(niuniu.apply(state, seat, niuniu.auto(state, seat)))));
  return state;
}

test('牛牛: of two pairs the higher one slams', () => {
  const state = niuniuShown('Kd Qc Jh Ad Ac', '10d 10c 10h Ks Kh');
  assert.deepEqual(state.last!.changes, [-2, 2]);
  assert.deepEqual(slam('niuniu', state), { seat: 1, over: 'show', of: 1 });
});

test('牛牛: a small pair is not enough, nor is ten, and a pair of sixes is', () => {
  assert.equal(slam('niuniu', niuniuShown('Kd Qc Jh 5d 5c', 'Kh Qd Js 2d 8c')), NOBODY);
  assert.equal(slam('niuniu', niuniuShown('Kd Qc Jh 4d 6c', 'Kh Qd Js 2d 7c')), NOBODY);
  assert.deepEqual(slam('niuniu', niuniuShown('Kd Qc Jh 6d 6c', 'Kh Qd Js 2d 8c')), { seat: 0, over: 'show', of: 0 });
  // A three counts as a six where that helps.
  assert.deepEqual(slam('niuniu', niuniuShown('Kh Qd Js 2d 8c', 'Kd Qc Jh 3d 3c')), { seat: 1, over: 'show', of: 1 });
});

test('牛牛: of two equal hands now one slams and now the other, not always the lower seat', () => {
  const picked = new Set<number>();
  for (const third of ['Ks Qh 2h 5h 9s', 'Ks Qh 2h 5h 9d', 'Kc Qh 2h 5h 9s', 'Kc Qs 2s 5s 9d']) {
    const state = niuniuShown('Kd Qc Jh 9c 9h', '10d 10c 10h 8d 8c', third);
    assert.equal(niuniu.compare(state.last!.hands[0]!.rank, state.last!.hands[1]!.rank) > 0, true);
    const equal = niuniuShown('Kd Qc Jh 8s 8h', '10d 10c 10h 8d 8c', third);
    assert.equal(niuniu.compare(equal.last!.hands[0]!.rank, equal.last!.hands[1]!.rank), 0);
    picked.add(slam('niuniu', equal)!.seat);
  }
  assert.deepEqual([...picked].sort(), [0, 1]);
});

/** 三公: three cards for each seat, the last of them face down, and what each chooses. */
function sangongShown(hands: string[], choices: sangong.Choice[] = hands.map(() => 1)): sangong.SangongState {
  let state = sangong.deal(sangong.create({}, hands.length), () => 0, pack(hands.join(' ')));
  choices.forEach((times, seat) => (state = done(sangong.apply(state, seat, { t: 'choose', times }))));
  return state;
}

test('三公: of two nines the one with more pictures slams', () => {
  const state = sangongShown(['3d 6d 10d', 'Jc 5s 4s']);
  assert.deepEqual(state.last!.changes, [-2, 2]);
  assert.deepEqual(slam('sangong', state), { seat: 1, over: 'show', of: 1 });
});

test('三公: a nine without a picture is not enough', () => {
  assert.equal(slam('sangong', sangongShown(['3d 6d 10d', '2c 5s Ks'])), NOBODY);
  assert.deepEqual(slam('sangong', sangongShown(['2c 5s Ks', 'Jd Qd Kd'])), { seat: 1, over: 'show', of: 1 });
});

test('三公: of two equal hands the one that counted double has won more, and slams', () => {
  const state = sangongShown(['Jc 5s 4s', 'Jd 5h 4h', '2c 3d Kc'], [1, 2, 1]);
  assert.deepEqual(state.last!.changes, [2, 4, -6]);
  assert.deepEqual(slam('sangong', state), { seat: 1, over: 'show', of: 1 });
});

/** 十三张: what each seat lays, front, middle and back, or all thirteen as a special hand. */
function thirteenShown(...laid: ([string, string, string] | string)[]): thirteen.ThirteenState {
  const hands = laid.map((rows) => (typeof rows === 'string' ? rows : rows.join(' ')));
  let state = thirteen.deal(thirteen.create({ seconds: 75 }, laid.length), () => 0, pack(hands.join(' ')));
  laid.forEach((rows, seat) => {
    const move: thirteen.ThirteenMove = typeof rows === 'string' ? { t: 'special' } : { t: 'arrange', front: parseCards(rows[0]), middle: parseCards(rows[1]), back: parseCards(rows[2]) };
    state = done(thirteen.apply(state, seat, move));
  });
  return state;
}
const rowAt = (state: thirteen.ThirteenState, row: thirteen.Row) => state.happened.findIndex((event) => event.type === 'row' && event.row === row);

test('十三张: four of a kind that lose to a higher four do not slam, the higher ones do', () => {
  const state = thirteenShown(['2d 3c 4h', '5d 5c 7h 8s 9d', 'Qd Qc Qh Qs 6s'], ['2h 3s 4d', '6d 6c 7s 8d 9c', 'Kd Kc Kh Ks 5h']);
  assert.deepEqual(slamsIn('thirteen', state.happened), [{ at: rowAt(state, 'back'), seat: 1 }]);
});

test('十三张: three twos in front that lose to three aces do not slam, and four sevens that win at the back do', () => {
  const state = thirteenShown(['2d 2c 2h', '8d 9c 10h Js Qd', '7d 7c 7h 7s 3s'], ['Ad Ac Ah', '9d 10c Jh Qs Kd', 'Kc Kh Ks 4d 4h']);
  assert.deepEqual(state.last!.won.map(({ row, seat, points }) => [row, seat, points]), [['front', 1, 3], ['middle', 1, 1], ['back', 0, 4]]);
  assert.deepEqual(slamsIn('thirteen', state.happened), [{ at: rowAt(state, 'back'), seat: 0 }]);
});

test('十三张: a full house in the middle wins two points, which is not enough', () => {
  const state = thirteenShown(['2d 3c 4h', '5d 5c 5h 8s 8d', 'Qd Qc Qh 6s 6d'], ['2h 3s 4d', '6c 7s 8c 9c 10d', 'Kd Kc Kh 7c 7d']);
  assert.deepEqual(state.last!.won.map(({ row, seat, points }) => [row, seat, points]), [['middle', 0, 2], ['back', 1, 1]]);
  assert.deepEqual(slamsIn('thirteen', state.happened), []);
});

test('十三张: six pairs that pay a dragon do not slam, the dragon does', () => {
  const state = thirteenShown('2d 2h 3d 3c 4d 4c 5c 5h 6d 6h 7d 7c Ah', 'Ad 2c 3h 4s 5d 6c 7h 8s 9d 10c Jh Qs Kd');
  assert.deepEqual(state.happened.flatMap((event) => (event.type === 'special' ? [[event.seat, event.special]] : [])), [[0, 'sixPairs'], [1, 'dragon']]);
  assert.deepEqual(state.last!.changes, [-13, 13]);
  assert.deepEqual(slam('thirteen', state), { seat: 1, over: 'special', of: 1 });
});

/** 鱼虾蟹 with these dice under the cup: everybody puts three markers down, and the cup is lifted. */
function fishprawnLifted(round: number, dice: string, ...markers: string[]): fishprawn.FishPrawnState {
  const pictures = (text: string) => text.split(' ') as fishprawn.Picture[];
  const options: fishprawn.FishPrawnOptions = { misses: 'cost', seconds: 15 };
  let state = fishprawn.deal({ ...fishprawn.create(options, markers.length), round }, () => 0, pictures(dice));
  markers.forEach((on, seat) => (state = done(fishprawn.apply(state, seat, { t: 'mark', on: pictures(on) }))));
  return done(fishprawn.apply(state, fishprawn.waitingFor(state)[0]!, { t: 'lift' }));
}

test('鱼虾蟹: in the last round, where everything counts double, it takes twice as much', () => {
  const markers = ['fish fish coin', 'crab gourd coin', 'rooster gourd coin'] as const;
  const early = fishprawnLifted(3, 'fish fish crab', ...markers);
  assert.deepEqual(early.last!.changes, [5, -1, -3]);
  assert.deepEqual(slam('fishprawn', early), { seat: 0, over: 'points', of: undefined });
  const last = fishprawnLifted(10, 'fish fish crab', ...markers);
  assert.deepEqual(last.last!.changes, [10, -2, -6]);
  assert.deepEqual(slam('fishprawn', last), { seat: 0, over: 'points', of: undefined });
  // One die for one marker, another for the second: nothing to slam the table over, doubled or not.
  const modest = ['fish crab coin', 'rooster gourd coin', 'rooster gourd coin'] as const;
  assert.deepEqual(fishprawnLifted(10, 'fish fish crab', ...modest).last!.changes, [6, -6, -6]);
  assert.equal(slam('fishprawn', fishprawnLifted(10, 'fish fish crab', ...modest)), NOBODY);
  assert.deepEqual(fishprawnLifted(3, 'fish fish crab', ...modest).last!.changes, [3, -3, -3]);
  assert.equal(slam('fishprawn', fishprawnLifted(3, 'fish fish crab', ...modest)), NOBODY);
});

test('鱼虾蟹: of two who made the same, now one slams and now the other, as the cup goes round', () => {
  const same = ['rooster gourd coin', 'fish fish coin', 'fish fish coin', 'rooster gourd coin'] as const;
  // The cup is with seat 0 in the first round, and with the next one every time.
  assert.deepEqual([1, 2, 3, 4].map((round) => slam('fishprawn', fishprawnLifted(round, 'fish fish crab', ...same))!.seat), [1, 2, 1, 2]);
});

test('poker: to take as much as everybody starts with is worth a slam, and several pots that go to one seat count together', () => {
  const pay = (to: number, points: number, pot: number, why = 'best') => ({ type: 'pay', to, points, pot, why });
  assert.deepEqual(slamsIn('poker', [pay(2, 200, 0)]), [{ at: 0, seat: 2 }]);
  assert.deepEqual(slamsIn('poker', [pay(2, 195, 0)]), []);
  assert.deepEqual(slamsIn('poker', [pay(2, 120, 1), pay(2, 80, 0)]), [{ at: 1, seat: 2 }]);
  assert.deepEqual(slamsIn('poker', [pay(2, 120, 1), pay(1, 80, 0)]), []);
  assert.deepEqual(slamsIn('poker', [pay(1, 210, 1), pay(2, 300, 0)]), [{ at: 1, seat: 2 }]);
  // What nobody contested, or what was shared, is not won with the best hand.
  assert.deepEqual(slamsIn('poker', [pay(2, 300, 0, 'folded')]), []);
  assert.deepEqual(slamsIn('poker', [pay(2, 150, 0, 'shared'), pay(3, 150, 0, 'shared')]), []);
});

test('射龙门: a goal is worth a slam when a lot was risked, not every other turn', () => {
  const shot = (stake: number, outcome = 'goal') => [{ type: 'shot', seat: 2, card: 20, stake, outcome, change: outcome === 'goal' ? stake : -stake }];
  assert.deepEqual(slamsIn('gate', shot(10)), []);
  assert.deepEqual(slamsIn('gate', shot(40)), []);
  assert.deepEqual(slamsIn('gate', shot(50)), [{ at: 0, seat: 2 }]);
  assert.deepEqual(slamsIn('gate', shot(120)), [{ at: 0, seat: 2 }]);
  assert.deepEqual(slamsIn('gate', shot(120, 'post')), []);
});
