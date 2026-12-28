import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesFrom, playOut } from '../check.ts';
import { apply, auto, create, deal, needsDeal, PICTURES, result, turnOf, view, waitingFor, type FishPrawnMove, type FishPrawnState, type Picture } from './fishprawn.ts';
import { fishprawn } from './index.ts';

const USUAL = fishprawn.readOptions(null);
const FREE = fishprawn.readOptions({ misses: 'free' });
const zero = () => 0;
const pictures = (text: string): Picture[] => text.split(' ') as Picture[];
/** All that three dice can show. */
const THROWS: Picture[][] = PICTURES.flatMap((a) => PICTURES.flatMap((b) => PICTURES.map((c) => [a, b, c])));

/** A round with these dice under the cup. */
const shaken = (seats: number, dice: string, change: Partial<FishPrawnState> = {}): FishPrawnState => deal({ ...create(USUAL, seats), ...change }, zero, pictures(dice));
const mark = (text: string): FishPrawnMove => ({ t: 'mark', on: pictures(text) });
const lift: FishPrawnMove = { t: 'lift' };
const ok = (state: FishPrawnState, seat: number, move: FishPrawnMove): FishPrawnState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
const refused = (state: FishPrawnState, seat: number, move: FishPrawnMove): string => {
  const done = apply(state, seat, move);
  return done.ok ? 'accepted' : done.error;
};
/** Everybody puts their markers down, seat 0 first, and the cup is lifted. */
const played = (state: FishPrawnState, ...markers: string[]): FishPrawnState => {
  const all = markers.reduce((before, on, seat) => ok(before, seat, mark(on)), state);
  return ok(all, waitingFor(all)[0]!, lift);
};
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

// --- What markers are worth ---

test('a marker brings one, three or five points for one, two or three dice with its picture, and costs one without any', () => {
  assert.deepEqual(played(shaken(4, 'fish fish crab'), 'fish fish fish', 'crab crab coin', 'fish crab coin', 'rooster gourd coin').points, [9, 1, 3, -3]);
  assert.deepEqual(played(shaken(2, 'prawn prawn prawn'), 'prawn prawn prawn', 'gourd prawn gourd').points, [15, 3]);
});

test('no choice is better than another: over all throws every one of them comes to nothing', () => {
  const tally = new Map<number, number>();
  const totals = [0, 0, 0, 0];
  for (const dice of THROWS) {
    const { last } = played(shaken(4, dice.join(' ')), 'fish fish fish', 'fish fish coin', 'fish crab coin', 'rooster gourd prawn');
    last!.changes.forEach((change, seat) => (totals[seat]! += change));
    const one = last!.worth[0]![0]!;
    tally.set(one, (tally.get(one) ?? 0) + 1);
  }
  assert.deepEqual(totals, [0, 0, 0, 0]);
  // Of 216 throws: 57.9%, 34.7%, 6.9% and 0.5%.
  assert.deepEqual([-1, 1, 3, 5].map((worth) => tally.get(worth)), [125, 75, 15, 1]);
});

test('for small children a marker never costs anything', () => {
  const start = shaken(3, 'fish fish crab', { options: FREE });
  assert.deepEqual(played(start, 'fish crab coin', 'rooster gourd coin', 'crab coin coin').points, [4, 0, 1]);
});

test('in the last round everything counts double', () => {
  const nine = shaken(2, 'fish fish crab', { round: 9 });
  assert.deepEqual([nine.happened, view(nine, 0).times], [[{ type: 'shake', round: 9, cup: 0, times: 1 }], 1]);
  const ten = shaken(2, 'fish fish crab', { round: 10, points: [4, 5] });
  assert.deepEqual([ten.happened, view(ten, 0).times], [[{ type: 'shake', round: 10, cup: 1, times: 2 }], 2]);
  const over = played(ten, 'fish crab coin', 'rooster gourd coin');
  assert.deepEqual([over.points, over.last!.worth, over.last!.changes], [[10, -1], [[6, 2, -2], [-2, -2, -2]], [6, -6]]);
  assert.deepEqual([over.phase, over.happened.at(-1)], ['over', { type: 'over' }]);
});

// --- A round ---

test('everybody chooses at the same time, the markers are shown together, and then the one with the cup lifts it', () => {
  const start = shaken(3, 'fish fish crab');
  assert.deepEqual([waitingFor(start), turnOf(start)], [[0, 1, 2], null]);
  assert.deepEqual(view(start, 1).can, { mark: 3, lift: false });
  const one = ok(start, 2, mark('fish crab coin'));
  assert.deepEqual([waitingFor(one), turnOf(one), one.happened], [[0, 1], null, [{ type: 'ready', seat: 2 }]]);
  assert.deepEqual([view(one, 2).can, view(one, 0).ready], [null, [false, false, true]]);
  assert.equal(refused(one, 2, mark('fish fish fish')), 'not_your_turn', 'what is down stays down');

  const all = ok(ok(one, 0, mark('fish fish fish')), 1, mark('rooster gourd coin'));
  const markers = ['fish fish fish', 'rooster gourd coin', 'fish crab coin'].map(pictures);
  assert.deepEqual(all.happened, [{ type: 'ready', seat: 1 }, { type: 'markers', markers }]);
  assert.deepEqual([waitingFor(all), turnOf(all), view(all, 0).can, view(all, 1).can], [[0], 0, { mark: 0, lift: true }, null]);
  assert.deepEqual(view(all, 1).markers, markers);
  assert.equal(refused(all, 1, lift), 'not_your_turn');

  const over = ok(all, 0, lift);
  const [worth, changes] = [[[3, 3, 3], [-1, -1, -1], [3, 1, -1]], [9, -3, 3]];
  assert.deepEqual(over.happened, [{ type: 'lift', seat: 0, dice: pictures('fish fish crab') }, { type: 'points', worth, changes }]);
  assert.deepEqual(over.last, { round: 1, cup: 0, dice: pictures('fish fish crab'), markers, worth, changes });
  assert.deepEqual([needsDeal(over), waitingFor(over), turnOf(over), view(over, 0).round], [true, [], null, 1]);
});

test('the cup goes round: every time another seat lifts it', () => {
  const cups = (seats: number) => {
    const seen: number[] = [];
    playOut(fishprawn, { seats, sessions: 1, after: ({ phase, happened }) => void (phase !== 'mark' && happened[0]?.type === 'lift' && seen.push(happened[0].seat)) });
    return seen;
  };
  assert.deepEqual(cups(3), [0, 1, 2, 0, 1, 2, 0, 1, 2, 0]);
  assert.deepEqual(cups(8), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
});

test('everybody puts down three markers, no more and no fewer, and nobody lifts the cup before that', () => {
  const start = shaken(2, 'fish fish crab');
  const before = JSON.stringify(start);
  for (const many of [0, 1, 2, 4]) assert.equal(refused(start, 0, { t: 'mark', on: new Array<Picture>(many).fill('fish') }), 'not_allowed', `${many} markers`);
  assert.equal(refused(start, 0, lift), 'not_allowed');
  const all = ok(ok(start, 0, mark('fish fish fish')), 1, mark('crab crab fish'));
  assert.equal(refused(all, 0, mark('coin coin coin')), 'not_allowed');
  assert.equal(JSON.stringify(start), before);
});

test('for somebody whose time is up one marker goes on each of three pictures, and the cup is lifted', () => {
  for (const seat of [0, 1, 2, 3]) {
    const move = auto(shaken(4, 'fish fish crab'), seat);
    assert.ok(move.t === 'mark' && move.on.length === 3 && new Set(move.on).size === 3, JSON.stringify(move));
  }
  const all = ok(ok(shaken(2, 'fish fish crab'), 0, mark('fish fish fish')), 1, mark('crab crab fish'));
  assert.deepEqual(auto(all, 0), lift);
});

// --- What nobody may know yet ---

/** All that reaches this seat: what it is shown, whom the table waits for, and the answers to moves it may not make. */
function reaching(state: FishPrawnState, seat: number) {
  const waiting = waitingFor(state);
  const tries: FishPrawnMove[] = [{ t: 'mark', on: [] }, mark('fish fish')];
  if (state.phase === 'mark' || !waiting.includes(seat)) tries.push(lift);
  if (!waiting.includes(seat)) tries.push(mark('fish crab coin'));
  return { view: view(state, seat), happened: state.happened, waiting, turn: turnOf(state), refused: tries.map((move) => refused(state, seat, move)) };
}

test('what is under the cup cannot be found out before it is lifted', () => {
  const told = (dice: Picture[]) => {
    let state = deal(create(USUAL, 3), zero, dice);
    const steps = [state];
    for (const seat of [1, 0, 2]) steps.push((state = ok(state, seat, mark('fish crab coin'))));
    return steps.map((step) => [0, 1, 2].map((seat) => reaching(step, seat)));
  };
  const first = told(THROWS[0]!);
  for (const dice of THROWS) assert.deepEqual(told(dice), first, dice.join(' '));
  const [one, two] = [5, 6].map((seed) => deal(create(USUAL, 3), bytesFrom(seed)));
  assert.notDeepEqual(one!.dice, two!.dice);
  for (const seat of [0, 1, 2]) assert.deepEqual(reaching(one!, seat), reaching(two!, seat));
});

test('what somebody has chosen cannot be found out before everybody has', () => {
  const chosen = (on: Picture[]) => ok(shaken(3, 'fish fish crab'), 1, { t: 'mark', on });
  const told = (on: Picture[]) => [0, 2].map((seat) => reaching(chosen(on), seat));
  const first = told(THROWS[0]!);
  for (const on of THROWS) {
    assert.deepEqual(told(on), first, on.join(' '));
    assert.deepEqual(view(chosen(on), 1).yourMarkers, on, 'but it sees its own');
  }
});

test('the dice are thrown before anybody chooses, and every picture comes up equally often', () => {
  const bytes = bytesFrom(7);
  const seen = new Map<Picture, number>();
  for (let n = 0; n < 4000; n++) for (const die of deal(create(USUAL, 2), bytes).dice) seen.set(die, (seen.get(die) ?? 0) + 1);
  for (const picture of PICTURES) assert.ok(Math.abs(seen.get(picture)! / 2000 - 1) < 0.08, `${picture}: ${seen.get(picture)} of 12000`);
});

// --- The session ---

test('it plays out with any number of people, and points are what the rounds have brought', () => {
  for (let seats = 2; seats <= 8; seats++)
    for (const misses of ['cost', 'free'] as const) {
      let points = new Array<number>(seats).fill(0);
      let rounds = 0;
      const ends = playOut(fishprawn, {
        seats,
        sessions: 4,
        seed: seats,
        options: { misses },
        after(state) {
          const [event] = state.happened;
          if (event?.type === 'shake' && event.round === 1) [points, rounds] = [points.map(() => 0), 0];
          if (event?.type !== 'lift') return assert.deepEqual(state.points, points, 'points change when the cup is lifted, and at no other time');
          const { changes, worth, markers } = state.last!;
          assert.deepEqual(changes, worth.map(sum));
          assert.ok(markers.every((on) => on.length === 3));
          if (misses === 'free') assert.ok(changes.every((change) => change >= 0));
          points = points.map((held, seat) => held + changes[seat]!);
          rounds++;
          assert.deepEqual([state.points, state.round], [points, rounds]);
        },
      });
      assert.ok(ends.every((state) => state.last!.round === 10));
    }
});

test('most points win; with the same points whoever had more markers that hit, and otherwise a place is shared', () => {
  const over: FishPrawnState = { ...create(USUAL, 4), phase: 'over', points: [6, 9, 6, 6], hits: [10, 8, 12, 10] };
  assert.deepEqual(result(over), { places: [2, 0, 1, 2], points: [6, 9, 6, 6] });
  assert.equal(refused(over, 0, lift), 'game_over');
  assert.equal(result(create(USUAL, 4)), null);
  const { hits } = played(shaken(3, 'fish fish crab'), 'fish fish crab', 'coin crab gourd', 'coin coin coin');
  assert.deepEqual(hits, [3, 1, 0], 'a marker with two dice on it is one that hit');
});

test('a host chooses how long everybody has, and whether a miss costs a point', () => {
  assert.deepEqual(fishprawn.readOptions({ misses: 'never', seconds: 'long' }), { misses: 'cost', seconds: 15 });
  assert.deepEqual(fishprawn.readOptions({ misses: 'free', seconds: 25 }), { misses: 'free', seconds: 25 });
  const all = ok(ok(shaken(2, 'fish fish crab', { options: { misses: 'cost', seconds: 25 } }), 0, mark('fish fish fish')), 1, mark('crab crab fish'));
  assert.deepEqual([fishprawn.seconds(shaken(2, 'fish fish crab'), 0), fishprawn.seconds(all, 0)], [15, 8]);
  assert.equal(fishprawn.seconds(shaken(2, 'fish fish crab', { options: { misses: 'cost', seconds: 10 } }), 1), 10);
  assert.deepEqual([fishprawn.pause(create(USUAL, 2)), fishprawn.pause(ok(all, 0, lift))], [0, 7]);
  for (const seats of [1, 9]) assert.throws(() => create(USUAL, seats));
});

test('what a player sends is a move only if it can be read as one', () => {
  const read = (raw: unknown) => fishprawn.readMove(raw);
  assert.deepEqual(read({ t: 'mark', on: ['fish', 'fish', 'coin'], more: 1 }), mark('fish fish coin'));
  assert.deepEqual(read({ t: 'lift', on: 3 }), lift);
  const others = [{ t: 'mark' }, { t: 'mark', on: 'fish' }, { t: 'mark', on: ['fish', 'fish', 'tiger'] }, { t: 'mark', on: [0, 1, 2] }, { t: 'draw' }];
  for (const raw of others) assert.equal(read(raw), null, JSON.stringify(raw));
});
