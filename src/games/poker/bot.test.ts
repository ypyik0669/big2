import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { bytesFrom } from '../check.ts';
import { strength } from '../pokerhands.ts';
import { choosePokerMove } from './bot.ts';
import { poker } from './index.ts';
import { apply, create, deal, needsDeal, result, view, type PokerMove, type PokerState, type PokerView } from './poker.ts';

/** Repeatable chance, finer than one byte. */
const chanceFrom = (seed: number) => {
  const bytes = bytesFrom(seed);
  return () => (bytes() * 256 + bytes()) / 65536;
};
const moveOf = (text: string): PokerMove => (text.startsWith('raise') ? { t: 'raise', to: Number(text.slice(6)) } : ({ t: text } as PokerMove));
interface Setting {
  seats?: number;
  dealer?: number;
  round?: number;
  points?: number[];
}
/** Seat 0 holds these cards and is on after these moves. What the others hold does not matter, since a bot cannot see it. */
function spot(mine: string, table: string, moves: string, { seats = 2, dealer = 0, round = 1, points }: Setting = {}): PokerView {
  const [own, open] = [parseCards(mine), parseCards(table)];
  const free = fullDeck().filter((card) => !own.includes(card) && !open.includes(card));
  const order = Array.from({ length: seats }, (_, i) => (dealer + 1 + i) % seats);
  const hands = order.map((seat) => (seat === 0 ? own : free.splice(5, 2)));
  const start = create({ seconds: 20 }, seats);
  let state = deal({ ...start, round, points: points ?? start.points }, () => dealer, [...hands.map(([card]) => card!), ...hands.map(([, card]) => card!), ...open, ...free]);
  for (const text of moves.split(', ').filter(Boolean)) {
    const done = apply(state, state.turn, moveOf(text));
    assert.ok(done.ok, `${text}: ${done.ok ? '' : done.error}`);
    state = done.state;
  }
  assert.equal(state.turn, 0);
  return view(state, 0);
}
/** How often it does what, in a hundred. */
function habits(seen: PokerView, tries = 200): Record<PokerMove['t'], number> {
  const random = chanceFrom(17);
  const found = { fold: 0, check: 0, call: 0, raise: 0 };
  for (let n = 0; n < tries; n++) found[choosePokerMove(seen, random).t] += 100 / tries;
  return found;
}

/** Everybody has only called and checked, and seat 0, the dealer of two, has the last word on the last card. */
const QUIET = 'call, check, check, check, check, check, check';

test('it throws bad cards away when it costs something to stay in', () => {
  assert.ok(habits(spot('7d 2c', '', '', { seats: 5, dealer: 2 })).fold > 90);
  assert.ok(habits(spot('7d 6c', 'Kh Qs 9c 3d 2h', 'call, check, check, check, check, check, raise 10')).fold > 90);
});

test('it raises with good cards, before and after the table is laid', () => {
  assert.ok(habits(spot('Ad Ac', '', '', { seats: 5, dealer: 2 })).raise > 95);
  assert.ok(habits(spot('Jd 10c', 'Kh Qs 9c 4d 2h', QUIET)).raise > 95);
});

/** What it raises to, whenever it does. */
function raisesTo(seen: PokerView, tries = 60): number[] {
  const random = chanceFrom(31);
  return Array.from({ length: tries }, () => choosePokerMove(seen, random)).flatMap((move) => (move.t === 'raise' ? [move.to] : []));
}

test('before the flop it mostly just calls: it raises with the best cards, by little, and not with cards that are merely good', () => {
  // The first to speak of five. A queen and a jack win against four others about once in four times, hardly more than their share.
  const good = habits(spot('Qd Jc', '', '', { seats: 5, dealer: 2 }));
  assert.ok(good.raise < 25 && good.call > 60, JSON.stringify(good));
  for (const best of ['Kd Kc', 'Qd Qc']) {
    const seen = spot(best, '', '', { seats: 5, dealer: 2 });
    assert.ok(habits(seen).raise > 80, best);
    // Two big parts, or two and a half: 15 are in the pot.
    assert.ok(raisesTo(seen).every((to) => to === 20 || to === 25), `${best}: ${raisesTo(seen)}`);
  }
});

test('a raise needs better cards the more it costs: tens raise first, only call a raise, and aces raise again', () => {
  const first = habits(spot('10d 10c', '', 'fold, fold', { seats: 5, dealer: 0 }));
  assert.ok(first.raise > 60, JSON.stringify(first));
  const after = habits(spot('10d 10c', '', 'raise 30, fold', { seats: 5, dealer: 0 }));
  assert.ok(after.raise < 10 && after.call > 80, JSON.stringify(after));
  const aces = habits(spot('Ad Ac', '', 'raise 30, fold', { seats: 5, dealer: 0 }));
  assert.ok(aces.raise > 80, JSON.stringify(aces));
});

/** Seat 0, the dealer of two, has 80 points left on the last card, and 240 are in the pot. Nobody has raised since the flop. */
const BIG_POT = 'raise 60, call, check, raise 60, call, check, check, check';
/** How often it raises, and how often with everything. */
function raises(seen: PokerView, tries = 200): { some: number; all: number } {
  const random = chanceFrom(23);
  const found = { some: 0, all: 0 };
  for (let n = 0; n < tries; n++) {
    const move = choosePokerMove(seen, random);
    if (move.t !== 'raise') continue;
    found[move.to === seen.can!.raise!.max ? 'all' : 'some'] += 100 / tries;
  }
  return found;
}

test('it puts in everything only when it is as good as certain', () => {
  // A pair of aces with a seven beside it wins against most cards, and loses to enough of them.
  const likely = raises(spot('Ad 7c', 'Ah 9s 4c 2d 8h', BIG_POT));
  assert.ok(likely.all < 5, JSON.stringify(likely));
  const certain = raises(spot('Jd 10d', 'Qd Kd Ad 4c 2h', BIG_POT));
  assert.ok(certain.all > 95, JSON.stringify(certain));
});

test('the same cards raise where that costs little, and by a part of the pot', () => {
  // The same pair of aces with 20 in the pot and 190 left.
  const cheap = raises(spot('Ad 7c', 'Ah 9s 4c 2d 8h', QUIET));
  assert.ok(cheap.some > 90 && cheap.all === 0, JSON.stringify(cheap));
  for (const seen of [spot('Ad 7c', 'Ah 9s 4c 2d 8h', QUIET), spot('Ad 7c', 'Ah 9s 4c', 'call, check, check')]) {
    const sizes = raisesTo(seen);
    // A third of the pot, which is not less than the big part, or two thirds.
    assert.ok(sizes.length > 50 && sizes.every((to) => to === 10 || to === 15), `${sizes}`);
  }
});

test('it never throws the best possible hand away, however much is asked', () => {
  const { fold } = habits(spot('Jd 10d', 'Qd Kd Ad 4d 2h', 'call, check, check, check, check, check, raise 190'));
  assert.equal(fold, 0);
});

test('with cards that only may become something it looks at the price', () => {
  // Four of a suit, and one more card to come: it gets there about once in five times.
  const cheap = habits(spot('7d 6d', 'Kd Qs 9d 2c', 'raise 40, call, check, check, raise 10'));
  assert.ok(cheap.fold < 10, JSON.stringify(cheap));
  const dear = habits(spot('7d 6d', 'Kd Qs 9d 2c', 'call, check, check, check, raise 190'));
  assert.ok(dear.fold > 90, JSON.stringify(dear));
});

test('cards that are good enough to begin with are not when somebody has raised twice', () => {
  const first = habits(spot('Kd 10c', '', 'fold, fold', { seats: 5, dealer: 0 }));
  assert.ok(first.fold < 10, JSON.stringify(first));
  const later = habits(spot('Kd 10c', '', 'raise 40, raise 120', { seats: 5, dealer: 0 }));
  assert.ok(later.fold > 90, JSON.stringify(later));
});

test('now and then it raises with nothing at all, by little, and less often the more players it would have to get past', () => {
  const { raise, check } = habits(spot('7d 6c', 'Kh Qs 9c 3d 2h', QUIET), 500);
  assert.ok(raise > 2 && raise < 25 && raise + check > 99, `${raise}`);
  const two = spot('7d 6c', 'Kh Qs 9c', 'call, check, check');
  const three = spot('7d 6c', 'Kh Qs 9c', 'call, call, check, check, check', { seats: 3 });
  const [alone, crowded] = [habits(two, 1000).raise, habits(three, 1000).raise];
  assert.ok(alone > 6 && alone < 16, `${alone} against one`);
  assert.ok(crowded > 2 && crowded < 0.75 * alone, `${crowded} against two, ${alone} against one`);
  // The least that may be raised by.
  assert.deepEqual([...new Set([...raisesTo(two, 300), ...raisesTo(three, 300)])], [10]);
  // And never where somebody has raised already.
  assert.equal(habits(spot('7d 6c', 'Kh Qs 9c', 'call, check, raise 10'), 500).raise, 0);
});

test('it does not risk everything on an even chance, unless it is behind and there is nothing to save it for', () => {
  // Whoever puts in everything is taken to hold something from the better half. Against that a king and a queen win every other time.
  const asked = (round: number, points: number[]) => habits(spot('Kd Qc', '', 'raise 200, fold, fold', { seats: 4, dealer: 2, round, points })).call;
  assert.ok(asked(1, [200, 200, 200, 200]) < 20);
  assert.ok(asked(10, [200, 200, 200, 300]) > 80);
});

/** Plays whole sessions, everybody in every seat in turn, and returns what everybody has at the end on average. */
type Player = (seen: PokerView, random: () => number) => PokerMove;
function sessions(players: Player[], count: number, seed: number, watch?: (state: PokerState, move: PokerMove) => void): number[] {
  const [bytes, random] = [bytesFrom(seed), chanceFrom(seed + 1)];
  const points = players.map(() => 0);
  for (let n = 0; n < count; n++) {
    const who = (seat: number) => (seat + n) % players.length;
    let state = create({ seconds: 20 }, players.length);
    for (let steps = 0; !result(state); steps++) {
      assert.ok(steps < 2000, 'a session ends');
      if (needsDeal(state)) {
        state = deal(state, bytes);
        continue;
      }
      const move = players[who(state.turn)]!(view(state, state.turn), random);
      watch?.(state, move);
      const done = apply(state, state.turn, move);
      assert.ok(done.ok, `${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
      state = done.state;
    }
    state.points.forEach((held, seat) => (points[who(seat)]! += held / count));
  }
  return points;
}
const caller: Player = ({ can }) => ({ t: can!.check ? 'check' : 'call' });
const anything: Player = ({ can }, random) => {
  const { check, raise } = can!;
  if (raise && random() < 0.3) return { t: 'raise', to: raise.min + Math.floor(random() ** 2 * (raise.max - raise.min + 1)) };
  return { t: check ? 'check' : random() < 0.3 ? 'fold' : 'call' };
};

test('it does better than somebody who always calls, or does anything at all', () => {
  // Without any skill, two of five would have 400 points together.
  const [one, two, ...callers] = sessions([choosePokerMove, choosePokerMove, caller, caller, caller], 30, 3);
  assert.ok(one! + two! > 500, `${one} ${two}, others ${callers}`);
  const [bot, other] = sessions([choosePokerMove, anything], 60, 4);
  assert.ok(bot! > 1.2 * other!, `${bot} ${other}`);
});

test('among themselves they play hands to the end and rarely leave with nothing', () => {
  const seen = { fold: 0, check: 0, call: 0, raise: 0 };
  let [hands, shown, out] = [0, 0, 0];
  sessions([1, 2, 3, 4, 5].map(() => choosePokerMove), 25, 6, (state, move) => {
    seen[move.t]++;
    if (state.table.length === 0 && state.answered.every((before) => before === null)) hands++;
    const done = apply(state, state.turn, move);
    if (!done.ok || done.state.phase === 'play') return;
    if (done.state.last!.shown.length > 0) shown++;
    out += done.state.last!.out.length;
  });
  assert.ok(hands > 180, `${hands} hands`);
  // Most hands are shown: people like to see what happens.
  assert.ok(shown / hands > 0.4 && shown / hands < 0.85, `${shown} of ${hands} shown`);
  assert.ok(out / 25 < 1.5, `${out} of 125 had nothing left`);
  assert.ok(Math.min(...Object.values(seen)) > 100, JSON.stringify(seen));
});

/** Whether nobody could hold anything better with these cards on the table. */
function unbeatable(own: readonly Card[], table: readonly Card[]): boolean {
  const mine = strength([...own, ...table]);
  const rest = fullDeck().filter((card) => !own.includes(card) && !table.includes(card));
  return rest.every((one, i) => rest.slice(i + 1).every((two) => strength([one, two, ...table]) <= mine));
}

test('they play as a family does: most hands see the flop without a raise, and seldom does anybody raise with everything', () => {
  for (const seats of [3, 5, 8]) {
    const [bytes, random] = [bytesFrom(40 + seats), chanceFrom(50 + seats)];
    let [hands, quiet, everything] = [0, 0, 0];
    while (hands < 200) {
      // The beginning of a session, while the first amounts are due: everybody has about twenty times the big part.
      let state = create({ seconds: 20 }, seats);
      for (;;) {
        state = deal(state, bytes);
        if (state.small !== 5) break;
        let [raisedFirst, all] = [false, false];
        while (state.phase === 'play') {
          const { turn, table } = state;
          const { check, raise } = view(state, turn).can!;
          const move = choosePokerMove(view(state, turn), random);
          assert.ok(move.t !== 'fold' || !check, 'it never folds when it can check');
          if (move.t === 'fold' && table.length === 5) assert.ok(!unbeatable(state.hands[turn]!, table), 'it never folds the best possible hand');
          if (move.t === 'raise' && table.length === 0) raisedFirst = true;
          if (move.t === 'raise' && move.to === raise!.max) all = true;
          const done = apply(state, turn, move);
          assert.ok(done.ok);
          state = done.state;
        }
        hands++;
        quiet += Number(!raisedFirst);
        everything += Number(all);
        if (result(state)) break;
      }
    }
    assert.ok(quiet / hands > 1 / 3, `${seats} players: no raise before the flop in ${quiet} of ${hands} hands`);
    assert.ok(everything / hands < (seats < 8 ? 0.1 : 0.15), `${seats} players: somebody raised with everything in ${everything} of ${hands} hands`);
  }
});

test('a decision takes less than five thousandths of a second', () => {
  const times: number[] = [];
  const timed: Player = (seen, random) => {
    const begin = performance.now();
    const move = choosePokerMove(seen, random);
    times.push(performance.now() - begin);
    return move;
  };
  sessions(new Array<Player>(8).fill(timed), 3, 9);
  times.sort((a, b) => a - b);
  assert.ok(times.length > 100);
  // One in fifty may meet a busy computer.
  assert.ok(times[Math.floor(times.length * 0.98)]! < 5, `${times.at(-1)} ms at most`);
});

test('the server gets the same bot, which sees what its seat sees', () => {
  const state = deal(create({ seconds: 20 }, 3), bytesFrom(2));
  assert.deepEqual(poker.bot(state, state.turn, () => 0.4), choosePokerMove(view(state, state.turn), () => 0.4));
});
