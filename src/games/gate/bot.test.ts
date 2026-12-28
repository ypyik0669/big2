import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseGateMove } from './bot.ts';
import { apply, capOf, create, deal, needsDeal, result, type GateState } from './gate.ts';

const card = (rank: number, copy = 0) => ((rank + 10) % 13) * 4 + copy;
const table = (ranks: number[], change: Partial<GateState> = {}): GateState => {
  const start = create({ pairs: 'call' }, 4);
  const used = new Map<number, number>();
  const pack = ranks.map((rank) => (used.set(rank, (used.get(rank) ?? -1) + 1), card(rank, used.get(rank))));
  return deal({ ...start, pot: 200, points: [50, 50, 50, 50], ...change }, () => 0, pack);
};
const coin = (value: number) => () => value;

test('a bot leaves a narrow gate alone and goes for a wide one with all it may', () => {
  const narrow = table([5, 7, 6, 2, 9]);
  assert.deepEqual(chooseGateMove(narrow, narrow.turn, coin(0.9)), { t: 'pass' });
  const wide = table([1, 13, 6, 2, 9]);
  assert.deepEqual(chooseGateMove(wide, wide.turn, coin(0.9)), { t: 'shoot', stake: capOf(wide) });
});

test('the surer the gate, the more it risks, and everything in the tin only where hardly anything can go wrong', () => {
  // Between 4 and 9, 3 and J, 2 and Q, 2 and K, ace and K: four, seven, nine, ten and eleven ranks go in.
  const stakes = [[4, 9], [3, 11], [2, 12], [2, 13], [1, 13]].map(([low, high]) => {
    const state = table([low!, high!, 6, 2, 9], { points: [100, 100, 100, 100] });
    const move = chooseGateMove(state, state.turn, coin(0.9));
    return move.t === 'shoot' ? move.stake : 0;
  });
  assert.deepEqual(stakes, [...stakes].sort((a, b) => a - b), `${stakes}`);
  assert.deepEqual([stakes[0], stakes.at(-2), stakes.at(-1)], [0, 200, 200], `${stakes}`);
  assert.ok(stakes[1]! >= 10 && stakes[1]! < stakes[2]! && stakes[2]! <= 100, `${stakes}`);
});

test('on a gate that is good and not wide it risks no more than it holds', () => {
  const good = table([2, 12, 6, 2, 9], { points: [30, 30, 30, 30], pot: 280 });
  const move = chooseGateMove(good, good.turn, coin(0.9));
  assert.ok(move.t === 'shoot' && move.stake >= 10 && move.stake <= 30, JSON.stringify(move));
  // With nothing left it still takes part, with the least there is.
  const broke = table([2, 12, 6, 2, 9], { points: [-20, -20, -20, -20], pot: 480 });
  assert.deepEqual(chooseGateMove(broke, broke.turn, coin(0.9)), { t: 'shoot', stake: 10 });
});

test('with even odds it risks something, not everything', () => {
  const even = table([3, 11, 6, 2, 9]);
  const move = chooseGateMove(even, even.turn, coin(0.9));
  assert.ok(move.t === 'shoot' && move.stake >= 10 && move.stake < capOf(even), JSON.stringify(move));
});

test('now and then it tries its luck, as people do', () => {
  const middling = table([4, 9, 6, 2, 9]);
  assert.equal(chooseGateMove(middling, middling.turn, coin(0.1)).t, 'shoot');
  assert.equal(chooseGateMove(middling, middling.turn, coin(0.9)).t, 'pass');
});

test('it calls the better side of a pair', () => {
  const threes = table([3, 3, 9, 2, 9]);
  const move = chooseGateMove(threes, threes.turn, coin(0.9));
  assert.ok(move.t === 'shoot' && move.side === 'high', JSON.stringify(move));
});

test('behind on its very last turn it tries to catch the leader, if there is any hope', () => {
  const start = create({ pairs: 'call' }, 4);
  const last = table([4, 9, 6, 2, 9], { lap: start.laps, points: [90, 120, 50, 60], pot: 80 });
  // Order in the last lap: seats 1, 0, 3, 2. The leader shoots first, so this is about the seat that comes last.
  const hopeful = { ...last, at: 3, turn: 2 };
  const move = chooseGateMove(hopeful, 2, coin(0.9));
  assert.ok(move.t === 'shoot' && move.stake === 80, JSON.stringify(move));
});

test('bots finish every session with legal moves only', () => {
  let n = 3;
  const bytes = () => (n = (n * 197 + 89) % 256);
  const random = () => bytes() / 256;
  const wins = [0, 0, 0];
  for (let round = 0; round < 400; round++) {
    const seats = 3 + (round % 6);
    let game = create({ pairs: round % 3 ? 'call' : 'skip' }, seats);
    let steps = 0;
    while (!result(game)) {
      assert.ok(++steps < 200, 'a session ends');
      if (needsDeal(game)) {
        game = deal(game, bytes);
        continue;
      }
      const done = apply(game, game.turn, chooseGateMove(game, game.turn, random));
      assert.ok(done.ok, done.ok ? '' : done.error);
      game = done.state;
      for (const event of done.events) if (event.type === 'shot') wins[event.outcome === 'goal' ? 0 : event.outcome === 'outside' ? 1 : 2]!++;
    }
  }
  const shots = wins.reduce((a, b) => a + b, 0);
  assert.ok(shots > 1500, `${shots} shots`);
  // They pick their gates, so they score more often than not, and still hit a post about once in eight.
  assert.ok(wins[0]! / shots > 0.5, `${wins}`);
  assert.ok(wins[2]! / shots > 0.06 && wins[2]! / shots < 0.2, `${wins}`);
});
