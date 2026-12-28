import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pips } from '../cards.ts';
import { apply, auto, bestChance, capOf, create, deal, needsDeal, oddsOf, result, view, waitingFor, type GateMove, type GateState } from './gate.ts';
import { gate } from './index.ts';

/** A card worth this much, 1 = ace to 13 = king, in the numbering all games share. Suits never matter here: the copy only keeps cards apart. */
const card = (rank: number, copy = 0) => ((rank + 10) % 13) * 4 + copy;
const cards = (...ranks: number[]) => {
  const used = new Map<number, number>();
  return ranks.map((rank) => {
    const copy = used.get(rank) ?? 0;
    used.set(rank, copy + 1);
    return card(rank, copy);
  });
};

/** A table of `seats` in the middle of a lap, with these ranks next on the pack and this much in the tin. */
function table({ seats = 4, pack, pot = 40, lap = 1, points }: { seats?: number; pack: number[]; pot?: number; lap?: number; points?: number[] }): GateState {
  const start = create({ pairs: 'call' }, seats);
  return deal(
    { ...start, lap, pot, points: points ?? start.points.map(() => 100 - pot / seats) },
    () => 0,
    cards(...pack),
  );
}
const ok = (state: GateState, seat: number, move: GateMove) => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `expected the move to be accepted, got ${done.ok ? '' : done.error}`);
  return done;
};

test('cards count from the ace, 1, to the king, 13', () => {
  assert.deepEqual([1, 2, 3, 10, 11, 12, 13].map((rank) => pips(card(rank))), [1, 2, 3, 10, 11, 12, 13]);
});

test('everyone puts the same into the tin before the first shot', () => {
  const start = create({ pairs: 'call' }, 5);
  assert.ok(needsDeal(start));
  const game = deal(start, () => 0, cards(3, 10, 5));
  assert.equal(game.pot, 50);
  assert.deepEqual(game.points, [90, 90, 90, 90, 90]);
  assert.equal(needsDeal(game), false);
  assert.deepEqual(waitingFor(game), [game.turn]);
});

test('a card strictly between the posts wins the stake from the tin', () => {
  const game = table({ pack: [3, 10, 7, 2, 9] });
  const { state, events } = ok(game, game.turn, { t: 'shoot', stake: 20 });
  assert.equal(state.pot, 20);
  assert.equal(state.points[game.turn], 110);
  assert.deepEqual(events[0], { type: 'shot', seat: game.turn, card: card(7), stake: 20, outcome: 'goal', change: 20 });
});

test('a card outside pays the stake in, and a card on a post pays double', () => {
  const outside = table({ pack: [3, 10, 12, 2, 9] });
  assert.equal(ok(outside, outside.turn, { t: 'shoot', stake: 20 }).state.pot, 60);
  const post = table({ pack: [3, 10, 3, 2, 9] });
  const { state, events } = ok(post, post.turn, { t: 'shoot', stake: 20 });
  assert.equal(state.pot, 80);
  assert.equal(state.points[post.turn], 50);
  assert.equal(events[0]!.type === 'shot' && events[0]!.outcome, 'post');
});

test('the ace is the lowest card: a shot at ace to king misses only on a post', () => {
  const game = table({ pack: [1, 13, 1, 4, 9] });
  assert.equal(ok(game, game.turn, { t: 'shoot', stake: 40 }).state.pot, 120);
});

test('two neighbouring cards are no gate: the turn goes on at once and nobody pays', () => {
  const game = table({ pack: [4, 5, 3, 10, 7] });
  assert.notEqual(game.turn, game.order[0]);
  assert.equal(game.turn, game.order[1]);
  assert.equal(game.pot, 40);
  assert.deepEqual(game.gate?.map(pips), [3, 10]);
});

test('with two equal cards the player calls higher or lower, and the same rank again costs three times the stake', () => {
  const higher = (third: number) => {
    const game = table({ pack: [6, 6, third, 2, 9] });
    return ok(game, game.turn, { t: 'shoot', stake: 10, side: 'high' }).state.points[game.turn];
  };
  assert.equal(higher(9), 100);
  assert.equal(higher(2), 80);
  assert.equal(higher(6), 60);
});

test('a pair needs a side, and nothing is lower than an ace or higher than a king', () => {
  const sixes = table({ pack: [6, 6, 9, 2, 9] });
  assert.deepEqual(apply(sixes, sixes.turn, { t: 'shoot', stake: 10 }), { ok: false, error: 'side_needed' });
  const aces = table({ pack: [1, 1, 9, 2, 9] });
  assert.deepEqual(apply(aces, aces.turn, { t: 'shoot', stake: 10, side: 'low' }), { ok: false, error: 'side_impossible' });
  const kings = table({ pack: [13, 13, 9, 2, 9] });
  assert.deepEqual(apply(kings, kings.turn, { t: 'shoot', stake: 10, side: 'high' }), { ok: false, error: 'side_impossible' });
});

test('where the house skips pairs they are no gate either', () => {
  const start = create({ pairs: 'skip' }, 4);
  const game = deal(start, () => 0, cards(6, 6, 3, 10, 7));
  assert.equal(game.turn, game.order[1]);
});

test('stakes are tens, up to everything that is in the tin', () => {
  const game = table({ pack: [3, 10, 7, 2, 9], pot: 40 });
  assert.equal(capOf(game), 40);
  for (const stake of [0, 5, 15, 50, -10, 1.5, NaN]) assert.deepEqual(apply(game, game.turn, { t: 'shoot', stake }), { ok: false, error: 'bad_stake' }, String(stake));
  const full = table({ pack: [3, 10, 7, 2, 9], pot: 200 });
  assert.equal(capOf(full), 200);
  assert.equal(view(full, 0).cap, 200);
  assert.deepEqual(apply(full, full.turn, { t: 'shoot', stake: 210 }), { ok: false, error: 'bad_stake' });
  const [shot] = ok(full, full.turn, { t: 'shoot', stake: 200 }).events;
  assert.deepEqual(shot, { type: 'shot', seat: full.turn, card: card(7), stake: 200, outcome: 'goal', change: 200 });
});

test('the last lap has no limit of its own', () => {
  const start = create({ pairs: 'call' }, 4);
  assert.equal(capOf(table({ pack: [3, 10, 7, 2, 9], pot: 200, lap: start.laps })), 200);
  assert.equal(capOf(table({ pack: [3, 10, 7, 2, 9], pot: 30, lap: start.laps })), 30);
});

test('whoever takes the whole tin leaves it empty, and everybody fills it again; whoever hits a post with it pays twice as much', () => {
  const game = table({ pack: [3, 10, 7, 2, 9, 4], pot: 40 });
  const seat = game.turn;
  const all = ok(game, seat, { t: 'shoot', stake: 40 });
  assert.deepEqual(all.events.map(({ type }) => type), ['shot', 'fill', 'gate']);
  assert.deepEqual(all.state.points.map((held, i) => held - game.points[i]!), game.points.map((_, i) => (i === seat ? 40 : 0) - 10));
  assert.equal(all.state.pot, 40);
  const post = ok(table({ pack: [3, 10, 10, 2, 9, 4], pot: 40 }), seat, { t: 'shoot', stake: 40 }).state;
  assert.deepEqual([post.points[seat]! - game.points[seat]!, post.pot], [-80, 120]);
});

test('the table is given time to show a shot: it lands in slow motion', () => {
  const game = table({ pack: [3, 10, 7, 2, 9, 4], pot: 40 });
  const shot = ok(game, game.turn, { t: 'shoot', stake: 10 }).state;
  assert.deepEqual(shot.happened.map(({ type }) => type), ['shot', 'gate']);
  assert.ok(gate.shows!(shot) >= 4.7 + 0.9, `${gate.shows!(shot)} s`);
});

test('only the player whose turn it is may shoot or pass', () => {
  const game = table({ pack: [3, 10, 7, 2, 9] });
  const other = (game.turn + 1) % 4;
  assert.deepEqual(apply(game, other, { t: 'pass' }), { ok: false, error: 'not_your_turn' });
});

test('passing costs nothing and brings the next gate', () => {
  const game = table({ pack: [3, 10, 2, 9, 5] });
  const { state, events } = ok(game, game.turn, { t: 'pass' });
  assert.equal(state.pot, 40);
  assert.equal(state.turn, game.order[1]);
  assert.deepEqual(events.map((e) => e.type), ['pass', 'gate']);
});

test('an empty tin is filled again by everyone before the next turn', () => {
  const game = table({ pack: [3, 10, 7, 2, 9], pot: 40 });
  const { state, events } = ok(game, game.turn, { t: 'shoot', stake: 40 });
  assert.equal(state.pot, 40);
  assert.deepEqual(events.map((e) => e.type), ['shot', 'fill', 'gate']);
});

test('the pack is shuffled for every lap, and the cards used in this one lie open', () => {
  let game = table({ seats: 3, pack: [3, 10, 2, 9, 4, 12] });
  assert.equal(game.used.length, 0);
  game = ok(game, game.turn, { t: 'pass' }).state;
  assert.deepEqual(game.used.map(pips), [3, 10]);
  game = ok(game, game.turn, { t: 'pass' }).state;
  game = ok(game, game.turn, { t: 'pass' }).state;
  assert.equal(game.lap, 2);
  assert.ok(needsDeal(game));
  assert.deepEqual(waitingFor(game), []);
  assert.deepEqual(game.used, []);
});

test('a full shuffle uses every card once, and the same bytes give the same pack', () => {
  let n = 0;
  const bytes = () => (n = (n * 73 + 41) % 256);
  const one = deal(create({ pairs: 'call' }, 4), bytes);
  n = 0;
  const two = deal(create({ pairs: 'call' }, 4), bytes);
  assert.deepEqual(one.pack, two.pack);
  assert.equal(new Set([...one.pack, ...(one.gate ?? [])]).size + one.used.length, 52);
});

test('in the last lap the leader shoots first and the last-placed player last', () => {
  const start = create({ pairs: 'call' }, 4);
  const game = deal({ ...start, lap: start.laps, points: [50, 120, 90, 70], pot: 70 }, () => 0, cards(3, 10, 5));
  assert.deepEqual(game.order, [1, 2, 3, 0]);
});

test('smaller tables play more laps', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map((seats) => create({ pairs: 'call' }, seats).laps), [6, 5, 4, 4, 3, 3]);
});

test('points and the tin always add up, whatever happens, until what is left in the tin is let go at the end', () => {
  let n = 7;
  const bytes = () => (n = (n * 137 + 59) % 256);
  for (let round = 0; round < 60; round++) {
    const seats = 3 + (round % 6);
    let game = create({ pairs: round % 2 ? 'call' : 'skip' }, seats);
    for (let step = 0; !result(game); step++) {
      assert.ok(step < 400, 'a session ends');
      if (needsDeal(game)) {
        game = deal(game, bytes);
        continue;
      }
      const move: GateMove = bytes() % 3 === 0 ? { t: 'pass' } : { t: 'shoot', stake: 10 * (1 + (bytes() % (capOf(game) / 10))), side: bytes() % 2 ? 'high' : 'low' };
      const done = apply(game, game.turn, move);
      game = done.ok ? done.state : ok(game, game.turn, { t: 'pass' }).state;
      assert.equal(game.points.reduce((a, b) => a + b, 0) + game.pot, 100 * seats);
    }
  }
});

test('most points win; a tie goes to fewer posts, then to more goals, and is shared after that', () => {
  const over = { ...create({ pairs: 'call' }, 4), phase: 'over' as const, points: [120, 80, 120, 80], posts: [1, 0, 0, 0], goals: [3, 1, 2, 1] };
  assert.deepEqual(result(over)!.places, [1, 2, 0, 2]);
  assert.equal(result(create({ pairs: 'call' }, 4)), null);
});

test('the odds count the cards that have been seen in this lap', () => {
  const wide = table({ pack: [1, 13, 5, 2, 9] });
  assert.deepEqual(oddsOf(wide), { goal: 44, post: 6, outside: 0, unseen: 50 });
  // After two more aces, another king, a 5, a 7 and a 9: 41 good cards of 44.
  const later = { ...wide, used: cards(1, 1, 1, 13, 13, 5, 7, 9).filter((_, i) => i !== 0 && i !== 3) };
  assert.deepEqual(oddsOf(later), { goal: 41, post: 3, outside: 0, unseen: 44 });
  assert.ok(Math.abs(bestChance(later) - 41 / 44) < 1e-9);
});

test('nobody but the player who shoots learns the next card early', () => {
  const game = table({ pack: [3, 10, 7, 2, 9] });
  for (const seat of [0, 1, 2, 3]) {
    const seen = view(game, seat);
    assert.ok(!('pack' in seen), 'the pack stays on the server');
    assert.deepEqual(seen.gate, [card(3), card(10)]);
  }
});

test('somebody whose time is up passes', () => {
  const game = table({ pack: [3, 10, 7, 2, 9] });
  assert.deepEqual(auto(game, game.turn), { t: 'pass' });
});
