import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { pokdeng } from './index.ts';
import { apply, auto, choices, compare, create, deal, handOf, needsDeal, result, view, waitingFor, type PokdengEvent, type PokdengMove, type PokdengState } from './pokdeng.ts';

/**
 * A round just dealt with seat 0 as banker: their two cards first, then those of seat 1, 2 and so on. `next` are the
 * cards that will be taken, in that order, and the rest of the pack follows.
 */
function dealt([banker, ...players]: string[], next = ''): PokdengState {
  const front = parseCards([...players, banker, next].join(' '));
  assert.equal(new Set(front).size, front.length, 'no card twice');
  const rest = fullDeck().filter((card) => !front.includes(card));
  return deal(create({}, players.length + 1), () => 0, [...front, ...rest]);
}
const ok = (state: PokdengState, seat: number, move: PokdengMove): PokdengState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
/** Several moves in a row, each a seat and what it does. A number instead of a word: the banker opens that seat. */
type Step = [seat: number, does: Exclude<PokdengMove['t'], 'open'> | number];
const play = (state: PokdengState, ...steps: Step[]): PokdengState =>
  steps.reduce((before, [seat, does]) => ok(before, seat, typeof does === 'number' ? { t: 'open', seat: does } : { t: does }), state);
/** `third` says for each player which card they take, or '' if they stand. Then the banker is on. */
function bankersTurn(hands: string[], third: string[], next = ''): PokdengState {
  const steps = third.map((card, i): Step => [i + 1, card ? 'draw' : 'stand']);
  return play(dealt(hands, [...third, next].join(' ')), ...steps);
}
/** The banker has 6. Seat 1 had 9 at once and is paid; seats 2 and 3 stand on 6 and 7. */
const oneIsPaid = (): PokdengState => play(dealt(['Kd 6c', 'Kh 9c', '2h 4c', '10h 7c']), [2, 'stand'], [3, 'stand']);
const card = (text: string): Card => parseCards(text)[0]!;
const read = (text: string) => handOf(parseCards(text));
const types = (state: PokdengState) => state.happened.map(({ type }) => type);
const paid = (state: PokdengState) => state.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.points, event.times, event.why]] : []));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

// --- What cards are worth ---

test('only the last digit of the sum counts, with aces as one and pictures and tens as nothing', () => {
  const digits = { 'Kd 9c': 9, '4d 4c': 8, '9d 9c': 8, 'Ad 6c': 7, '7d 8c': 5, '10d Qc': 0, '5d 5c': 0, '9d 9c Ah': 9, '9d 8c 7h': 4, 'Jd Qc 3h': 3 };
  for (const [cards, digit] of Object.entries(digits)) assert.equal(read(cards).digit, digit, cards);
});

test('pairs and one suit are paid twice on two cards, and one suit three times on three', () => {
  const worth = (cards: string) => {
    const { kind, times, bonus } = read(cards);
    return [kind, times, bonus];
  };
  assert.deepEqual(worth('2d 5c'), ['plain', 1, null]);
  assert.deepEqual(worth('2d 5d'), ['plain', 2, 'suit']);
  assert.deepEqual(worth('3d 3c'), ['plain', 2, 'pair']);
  assert.deepEqual(worth('Kd 9c'), ['pok', 1, null]);
  assert.deepEqual(worth('Kd 8d'), ['pok', 2, 'suit']);
  assert.deepEqual(worth('4d 4c'), ['pok', 2, 'pair']);
  assert.deepEqual(worth('2d 5d 8d'), ['plain', 3, 'suit']);
  assert.deepEqual(worth('4d 4c 10h'), ['plain', 1, null], 'a pair among three is worth nothing');
  assert.deepEqual(worth('4d 5d 9c'), ['plain', 1, null]);
});

test('three alike and a run of one suit are paid five times, a run and three pictures three times', () => {
  const kinds = {
    '7d 7c 7h': ['alike', 5],
    'Kd Kc Kh': ['alike', 5],
    '4d 6d 5d': ['suitedRun', 5],
    'Jd Qd Kd': ['suitedRun', 5],
    '4d 6c 5d': ['run', 3],
    '10d 8c 9h': ['run', 3],
    '10d Jc Qh': ['run', 3],
    'Jd Qc Kh': ['run', 3],
    // The ace goes after the king and nowhere else.
    'Ad Kc Qh': ['run', 3],
    'Ad 2c 3h': ['plain', 1],
    'Kd Ac 2h': ['plain', 1],
    'Jd Jc Kh': ['pictures', 3],
    '10d Jc Kh': ['plain', 1],
  };
  for (const [cards, expected] of Object.entries(kinds)) assert.deepEqual([read(cards).kind, read(cards).times], expected, cards);
});

test('9 and 8 on two cards go before everything, then three alike, runs, three pictures and last the digit', () => {
  const ladder = ['Kd 9c', 'Kd 8c', '2d 2c 2h', '4d 5d 6d', '4d 5c 6h', 'Jd Jc Kh', '2d 2c 5h', '10d 6c 2h', 'Ad 6c', 'Kd 6c', '10d Qc'];
  for (const [i, better] of ladder.entries())
    for (const worse of ladder.slice(i + 1)) {
      assert.ok(compare(read(better), read(worse)) > 0, `${better} beats ${worse}`);
      assert.ok(compare(read(worse), read(better)) < 0, `${worse} loses to ${better}`);
    }
});

test('the better hand is paid as often as it is worth itself, and equal ones pay nothing', () => {
  const times = (a: string, b: string) => compare(read(a), read(b));
  assert.equal(times('2d 5d', 'Kc 6h'), 2);
  assert.equal(times('Kc 6h', '2d 5d'), -2);
  assert.equal(times('Kc 7h', '3d 3c'), 1, 'what the lower hand would have been paid does not matter');
  assert.equal(times('3d 3c 3h', 'Jd Jc Kh'), 5);
  assert.equal(times('3d 3c 3h', '5d 5c 5h'), 5, 'of two alike the digit decides');
  assert.equal(times('2d 5d', '3c 4h'), 0, 'seven is seven');
  assert.equal(times('4d 4c', 'Kd 8h'), 0);
  assert.equal(times('Jd Jc Kh', 'Qd Qc Kc'), 0);
});

// --- The deal ---

test('everybody gets two cards face down, from the left of the banker on and the banker last', () => {
  const start = create({}, 4);
  assert.deepEqual([needsDeal(start), waitingFor(start)], [true, []]);
  const state = dealt(['Kd 5c', '2h 3c', 'Kh 6c', '10h 4c']);
  assert.deepEqual(state.happened, [{ type: 'deal', round: 1, banker: 0, order: [1, 2, 3, 0], each: 2 }]);
  assert.deepEqual(state.hands, ['Kd 5c', '2h 3c', 'Kh 6c', '10h 4c'].map(parseCards));
  assert.deepEqual(state.open, [false, false, false, false]);
  assert.throws(() => deal(state, () => 0), 'one deal a round');
});

test('one whole pack is shuffled for every round, and the same bytes give the same cards', () => {
  const [one, two] = [deal(create({}, 8), bytesFrom(4)), deal(create({}, 8), bytesFrom(4))];
  assert.deepEqual(one, two);
  assert.notDeepEqual(deal(create({}, 8), bytesFrom(5)).hands, one.hands);
  const quiet = dealt(['Kd 5c', '2h 3c', 'Kh 6c']);
  assert.equal(new Set([...quiet.hands.flat(), ...quiet.pack]).size, 52);
});

test('with any number of people everybody is banker equally often', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map((seats) => create({}, seats).rounds), [9, 8, 10, 6, 7, 8]);
  for (const seats of [2, 9]) assert.throws(() => create({}, seats), String(seats));
});

// --- 8 or 9 on two cards ---

test('8 or 9 on two cards is shown and paid at once, while the others play on', () => {
  const state = dealt(['Kd 5c', '4h 4c', 'Qs 9h', '2s 3d']);
  assert.deepEqual(state.happened.slice(1), [
    { type: 'show', seat: 1, by: null, cards: parseCards('4h 4c'), digit: 8, kind: 'pok', times: 2, bonus: 'pair' },
    { type: 'pay', from: 0, to: 1, points: 20, times: 2, why: 'pok' },
    { type: 'show', seat: 2, by: null, cards: parseCards('Qs 9h'), digit: 9, kind: 'pok', times: 1, bonus: null },
    { type: 'pay', from: 0, to: 2, points: 10, times: 1, why: 'pok' },
  ]);
  assert.deepEqual([state.phase, waitingFor(state), state.points, state.open], ['draw', [3], [-30, 20, 10, 0], [false, true, true, false]]);
});

test('if the banker has 8 or 9 all hands are compared at once, and nobody takes a card', () => {
  const state = dealt(['4d 4c', 'Kh 9c', 'Qs 8h', '2s 5s']);
  assert.deepEqual(types(state), ['deal', 'show', 'show', 'pay', 'show', 'even', 'show', 'pay', 'end']);
  assert.deepEqual(paid(state), [[0, 1, 10, 1, 'pok'], [3, 0, 20, 2, 'pok']]);
  assert.deepEqual(state.happened.find(({ type }) => type === 'even'), { type: 'even', seat: 2 });
  assert.deepEqual([state.points, needsDeal(state), waitingFor(state)], [[10, 10, 0, -20], true, []]);
});

test('with nobody left to play against, the round ends with the deal', () => {
  const state = dealt(['Kd 5c', '4h 4c', 'Qs 9h']);
  assert.deepEqual([state.points, needsDeal(state), state.open], [[-30, 20, 10], true, [true, true, true]]);
  assert.deepEqual(types(state).slice(-2), ['show', 'end']);
});

// --- The third card ---

test('the players take a third card or stand, all at the same time and in any order', () => {
  const start = dealt(['Kd 5c', '2h 3c', 'Kh 6c', '10h 4c'], '9s 8s');
  assert.deepEqual([start.phase, waitingFor(start), pokdeng.turnOf(start)], ['draw', [1, 2, 3], null]);
  assert.deepEqual(choices(start, 1), { draw: true, stand: true, open: [] });
  const state = play(start, [3, 'draw'], [1, 'draw']);
  assert.deepEqual([state.hands[3]![2], state.hands[1]![2]], [card('9s'), card('8s')]);
  assert.deepEqual(state.happened, [{ type: 'draw', seat: 1, held: 3, card: null }], 'everybody sees that, and nobody which');
  assert.deepEqual(waitingFor(state), [2]);
  assert.deepEqual(apply(state, 1, { t: 'draw' }), { ok: false, error: 'not_your_turn' }, 'one card and no more');
  const bank = play(state, [2, 'stand']);
  assert.deepEqual(bank.happened, [{ type: 'stand', seat: 2 }]);
  assert.deepEqual([bank.phase, waitingFor(bank), pokdeng.turnOf(bank), bank.status], ['bank', [0], 0, ['in', 'stood', 'stood', 'stood']]);
});

test('a good hand on three cards stays face down until the banker opens it', () => {
  const state = bankersTurn(['Kd 5c', '7h 7c', 'Kh 6c'], ['7s', '']);
  assert.deepEqual([state.open, state.points], [[false, false, false], [0, 0, 0]]);
  const opened = play(state, [0, 1]);
  assert.deepEqual(paid(opened), [[0, 1, 50, 5, 'alike']]);
});

// --- The banker's turn ---

test('the banker may open some, then take a card for the rest', () => {
  const state = bankersTurn(['Kd 6c', '2h 3c', 'Kh 7c', 'Qh 7s'], ['8s', '', ''], '3h');
  assert.deepEqual(choices(state, 0), { draw: true, stand: false, open: [1, 2, 3] });
  const one = play(state, [0, 1]);
  assert.deepEqual(one.happened, [
    { type: 'show', seat: 0, by: null, cards: parseCards('Kd 6c'), digit: 6, kind: 'plain', times: 1, bonus: null },
    { type: 'show', seat: 1, by: 0, cards: parseCards('2h 3c 8s'), digit: 3, kind: 'plain', times: 1, bonus: null },
    { type: 'pay', from: 1, to: 0, points: 10, times: 1, why: 'higher' },
  ]);
  assert.deepEqual([one.phase, one.status, waitingFor(one)], ['bank', ['in', 'settled', 'stood', 'stood'], [0]]);
  const all = play(one, [0, 'draw']);
  // With the third card there is nothing left to decide: 9 against two sevens.
  assert.deepEqual(all.happened[0], { type: 'draw', seat: 0, held: 3, card: card('3h') }, 'it lies open like the first two');
  // The others are compared with three cards, so everybody is told what those come to.
  assert.deepEqual(all.happened[1], { type: 'show', seat: 0, by: null, cards: parseCards('Kd 6c 3h'), digit: 9, kind: 'plain', times: 1, bonus: null });
  assert.deepEqual(types(all), ['draw', 'show', 'show', 'pay', 'show', 'pay', 'end']);
  assert.deepEqual([all.points, needsDeal(all)], [[30, -10, -10, -10], true], 'whoever has been opened is not touched again');
});

test('a banker who takes a card first keeps it hidden until all are turned up together', () => {
  const state = play(bankersTurn(['Kd 5c', '2h 3c', 'Kh 6c'], ['4s', ''], '4h'), [0, 'draw']);
  assert.deepEqual(state.happened.slice(0, 3).map((event) => ('seat' in event ? [event.type, event.seat] : event.type)), [['draw', 0], ['show', 0], ['show', 1]]);
  assert.deepEqual(state.happened[0], { type: 'draw', seat: 0, held: 3, card: null });
  // Nine each for seats 0 and 1, but 2-3-4 is a run.
  assert.deepEqual([paid(state), state.points], [[[0, 1, 30, 3, 'run'], [2, 0, 10, 1, 'higher']], [-20, 30, -10]]);
});

test('the banker may open everybody without taking a card', () => {
  const state = play(bankersTurn(['Kd 7d', '2h 5h', 'Kh 6c', '3s 10s'], ['', '', '5s']), [0, 'openAll']);
  // Seven against seven, against six, and against eight in one suit.
  assert.deepEqual(paid(state), [[2, 0, 20, 2, 'higher'], [0, 3, 30, 3, 'higher']]);
  assert.deepEqual(state.points, [-10, 0, -20, 30]);
  assert.ok(needsDeal(state));
});

test('nobody can be opened who has been paid or opened, nor the banker', () => {
  const state = play(oneIsPaid(), [0, 2]);
  assert.deepEqual(choices(state, 0)!.open, [3]);
  for (const seat of [0, 1, 2, 4, -1, 0.5, NaN]) assert.deepEqual(apply(state, 0, { t: 'open', seat }), { ok: false, error: 'not_allowed' }, String(seat));
  assert.deepEqual(apply(state, 0, { t: 'stand' }), { ok: false, error: 'not_allowed' });
  assert.deepEqual(apply(state, 3, { t: 'openAll' }), { ok: false, error: 'not_your_turn' }, 'and only the banker opens');
  assert.ok(needsDeal(play(state, [0, 3])), 'with the last one the round is over');
});

test('for somebody whose time is up a card is taken up to 4, and a banker then opens everybody', () => {
  const start = dealt(['Kd 4c', '2h 2c', 'Kh 5s']);
  assert.deepEqual([auto(start, 1), auto(start, 2)], [{ t: 'draw' }, { t: 'stand' }]);
  assert.deepEqual(auto(play(start, [1, 'stand'], [2, 'stand']), 0), { t: 'draw' });
  assert.deepEqual(auto(oneIsPaid(), 0), { t: 'openAll' });
});

// --- Rounds and the end ---

test('the bank moves one seat on after every round, and after the last the session is over', () => {
  const bytes = bytesFrom(8);
  let state = create({}, 5);
  const bankers: number[] = [];
  while (!result(state)) {
    if (needsDeal(state)) {
      state = deal(state, bytes);
      bankers.push(state.banker);
      assert.equal(state.round, bankers.length);
    } else state = ok(state, waitingFor(state)[0]!, auto(state, waitingFor(state)[0]!));
  }
  assert.deepEqual(bankers, [0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
  assert.deepEqual(types(state).slice(-2), ['end', 'over']);
  assert.deepEqual(apply(state, 0, { t: 'draw' }), { ok: false, error: 'game_over' });
});

test('what a round has brought stays on the table until the next deal', () => {
  const state = play(oneIsPaid(), [0, 'openAll']);
  assert.deepEqual([state.phase, state.round, state.banker, state.changes], ['deal', 1, 0, [-20, 10, 0, 10]]);
  assert.deepEqual(state.happened.at(-1), { type: 'end', round: 1, changes: [-20, 10, 0, 10] });
  assert.deepEqual(view(state, 2).open.map((hand) => hand?.digit), [6, 9, 6, 7]);
  assert.deepEqual(state.specials, [0, 1, 0, 0]);
  const next = deal(state, bytesFrom(2));
  assert.deepEqual([next.round, next.banker], [2, 1]);
});

test('most points win; a tie goes to whoever had more hands above the plain ones, and is shared after that', () => {
  const over = { ...create({}, 4), phase: 'over' as const, points: [20, -40, 20, 0], specials: [0, 3, 1, 1] };
  assert.deepEqual(result(over), { places: [1, 3, 0, 2], points: [20, -40, 20, 0] });
  assert.deepEqual(result({ ...over, specials: [1, 3, 1, 1] })!.places, [0, 3, 0, 2]);
  assert.equal(result(create({}, 4)), null);
});

// --- What everybody sees ---

test('everybody sees the table, and of the cards their own and those that lie open', () => {
  const state = dealt(['Kd 5c', '4h 4c', '2s 3s']);
  assert.deepEqual(view(state, 2), {
    yourSeat: 2,
    phase: 'draw',
    round: 1,
    rounds: 9,
    banker: 0,
    points: [-20, 20, 0],
    changes: [-20, 20, 0],
    specials: [0, 0, 0],
    status: ['in', 'settled', 'in'],
    counts: [2, 2, 2],
    open: [null, { cards: parseCards('4h 4c'), digit: 8, kind: 'pok', times: 2, bonus: 'pair' }, null],
    yours: { cards: parseCards('2s 3s'), digit: 5, kind: 'plain', times: 2, bonus: 'suit' },
    can: { draw: true, stand: true, open: [] },
  });
  assert.equal(view(state, 0).can, null);
});

/** Everything the table tells about itself while this seat is looking. */
const told = (state: PokdengState, seat: number) => ({
  view: pokdeng.view(state, seat),
  happened: state.happened,
  turn: pokdeng.turnOf(state),
  asked: pokdeng.waitingFor(state),
  time: state.hands.map((_, other) => pokdeng.seconds(state, other)),
  shows: pokdeng.shows!(state),
  pause: pokdeng.pause(state),
  result: pokdeng.result(state),
});
const same = (one: PokdengState, two: PokdengState, but: number) => {
  for (const seat of one.hands.keys()) if (seat !== but) assert.deepEqual(told(one, seat), told(two, seat), `seat ${seat} can tell what seat ${but} holds`);
};
const everyMove = (seats: number): PokdengMove[] => [
  ...(['draw', 'stand', 'openAll'] as const).map((t) => ({ t })),
  ...Array.from({ length: seats + 1 }, (_, seat) => ({ t: 'open' as const, seat })),
];
/**
 * Two tables that differ only in what `owner` holds face down. The others are shown the same at both, are refused the
 * same, and still see the same after any move that anybody can make, unless the rules turn that hand up.
 */
function nobodyCanTell(one: PokdengState, two: PokdengState, owner: number): void {
  same(one, two, owner);
  for (const seat of one.hands.keys())
    for (const move of everyMove(one.hands.length)) {
      const [first, second] = [apply(one, seat, move), apply(two, seat, move)];
      if (first.ok && second.ok) {
        if (!first.state.open[owner] && !second.state.open[owner]) same(first.state, second.state, owner);
      } else assert.deepEqual(first, second, `seat ${seat}: ${JSON.stringify(move)}`);
    }
}

test('five times or nothing: before it is opened, a hand on three cards looks like any other', () => {
  const [alike, nothing] = ['7s', '6s'].map((third) => {
    const start = dealt(['Kd 5c', '7h 7c', 'Kh 6c', '2d 3h'], third);
    const drawn = play(start, [1, 'draw']);
    const bank = play(drawn, [2, 'stand'], [3, 'stand']);
    return [drawn, bank, play(bank, [0, 2])];
  }) as [PokdengState[], PokdengState[]];
  assert.deepEqual([alike, nothing].map(([state]) => handOf(state!.hands[1]!).times), [5, 1]);
  for (const [i, state] of alike.entries()) {
    assert.equal(state.open[1], false);
    nobodyCanTell(state, nothing[i]!, 1);
  }
  // Only then does it come out.
  assert.deepEqual([alike, nothing].map((states) => paid(play(states[2]!, [0, 1]))[0]!.slice(0, 3)), [[0, 1, 50], [1, 0, 10]]);
});

/** The same table with other cards face down in front of this seat, exchanged for some that are not next in the pack. */
function twin(state: PokdengState, owner: number, random: () => number): PokdengState {
  const [pack, hand] = [[...state.pack], [...state.hands[owner]!]];
  for (const i of hand.keys()) {
    const other = 1 + Math.floor(random() * (pack.length - 1));
    [hand[i], pack[other]] = [pack[other]!, hand[i]!];
  }
  return { ...state, pack, hands: state.hands.map((held, seat) => (seat === owner ? hand : held)) };
}

test('at any moment of any round, a hand that is face down could be any other', () => {
  const bytes = bytesFrom(78);
  const random = () => bytes() / 256;
  let compared = 0;
  for (let seats = 3; seats <= 8; seats++)
    playOut(pokdeng, {
      seats,
      sessions: 2,
      seed: 200 + seats,
      after(state) {
        const owner = bytes() % seats;
        if (state.hands[owner]!.length === 0 || state.open[owner]) return;
        nobodyCanTell(state, twin(state, owner, random), owner);
        compared++;
      },
    });
  assert.ok(compared > 200, `${compared}`);
});

test('nobody can tell what comes next in the pack', () => {
  const state = dealt(['Kd 5c', '7h 7c', 'Kh 6c']);
  const turned = { ...state, pack: [...state.pack].reverse() };
  for (const seat of [0, 1, 2]) assert.deepEqual(told(state, seat), told(turned, seat));
});

// --- As a game like all others ---

/** A screen that knows no more than what `happened` has told it. */
interface Screen {
  points: number[];
  counts: number[];
  open: (Card[] | null)[];
}
function follow(screen: Screen, events: readonly PokdengEvent[]): void {
  for (const event of events) {
    if (event.type === 'deal') {
      for (const seat of event.order) screen.counts[seat] = event.each;
      screen.open = screen.open.map(() => null);
    } else if (event.type === 'draw') {
      screen.counts[event.seat] = event.held;
      if (event.card !== null) screen.open[event.seat]!.push(event.card);
    } else if (event.type === 'show') screen.open[event.seat] = [...event.cards];
    else if (event.type === 'pay') {
      screen.points[event.from]! -= event.points;
      screen.points[event.to]! += event.points;
    }
  }
}

test('it plays out with any number of people: points add up to nothing, no card is there twice, and what happened tells it all', () => {
  for (let seats = pokdeng.seats.min; seats <= pokdeng.seats.max; seats++) {
    const none = () => new Array<number>(seats).fill(0);
    let screen: Screen = { points: none(), counts: none(), open: none().map(() => null) };
    const ends = playOut(pokdeng, {
      seats,
      sessions: 10,
      seed: seats,
      after(state) {
        assert.equal(sum(state.points), 0);
        assert.equal(sum(state.changes), 0);
        assert.ok(state.hands.every((hand) => hand.length === 2 || hand.length === 3));
        if (!needsDeal(state) && !result(state)) assert.equal(new Set([...state.hands.flat(), ...state.pack]).size, 52);
        // The first deal of a session starts a new screen.
        if (state.seq === 1) screen = { points: none(), counts: none(), open: none().map(() => null) };
        follow(screen, state.happened);
        const seen = view(state, 0);
        assert.deepEqual(screen, { points: seen.points, counts: seen.counts, open: seen.open.map((hand) => hand && hand.cards) });
      },
    });
    for (const state of ends) assert.deepEqual([state.round, state.open.every(Boolean)], [state.rounds, true], 'at the end every card lies open');
  }
});

test('options and moves are read from anything at all', () => {
  assert.deepEqual(pokdeng.readOptions(null), { seconds: 15 });
  assert.deepEqual(pokdeng.readOptions({ seconds: 10, more: 1 }), { seconds: 10 });
  assert.deepEqual(pokdeng.readOptions({ seconds: '10' }), { seconds: 15 });
  for (const t of ['draw', 'stand', 'openAll']) assert.deepEqual(pokdeng.readMove({ t, seat: 1 }), { t });
  assert.deepEqual(pokdeng.readMove({ t: 'open', seat: 2, more: 1 }), { t: 'open', seat: 2 });
  for (const raw of [{ t: 'open' }, { t: 'open', seat: '2' }, { t: 'run' }, 'draw', null, ['draw']]) assert.equal(pokdeng.readMove(raw), null);
});

test('fifteen seconds for a card and for the banker, and six between rounds', () => {
  const start = dealt(['Kd 5c', '7h 7c', 'Kh 6c']);
  const bank = play(start, [1, 'stand'], [2, 'stand']);
  assert.deepEqual([start, bank].map((state) => pokdeng.seconds(state, pokdeng.waitingFor(state)[0]!)), [15, 15]);
  assert.equal(pokdeng.seconds({ ...bank, options: { seconds: 25 } }, 0), 25);
  assert.deepEqual([pokdeng.pause(create({}, 4)), pokdeng.pause(play(bank, [0, 'openAll']))], [0, 6]);
  assert.ok(pokdeng.shows!(play(bank, [0, 'openAll'])) > pokdeng.shows!(play(bank, [0, 1])));
  assert.deepEqual([pokdeng.id, pokdeng.seats], ['pokdeng', { min: 3, max: 8, fillTo: 4 }]);
});
