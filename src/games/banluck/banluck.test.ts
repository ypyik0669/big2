import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { apply, auto, choices, create, deal, needsDeal, result, specialOf, totalOf, view, waitingFor, type BanluckEvent, type BanluckMove, type BanluckState } from './banluck.ts';
import { banluck } from './index.ts';

/**
 * A round just dealt with seat 0 as banker: their two cards first, then those of seat 1, 2 and so on. `next` are the
 * cards that will be taken, in that order, and the rest of the pack follows.
 */
function dealt([banker, ...players]: string[], next = '', change: Partial<BanluckState> = {}): BanluckState {
  const front = parseCards([...players, banker, next].join(' '));
  assert.equal(new Set(front).size, front.length, 'no card twice');
  const rest = fullDeck().filter((card) => !front.includes(card));
  return deal({ ...create({}, players.length + 1), ...change }, () => 0, [...front, ...rest]);
}
const ok = (state: BanluckState, seat: number, move: BanluckMove): BanluckState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
/** Several moves in a row, each a seat and what it does. A number instead of a word: the banker opens that seat. */
type Step = [seat: number, does: Exclude<BanluckMove['t'], 'open'> | number];
const play = (state: BanluckState, ...steps: Step[]): BanluckState =>
  steps.reduce((before, [seat, does]) => ok(before, seat, typeof does === 'number' ? { t: 'open', seat: does } : { t: does }), state);
/** Nobody runs. */
const allStay = (state: BanluckState): BanluckState => waitingFor(state).reduce((before, seat) => ok(before, seat, { t: 'stay' }), state);
/** Nobody runs, seat 1 takes these cards, and then every player stands. */
function bankersTurn(hands: string[], taken = '', next = ''): BanluckState {
  let state = allStay(dealt(hands, `${taken} ${next}`));
  for (const _ of parseCards(taken)) state = ok(state, 1, { t: 'draw' });
  return waitingFor(state).reduce((before, seat) => ok(before, seat, { t: 'stand' }), state);
}
const card = (text: string): Card => parseCards(text)[0]!;
const types = (state: BanluckState) => state.happened.map(({ type }) => type);
const paid = (state: BanluckState) => state.happened.flatMap((event) => (event.type === 'pay' ? [[event.from, event.to, event.points, event.times, event.why]] : []));
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

// --- What cards are worth ---

test('an ace counts less the more cards there are, and the best total up to 21 is the one that counts', () => {
  const totals: [string, number][] = [
    ['Ad 5c', 16],
    ['Ad 4c', 15],
    ['Ad 2c 8h', 20],
    ['Ad 5c Kh', 16],
    ['5d Ac Ah', 16],
    ['Ad 2c 4h', 16],
    ['Ad 2c 4h 9s', 16],
    ['Ad 2c 3h 4s', 10],
    ['Ad Ac 2h 3s 4d', 11],
    ['2d 3c 4h 5s 6d', 20],
    ['Ad 9c', 20],
    ['Ad Qc', 21],
    ['Ad Kc Qh', 21],
    ['10d Jc', 20],
    ['Kd 6c Jh', 26],
    ['Ad 9c 8h 7s', 25],
    // Eleven and ten: two aces are the best hand there is, not one that is over.
    ['Ad Ac', 21],
  ];
  for (const [cards, total] of totals) assert.equal(totalOf(parseCards(cards)), total, cards);
});

test('four kinds of hand have a name of their own', () => {
  const named = { 'Ad Ac': 'banban', 'Ad 10c': 'banluck', 'Jd Ac': 'banluck', 'Ad Qc': 'banluck', 'Kd Ac': 'banluck', '7d 7c 7h': 'sevens', '2d 3c 4h 5s 6d': 'dragon', 'Ad 2c 3h 5s Kd': 'dragon' };
  for (const [cards, name] of Object.entries(named)) assert.equal(specialOf(parseCards(cards)), name, cards);
  for (const cards of ['Ad 9c', '7d 7c', 'Kd Qc', 'Ad Kc Qh', '7d 7c 6h', '2d 3c 4h 5s', '2d 3c 4h 5s Kd']) assert.equal(specialOf(parseCards(cards)), null, cards);
});

// --- The deal ---

test('everybody gets two cards face down, from the left of the banker on and the banker last', () => {
  const start = create({}, 4);
  assert.ok(needsDeal(start));
  assert.deepEqual(waitingFor(start), []);
  const state = dealt(['Kd 8c', '10h 5c', '9d 9c', '7d 7c']);
  assert.deepEqual(state.happened, [{ type: 'deal', round: 1, banker: 0, order: [1, 2, 3, 0], each: 2 }]);
  assert.deepEqual(state.hands, ['Kd 8c', '10h 5c', '9d 9c', '7d 7c'].map(parseCards));
  assert.deepEqual(state.open, [false, false, false, false]);
  assert.throws(() => deal(state, () => 0), 'one deal a round');
});

test('one whole pack is shuffled for every round, and the same bytes give the same cards', () => {
  const [one, two] = [deal(create({}, 8), bytesFrom(4)), deal(create({}, 8), bytesFrom(4))];
  assert.deepEqual(one, two);
  assert.equal(new Set([...one.hands.flat(), ...one.pack]).size, 52);
  assert.notDeepEqual(deal(create({}, 8), bytesFrom(5)).hands, one.hands);
});

test('with any number of people everybody is banker equally often', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map((seats) => create({}, seats).rounds), [9, 8, 10, 6, 7, 8]);
  for (const seats of [2, 9]) assert.throws(() => create({}, seats), String(seats));
});

// --- Running with 15 ---

test('any two cards worth 15 may run, and nothing else', () => {
  const mayRun = (cards: string) => choices(dealt(['Kd 8d', cards, '9d 9s']), 1)!.run;
  for (const cards of ['10h 5c', 'Qh 5c', '9h 6c', '8h 7c', 'Ah 4c']) assert.equal(mayRun(cards), true, cards);
  for (const cards of ['Ah 5c', '10h 6c', '10h 4c', '7h 7c', 'Ah Ac', 'Ah Kc']) assert.equal(mayRun(cards), false, cards);
  assert.deepEqual(apply(dealt(['Kd 8d', 'Ah 5c', '9d 9s']), 1, { t: 'run' }), { ok: false, error: 'not_allowed' });
  assert.equal(choices(dealt(['Ah 4c', '10h 5c', '9d 9s']), 0)!.run, true, 'the banker too');
});

test('everybody is asked about running, and no answer is known before the last one is in', () => {
  const start = dealt(['Kd 8c', '10h 5c', '9d 9c', '2d 3c']);
  assert.deepEqual([start.phase, waitingFor(start), banluck.turnOf(start)], ['run', [0, 1, 2, 3], null]);
  const before = [0, 2, 3].map((seat) => view(start, seat));
  const state = play(start, [1, 'run']);
  assert.deepEqual([state.happened, waitingFor(state)], [[], [0, 2, 3]]);
  assert.deepEqual([0, 2, 3].map((seat) => view(state, seat)), before);
  assert.deepEqual([view(state, 1).can, view(state, 1).answer], [null, 'run'], 'only they know what they have said');
  assert.deepEqual(apply(state, 1, { t: 'stay' }), { ok: false, error: 'not_your_turn' }, 'and they may not change their mind');
});

test('a player who runs shows the 15 and is out of the round for nothing', () => {
  const state = play(dealt(['Kd 8c', '10h 5c', '9d 9c']), [2, 'stay'], [1, 'run'], [0, 'stay']);
  assert.deepEqual(state.happened, [
    { type: 'run', seat: 1 },
    { type: 'show', seat: 1, by: null, cards: parseCards('10h 5c'), total: 15, special: null },
  ]);
  assert.deepEqual([state.phase, state.status, waitingFor(state)], ['draw', ['in', 'ran', 'in'], [2]]);
  const bank = play(state, [2, 'stand']);
  assert.deepEqual(choices(bank, 0)!.open, [2]);
  assert.deepEqual(play(bank, [0, 'openAll']).points, [0, 0, 0]);
  // Not even a banker with two aces is paid by somebody who has run.
  assert.deepEqual(play(dealt(['Ad Ac', '10h 5c', '9d 9c']), [0, 'stay'], [1, 'run'], [2, 'stay']).points, [30, 0, -30]);
});

test('if the banker runs, the round does not count and nobody learns what the others held', () => {
  const state = play(dealt(['10d 5c', 'Ah Ac', '9h 6c']), [1, 'stay'], [2, 'run'], [0, 'run']);
  assert.deepEqual(state.happened, [
    { type: 'run', seat: 0 },
    { type: 'show', seat: 0, by: null, cards: parseCards('10d 5c'), total: 15, special: null },
    { type: 'void', round: 1 },
  ]);
  assert.deepEqual([state.points, state.specials, state.open], [[0, 0, 0], [0, 0, 0], [true, false, false]]);
  assert.deepEqual([needsDeal(state), waitingFor(state), banluck.pause(state)], [true, [], 6]);
  const again = deal(state, bytesFrom(3));
  assert.deepEqual([again.round, again.banker, again.phase], [1, 0, 'run']);
});

test('the banker may run once in a turn as banker', () => {
  const ran = play(dealt(['10d 5c', '10h 6h', '9h 9c']), [1, 'stay'], [2, 'stay'], [0, 'run']);
  const pack = [...parseCards('10h 6h 9h 9c 10d 5c'), ...fullDeck().filter((other) => !parseCards('10h 6h 9h 9c 10d 5c').includes(other))];
  const again = deal(ran, () => 0, pack);
  assert.deepEqual([again.hands[0], choices(again, 0)!.run, auto(again, 0)], [parseCards('10d 5c'), false, { t: 'stay' }]);
  assert.deepEqual(apply(again, 0, { t: 'run' }), { ok: false, error: 'not_allowed' });
  // The next banker has not run yet: seats 2 and 0 come first now, and seat 1 holds 10-5.
  const played = play(allStay(again), [1, 'stand'], [2, 'stand'], [0, 'draw']);
  const after = needsDeal(played) ? played : play(played, [0, 'openAll']);
  const next = deal(after, () => 0, pack);
  assert.deepEqual([next.round, next.banker, choices(next, 1)!.run], [2, 1, true]);
});

test('whoever does not answer runs with 15, and stays with anything else', () => {
  const state = dealt(['Ad 4c', '10h 5c', '9d 9c']);
  assert.deepEqual([0, 1, 2].map((seat) => auto(state, seat).t), ['run', 'run', 'stay']);
});

// --- Two aces and ban luck ---

test('a banker with two aces is paid three times by everybody but another pair of aces', () => {
  const state = allStay(dealt(['Ad Ac', 'Ah As', '10d 10c', 'Kd 7c']));
  assert.deepEqual(state.points, [60, 0, -30, -30]);
  assert.deepEqual(paid(state), [[2, 0, 30, 3, 'banban'], [3, 0, 30, 3, 'banban']]);
  assert.ok(state.happened.some((event) => event.type === 'even' && event.seat === 1 && event.why === 'banban'));
  assert.deepEqual([needsDeal(state), state.open], [true, [true, true, true, true]], 'and the round is over');
  assert.deepEqual(allStay(dealt(['Ad Ac', 'Ah Kc', '10d 10c'])).points, [60, -30, -30], 'ban luck is no help against that');
});

test('a banker with ban luck loses to two aces, is level with ban luck and is paid double by the rest', () => {
  const state = allStay(dealt(['Ad Kc', 'Ah As', 'Ac Jh', '10h 10c']));
  assert.deepEqual(state.points, [-10, 30, 0, -20]);
  assert.deepEqual(paid(state), [[0, 1, 30, 3, 'banban'], [3, 0, 20, 2, 'banluck']]);
  assert.ok(needsDeal(state));
});

test('two aces are paid three times and ban luck twice, at once, while the others play on', () => {
  const state = allStay(dealt(['Kd 8c', 'Ah As', 'Ac Jh', '10h 10c']));
  assert.deepEqual(state.happened, [
    { type: 'show', seat: 1, by: null, cards: parseCards('Ah As'), total: 21, special: 'banban' },
    { type: 'pay', from: 0, to: 1, points: 30, times: 3, why: 'banban' },
    { type: 'show', seat: 2, by: null, cards: parseCards('Ac Jh'), total: 21, special: 'banluck' },
    { type: 'pay', from: 0, to: 2, points: 20, times: 2, why: 'banluck' },
  ]);
  assert.deepEqual([state.phase, waitingFor(state), state.open], ['draw', [3], [false, true, true, false]]);
  assert.deepEqual(choices(play(state, [3, 'stand']), 0)!.open, [3]);
});

test('with nobody left to play against, the round ends without the banker', () => {
  const state = play(dealt(['Kd 5c', 'Ah As', '10h 5h']), [0, 'stay'], [1, 'stay'], [2, 'run']);
  assert.deepEqual([state.points, needsDeal(state)], [[-30, 30, 0], true]);
  assert.deepEqual(types(state), ['run', 'show', 'show', 'pay', 'show', 'end']);
});

// --- The players' cards ---

test('below 16 a card has to be taken, from 16 to 21 it may be, and over 21 there is nothing left but to stand', () => {
  const may = (cards: string, taken = '') => {
    let state = allStay(dealt(['Kd 8d', cards, '9d 9s'], taken));
    for (const _ of parseCards(taken)) state = ok(state, 1, { t: 'draw' });
    const { draw, stand } = choices(state, 1)!;
    for (const [t, allowed] of [['draw', draw], ['stand', stand]] as const) assert.equal(apply(state, 1, { t }).ok, allowed, `${cards} ${taken}: ${t}`);
    return `${draw ? 'draw' : ''} ${stand ? 'stand' : ''}`.trim();
  };
  assert.equal(may('10h 5c'), 'draw');
  assert.equal(may('10h 6c'), 'draw stand');
  assert.equal(may('10h Jc'), 'draw stand');
  assert.equal(may('10h 5c', '6s'), 'draw stand');
  assert.equal(may('10h 6c', 'Ks'), 'stand');
  assert.equal(may('10h 2c', '3s 9h'), 'stand');
  assert.equal(may('2h 3c', '4s 5h'), 'draw');
  assert.equal(may('Ah 2c', '4s 9h'), 'draw stand');
});

test('the players take cards at the same time, in whatever order they ask', () => {
  const start = allStay(dealt(['Kd 8c', '10h 2c', '9d 2d', '5h 6c'], '9h 8h 10s'));
  assert.deepEqual([start.phase, waitingFor(start), banluck.turnOf(start)], ['draw', [1, 2, 3], null]);
  const state = play(start, [3, 'draw'], [1, 'draw'], [2, 'draw']);
  assert.deepEqual(state.hands.slice(1).map((hand) => hand[2]), ['8h', '10s', '9h'].map(card));
  assert.deepEqual(state.happened, [{ type: 'draw', seat: 2, held: 3, card: null }], 'everybody sees that, and nobody which');
  const stood = play(state, [2, 'stand'], [3, 'stand']);
  assert.deepEqual([stood.happened, waitingFor(stood), stood.phase], [[{ type: 'stand', seat: 3 }], [1], 'draw'], 'the banker waits for the last of them');
  assert.deepEqual(apply(stood, 3, { t: 'draw' }), { ok: false, error: 'not_your_turn' });
  const bank = play(stood, [1, 'stand']);
  assert.deepEqual([bank.phase, waitingFor(bank), banluck.turnOf(bank)], ['bank', [0], 0]);
});

test('a third seven is shown at once and paid seven times', () => {
  const state = play(allStay(dealt(['Kd 8c', '7h 7c', '9d 9c'], '7s')), [1, 'draw']);
  assert.deepEqual(state.happened, [
    { type: 'draw', seat: 1, held: 3, card: null },
    { type: 'show', seat: 1, by: null, cards: parseCards('7h 7c 7s'), total: 21, special: 'sevens' },
    { type: 'pay', from: 0, to: 1, points: 70, times: 7, why: 'sevens' },
  ]);
  assert.deepEqual([state.points, waitingFor(state)], [[-70, 70, 0], [2]]);
});

test('for a fifth card the four are turned up and the last is dealt face up: up to 21 is paid twice, over 21 pays twice', () => {
  const fifth = (taken: string) => play(allStay(dealt(['Kd 8c', '2h 3c', '9d 9c'], taken)), [1, 'draw'], [1, 'draw'], [1, 'draw']);
  const dragon = fifth('4s 5h 6d');
  assert.deepEqual(dragon.happened, [
    { type: 'show', seat: 1, by: null, cards: parseCards('2h 3c 4s 5h'), total: 14, special: null },
    { type: 'draw', seat: 1, held: 5, card: card('6d') },
    // Four of them lay open already. Now they are a hand with a name, and are shown as that.
    { type: 'show', seat: 1, by: null, cards: parseCards('2h 3c 4s 5h 6d'), total: 20, special: 'dragon' },
    { type: 'pay', from: 0, to: 1, points: 20, times: 2, why: 'dragon' },
  ]);
  assert.deepEqual([dragon.points, waitingFor(dragon)], [[-20, 20, 0], [2]]);
  const over = fifth('4s 5h Kh');
  assert.deepEqual([over.points, over.happened.at(-1)], [[20, -20, 0], { type: 'pay', from: 1, to: 0, points: 20, times: 2, why: 'fiveOver' }]);
  assert.deepEqual(types(over), ['show', 'draw', 'pay'], 'five cards that are over have no name, and are not shown again');
});

test('for somebody whose time is up cards are taken up to 16, and no more', () => {
  const start = allStay(dealt(['Kd 8c', '10h 2c', '9d 9c'], '3h Ks'));
  assert.deepEqual([auto(start, 1), auto(start, 2)], [{ t: 'draw' }, { t: 'stand' }]);
  const state = play(start, [1, 'draw']);
  assert.deepEqual(auto(state, 1), { t: 'draw' });
  assert.deepEqual(auto(play(state, [1, 'draw']), 1), { t: 'stand' }, 'over 21 like anybody else');
});

// --- The banker's turn ---

test('below 16 the banker has to take a card and may open nobody', () => {
  const state = bankersTurn(['9d 4c', '10h 6h', '9h 9c'], '', '5h');
  assert.deepEqual(choices(state, 0), { run: false, stay: false, draw: true, stand: false, open: [] });
  for (const move of [{ t: 'open', seat: 1 }, { t: 'openAll' }, { t: 'stand' }] as const) assert.deepEqual(apply(state, 0, move), { ok: false, error: 'not_allowed' });
  assert.deepEqual(auto(state, 0), { t: 'draw' });
  const after = play(state, [0, 'draw']);
  assert.deepEqual(after.happened, [{ type: 'draw', seat: 0, held: 3, card: null }], 'still face down');
  assert.deepEqual([choices(after, 0)!.open, auto(after, 0)], [[1, 2], { t: 'openAll' }]);
});

test('from 16 on the banker opens one, takes a card or opens everybody, in any order', () => {
  // 17 beats the three cards of seat 1, then a 3 makes it 20 for the others.
  const state = bankersTurn(['10d 7c', '6h 5h', '9h 9c', 'Kh Qc'], '5s', '3h');
  const one = play(state, [0, 1]);
  assert.deepEqual(one.happened, [
    { type: 'show', seat: 0, by: null, cards: parseCards('10d 7c'), total: 17, special: null },
    { type: 'show', seat: 1, by: 0, cards: parseCards('6h 5h 5s'), total: 16, special: null },
    { type: 'pay', from: 1, to: 0, points: 10, times: 1, why: 'higher' },
  ]);
  assert.deepEqual([one.phase, one.status, waitingFor(one)], ['bank', ['in', 'settled', 'stood', 'stood'], [0]]);
  const more = play(one, [0, 'draw']);
  assert.deepEqual(more.happened, [{ type: 'draw', seat: 0, held: 3, card: card('3h') }], 'once they lie open, so do the cards that follow');
  const all = play(more, [0, 'openAll']);
  assert.deepEqual(all.points, [20, -10, -10, 0], 'whoever has been opened is not touched again');
  assert.deepEqual(types(all), ['show', 'pay', 'show', 'even', 'end']);
  assert.ok(needsDeal(all));
});

test('whoever is over 21 pays when opened, the higher total wins, and equal totals pay nothing', () => {
  const opened = (cards: string, taken = '') => play(bankersTurn(['10d 8c', cards, '9h 9c'], taken), [0, 1]);
  assert.deepEqual(paid(opened('10h 6h', 'Kh')), [[1, 0, 10, 1, 'over']]);
  assert.deepEqual(paid(opened('10h 7h')), [[1, 0, 10, 1, 'higher']]);
  assert.deepEqual(paid(opened('10h 9d')), [[0, 1, 10, 1, 'higher']]);
  assert.deepEqual(paid(opened('10h 5h', '6s')), [[0, 1, 10, 1, 'higher']], 'an ordinary 21 is worth no more');
  assert.deepEqual(opened('10h 8h').happened.at(-1), { type: 'even', seat: 1, why: 'equal' });
});

test('nobody can be opened who has run, been paid or been opened, nor the banker', () => {
  const start = play(dealt(['10d 8c', '10h 5c', 'Ah Kh', '9h 9c', '9s 8s']), [1, 'run'], [0, 'stay'], [2, 'stay'], [3, 'stay'], [4, 'stay']);
  const state = play(start, [3, 'stand'], [4, 'stand'], [0, 3]);
  assert.deepEqual(choices(state, 0)!.open, [4]);
  for (const seat of [0, 1, 2, 3, 5, -1, 0.5, NaN]) assert.deepEqual(apply(state, 0, { t: 'open', seat }), { ok: false, error: 'not_allowed' }, String(seat));
  assert.deepEqual(apply(state, 4, { t: 'openAll' }), { ok: false, error: 'not_your_turn' }, 'and only the banker opens');
  const end = play(state, [0, 4]);
  assert.deepEqual([needsDeal(end), end.points], [true, [-10, 0, 20, 0, -10]], 'with the last one the round is over');
});

test('a banker over 21 on three or four cards pays those who stand, and not those who are over as well', () => {
  const state = play(bankersTurn(['10d 6d', '10h 6h', '9h 9c', '10s 7s'], 'Kh', 'Qh'), [0, 'draw']);
  assert.deepEqual(state.points, [-20, 0, 10, 10]);
  assert.deepEqual(paid(state), [[0, 2, 10, 1, 'over'], [0, 3, 10, 1, 'over']]);
  assert.deepEqual(state.happened.find((event) => event.type === 'even'), { type: 'even', seat: 1, why: 'over' });
  assert.deepEqual(types(state), ['draw', 'show', 'show', 'even', 'show', 'pay', 'show', 'pay', 'end']);
  // Somebody opened before that keeps what came of it.
  const opened = play(bankersTurn(['10d 6d', '10h 6h', '9h 9c', '10s 7s'], 'Kh', 'Qh'), [0, 1], [0, 'draw']);
  assert.deepEqual(opened.points, [-10, -10, 10, 10]);
});

test('a banker over 21 on five cards pays double', () => {
  const state = play(bankersTurn(['2d 3d', '10h 6h', '9h 9c'], 'Kh', '4d 5d Qh'), [0, 'draw'], [0, 'draw'], [0, 'draw']);
  assert.deepEqual([state.points, paid(state)], [[-20, 0, 20], [[0, 2, 20, 2, 'fiveOver']]]);
  assert.deepEqual(state.happened.slice(0, 2), [
    { type: 'show', seat: 0, by: null, cards: parseCards('2d 3d 4d 5d'), total: 14, special: null },
    { type: 'draw', seat: 0, held: 5, card: card('Qh') },
  ]);
});

test('a banker with five cards up to 21 is paid double by everybody left, and with three sevens seven times', () => {
  const dragon = play(bankersTurn(['2d 3d', '10h 6h', '10s Js'], 'Kh', '4d 5d 6d'), [0, 'draw'], [0, 'draw'], [0, 'draw']);
  assert.deepEqual([dragon.points, dragon.specials], [[40, -20, -20], [1, 0, 0]]);
  const sevens = play(bankersTurn(['7d 7c', '10h 6h', '10s Js'], 'Kh', '7h'), [0, 'draw']);
  assert.deepEqual([sevens.points, sevens.specials], [[140, -70, -70], [1, 0, 0]]);
  assert.deepEqual(paid(sevens), [[1, 0, 70, 7, 'sevens'], [2, 0, 70, 7, 'sevens']]);
});

test('for a banker whose time is up cards are taken up to 16, and then everybody is opened', () => {
  const state = bankersTurn(['10d 2d', '10h 6h', '9h 9c'], '', '4c');
  assert.deepEqual(auto(state, 0), { t: 'draw' });
  assert.deepEqual(auto(play(state, [0, 'draw']), 0), { t: 'openAll' });
});

// --- Rounds and the end ---

test('the bank moves one seat on after every round that was played, and after the last the session is over', () => {
  const bytes = bytesFrom(8);
  let state = create({}, 5);
  const bankers: number[] = [];
  while (!result(state)) {
    if (needsDeal(state)) {
      state = deal(state, bytes);
      bankers[state.round - 1] = state.banker;
    } else state = ok(state, waitingFor(state)[0]!, auto(state, waitingFor(state)[0]!));
  }
  assert.deepEqual(bankers, [0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
  assert.deepEqual(types(state).slice(-2), ['end', 'over']);
  assert.deepEqual(apply(state, 0, { t: 'draw' }), { ok: false, error: 'game_over' });
});

test('what a round has brought stays on the table until the next deal', () => {
  const state = play(bankersTurn(['10d 8c', '10h 6h', '9h 9c'], 'Kh'), [0, 'openAll']);
  assert.deepEqual([state.phase, state.round, state.banker, state.changes], ['deal', 1, 0, [10, -10, 0]]);
  assert.deepEqual(state.happened.at(-1), { type: 'end', round: 1, changes: [10, -10, 0] });
  assert.deepEqual(view(state, 2).open.map((hand) => hand?.total), [18, 26, 18]);
  const next = deal(state, bytesFrom(2));
  assert.deepEqual([next.round, next.banker, next.changes, next.points], [2, 1, [0, 0, 0], [10, -10, 0]]);
});

test('most points win; a tie goes to whoever had more hands with a name, and is shared after that', () => {
  const over = { ...create({}, 4), phase: 'over' as const, points: [20, -40, 20, 0], specials: [0, 3, 1, 1] };
  assert.deepEqual(result(over), { places: [1, 3, 0, 2], points: [20, -40, 20, 0] });
  assert.deepEqual(result({ ...over, specials: [1, 3, 1, 1] })!.places, [0, 3, 0, 2]);
  assert.equal(result(create({}, 4)), null);
});

// --- What everybody sees ---

test('everybody sees the table, and of the cards their own and those that lie open', () => {
  const state = allStay(dealt(['Kd 8c', '10h 6c', 'Ah Jc', '2d 3c']));
  assert.deepEqual(view(state, 1), {
    yourSeat: 1,
    phase: 'draw',
    round: 1,
    rounds: 8,
    banker: 0,
    bankerRan: false,
    points: [-20, 0, 20, 0],
    changes: [-20, 0, 20, 0],
    specials: [0, 0, 0, 0],
    status: ['in', 'in', 'settled', 'in'],
    counts: [2, 2, 2, 2],
    open: [null, null, { cards: parseCards('Ah Jc'), total: 21, special: 'banluck' }, null],
    yours: { cards: parseCards('10h 6c'), total: 16, special: null },
    answer: null,
    can: { run: false, stay: false, draw: true, stand: true, open: [] },
  });
  assert.equal(view(state, 0).can, null);
});

/** Everything the table tells about itself while this seat is looking. */
const told = (state: BanluckState, seat: number) => ({
  view: banluck.view(state, seat),
  happened: state.happened,
  turn: banluck.turnOf(state),
  asked: banluck.waitingFor(state),
  time: state.hands.map((_, other) => banluck.seconds(state, other)),
  shows: banluck.shows!(state),
  pause: banluck.pause(state),
  result: banluck.result(state),
});
const same = (one: BanluckState, two: BanluckState, but: number) => {
  for (const seat of one.hands.keys()) if (seat !== but) assert.deepEqual(told(one, seat), told(two, seat), `seat ${seat} can tell what seat ${but} holds`);
};
const everyMove = (seats: number): BanluckMove[] => [
  ...(['run', 'stay', 'draw', 'stand', 'openAll'] as const).map((t) => ({ t })),
  ...Array.from({ length: seats + 1 }, (_, seat) => ({ t: 'open' as const, seat })),
];
/**
 * Two tables that differ only in what `owner` holds face down. The others are shown the same at both, are refused the
 * same, and still see the same after any move that anybody can make, unless the rules turn that hand up.
 */
function nobodyCanTell(one: BanluckState, two: BanluckState, owner: number): void {
  same(one, two, owner);
  for (const seat of one.hands.keys())
    for (const move of everyMove(one.hands.length)) {
      const [first, second] = [apply(one, seat, move), apply(two, seat, move)];
      if (first.ok && second.ok) {
        if (!first.state.open[owner] && !second.state.open[owner]) same(first.state, second.state, owner);
      } else if (seat !== owner) assert.deepEqual(first, second, `seat ${seat}: ${JSON.stringify(move)}`);
    }
}

test('going over 21 on three or four cards looks like any other hand, to the banker as well', () => {
  const [fine, over] = ['2s 2h', 'Ks 2h'].map((next) => {
    const start = allStay(dealt(['9d 8c', '10h 6c', '9h 9c', '10c 7s'], next));
    const drawn = play(start, [1, 'draw']);
    const stood = play(drawn, [1, 'stand']);
    const bank = play(stood, [2, 'stand'], [3, 'stand']);
    return [drawn, stood, bank, play(bank, [0, 2]), play(bank, [0, 2], [0, 'draw'])];
  }) as [BanluckState[], BanluckState[]];
  assert.deepEqual([fine, over].map(([state]) => totalOf(state!.hands[1]!)), [18, 26]);
  for (const [i, state] of fine.entries()) {
    assert.equal(over[i]!.open[1], false);
    nobodyCanTell(state, over[i]!, 1);
  }
  // Only then does it come out.
  assert.deepEqual([fine, over].map((states) => paid(play(states[3]!, [0, 1]))[0]!.slice(0, 2)), [[0, 1], [1, 0]]);
});

test('holding 15, and what is made of it, looks like any other hand while the others are being asked', () => {
  const [fifteen, twenty, aces] = ['10h 5c', '10h Jh', 'Ah Ac'].map((cards) => dealt(['9d 8c', cards, '9h 9c'])) as [BanluckState, BanluckState, BanluckState];
  nobodyCanTell(fifteen, twenty, 1);
  nobodyCanTell(fifteen, aces, 1);
  same(play(fifteen, [1, 'run']), play(twenty, [1, 'stay']), 1);
  same(play(fifteen, [1, 'run'], [0, 'stay']), play(aces, [1, 'stay'], [0, 'stay']), 1);
  // Staying with 15 is a secret that lasts.
  same(play(allStay(fifteen), [1, 'draw']), play(allStay(dealt(['9d 8c', '10h 4c', '9h 9c'])), [1, 'draw']), 1);
});

/** The same table with other cards face down in front of this seat, exchanged for some that are not next in the pack. */
function twin(state: BanluckState, owner: number, random: () => number): BanluckState {
  const [pack, hand] = [[...state.pack], [...state.hands[owner]!]];
  for (const i of hand.keys()) {
    const other = 1 + Math.floor(random() * (pack.length - 1));
    [hand[i], pack[other]] = [pack[other]!, hand[i]!];
  }
  return { ...state, pack, hands: state.hands.map((held, seat) => (seat === owner ? hand : held)) };
}

test('at any moment of any round, a hand that is face down could be any other', () => {
  const bytes = bytesFrom(77);
  const random = () => bytes() / 256;
  let bluffs = 0;
  for (let seats = 3; seats <= 8; seats++)
    playOut(banluck, {
      seats,
      sessions: 1,
      seed: 100 + seats,
      after(state) {
        const owner = bytes() % seats;
        if (state.hands[owner]!.length === 0 || state.open[owner]) return;
        const other = twin(state, owner, random);
        if (totalOf(state.hands[owner]!) > 21 !== totalOf(other.hands[owner]!) > 21) bluffs++;
        nobodyCanTell(state, other, owner);
      },
    });
  assert.ok(bluffs > 40, `${bluffs} of them were over 21 at one table only`);
});

test('nobody can tell what comes next in the pack', () => {
  const state = allStay(dealt(['9d 8c', '10h 6c', '9h 9c']));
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
function follow(screen: Screen, events: readonly BanluckEvent[]): void {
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
  for (let seats = banluck.seats.min; seats <= banluck.seats.max; seats++) {
    const none = () => new Array<number>(seats).fill(0);
    let screen: Screen = { points: none(), counts: none(), open: none().map(() => null) };
    const ends = playOut(banluck, {
      seats,
      sessions: 6,
      seed: seats,
      after(state) {
        assert.equal(sum(state.points), 0);
        assert.equal(sum(state.changes), 0);
        assert.ok(state.hands.every((hand) => hand.length <= 5));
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
  assert.deepEqual(banluck.readOptions(null), { seconds: 15 });
  assert.deepEqual(banluck.readOptions({ seconds: 25, more: 1 }), { seconds: 25 });
  assert.deepEqual(banluck.readOptions({ seconds: 11 }), { seconds: 15 });
  for (const t of ['run', 'stay', 'draw', 'stand', 'openAll']) assert.deepEqual(banluck.readMove({ t, seat: 1 }), { t });
  assert.deepEqual(banluck.readMove({ t: 'open', seat: 2, more: 1 }), { t: 'open', seat: 2 });
  for (const raw of [{ t: 'open' }, { t: 'open', seat: '2' }, { t: 'pass' }, 'run', null, ['run']]) assert.equal(banluck.readMove(raw), null);
});

test('six seconds to run, fifteen to take cards or to open, and six between rounds', () => {
  const start = dealt(['10d 8c', '10h 6h', '9h 9c']);
  const drawing = allStay(start);
  const bank = play(drawing, [1, 'stand'], [2, 'stand']);
  assert.deepEqual([start, drawing, bank].map((state) => banluck.seconds(state, banluck.waitingFor(state)[0]!)), [6, 15, 15]);
  const slow = { ...bank, options: { seconds: 25 } };
  assert.deepEqual([banluck.seconds(slow, 0), banluck.seconds({ ...start, options: { seconds: 25 } }, 0)], [25, 6]);
  assert.deepEqual([banluck.pause(create({}, 4)), banluck.pause(play(bank, [0, 'openAll']))], [0, 6]);
  assert.deepEqual([banluck.id, banluck.seats], ['banluck', { min: 3, max: 8, fillTo: 4 }]);
});

test('clocks wait until everybody has seen the cards being dealt and turned up', () => {
  const start = dealt(['10d 8c', '10h 6h', '9h 9c']);
  const bank = play(allStay(start), [1, 'stand'], [2, 'stand']);
  const [one, all] = [play(bank, [0, 1]), play(bank, [0, 'openAll'])];
  const [deal, answer, first, last] = [start, play(start, [1, 'stay']), one, all].map((state) => banluck.shows!(state)) as [number, number, number, number];
  assert.ok(deal > 0 && first > 0 && last > first, `${[deal, first, last]}`);
  // Two cards each, and one's own last one is peeled up slowly: untouched, that takes about three seconds.
  assert.ok(deal >= 3, `${deal} s for the deal`);
  assert.equal(answer, 0, 'an answer about running is not shown at all');
});
