import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards, type Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { bytesFrom, playOut } from '../check.ts';
import { heightOf } from '../pokerhands.ts';
import { shuffled } from '../shuffle.ts';
import { chooseThirteenMove } from './bot.ts';
import { thirteen } from './index.ts';
import { apply, create, deal, needsDeal, result, specialOf, view, waitingFor, type ThirteenEvent, type ThirteenMove, type ThirteenState } from './thirteen.ts';

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** What a seat lays: 'front | middle | back', or thirteen cards that it shows as a special hand. */
const cardsIn = (text: string) => parseCards(text.replaceAll('|', ' '));
function moveOf(text: string): ThirteenMove {
  if (!text.includes('|')) return { t: 'special' };
  const [front, middle, back] = text.split('|').map(parseCards);
  return { t: 'arrange', front: front!, middle: middle!, back: back! };
}
/** A deal in which the seats hold these cards. */
function dealt(texts: string[], start?: ThirteenState): ThirteenState {
  const given = texts.flatMap(cardsIn);
  assert.equal(new Set(given).size, 13 * texts.length, 'thirteen each, and every card once');
  return deal(start ?? create({ seconds: 75 }, texts.length), () => 0, [...given, ...fullDeck().filter((card) => !given.includes(card))]);
}
const ok = (state: ThirteenState, seat: number, move: ThirteenMove): ThirteenState => {
  const done = apply(state, seat, move);
  assert.ok(done.ok, `seat ${seat} ${JSON.stringify(move)}: ${done.ok ? '' : done.error}`);
  return done.state;
};
/** The seats are dealt these cards and lay them like this. */
const played = (texts: string[], start?: ThirteenState) => texts.reduce((state, text, seat) => ok(state, seat, moveOf(text)), dealt(texts, start));
const refused = (state: ThirteenState, seat: number, move: ThirteenMove) => {
  const done = apply(state, seat, move);
  return done.ok ? 'accepted' : done.error;
};
const eventsOf = <T extends ThirteenEvent['type']>(state: ThirteenState, type: T) => state.happened.filter((event): event is Extract<ThirteenEvent, { type: T }> => event.type === type);

// --- Dealing and laying ---

test('everyone gets thirteen cards, and all are asked at once', () => {
  for (const seats of [2, 3, 4]) {
    const start = create({ seconds: 75 }, seats);
    assert.ok(needsDeal(start));
    assert.deepEqual(waitingFor(start), []);
    const state = deal(start, bytesFrom(seats));
    const all = Array.from({ length: seats }, (_, seat) => seat);
    assert.deepEqual(state.hands.map((hand) => hand.length), all.map(() => 13));
    assert.equal(new Set(state.hands.flat()).size, 13 * seats);
    assert.equal(needsDeal(state), false);
    assert.deepEqual(waitingFor(state), all);
    assert.deepEqual(state.happened, [{ type: 'deal', round: 1, to: all, cards: 13 }]);
  }
});

test('the same bytes give the same deal', () => {
  const one = deal(create({ seconds: 75 }, 4), bytesFrom(3));
  const two = deal(create({ seconds: 75 }, 4), bytesFrom(3));
  assert.deepEqual(one, two);
  assert.deepEqual([...one.hands.flat()].sort((a, b) => a - b), fullDeck());
  assert.notDeepEqual(one.hands, deal(create({ seconds: 75 }, 4), bytesFrom(4)).hands);
});

const EVEN = ['Kd 7c 5h | 9d 9c 6h 4s 2d | Jd Jc 8h 8s 3c', 'Ac 6d 4h | 10d 10c 7h 5s 2c | Qd Qc 9h 3s 4c'];

test('the others are told that somebody is ready, and nothing is compared before all are', () => {
  const state = ok(dealt(EVEN), 1, moveOf(EVEN[1]!));
  assert.deepEqual(state.happened, [{ type: 'ready', seat: 1 }]);
  assert.deepEqual(waitingFor(state), [0]);
  assert.deepEqual(view(state, 0).ready, [false, true]);
  assert.deepEqual([state.points, state.last], [[0, 0], null]);
  assert.equal(refused(state, 1, moveOf(EVEN[1]!)), 'not_your_turn');
});

const LOOSE = 'Kd Kc 5h | Ad Ac 3h 7s 9d | 2d 2c 2h 8s 8d';

test('a hand with the front stronger than the middle, or the middle than the back, is refused and says which', () => {
  const state = dealt([LOOSE, 'Kh Qd 7h | 9h 9s 4d 5s 6c | Jd Jc 10h 10s 3c']);
  assert.equal(refused(state, 0, moveOf('Ad Ac 5h | Kd Kc 3h 7s 9d | 2d 2c 2h 8s 8d')), 'front_over_middle');
  assert.equal(refused(state, 0, moveOf('5h 3h 7s | 2d 2c 2h 8s 8d | Ad Ac Kd Kc 9d')), 'middle_over_back');
  assert.equal(refused(state, 0, moveOf(LOOSE)), 'accepted');
});

test('between two equal pairs the other cards decide whether the front is too strong', () => {
  const state = dealt(['Kd Kc Ah | Kh Ks Qd 3c 2c | 5d 5c 5h 9s 9d', 'Qh 7h 6d | 8d 8c 4h 5s 2h | Jd Jc 10h 10s 3d']);
  assert.equal(refused(state, 0, moveOf('Kd Kc Ah | Kh Ks Qd 3c 2c | 5d 5c 5h 9s 9d')), 'front_over_middle');
  assert.equal(refused(state, 0, moveOf('Kd Kc 2c | Kh Ks Qd 3c Ah | 5d 5c 5h 9s 9d')), 'accepted');
});

test('two rows of the same strength may follow each other', () => {
  const twice = 'Ad Kc 2h | 4d 5c 6h 7s 8d | 4c 5h 6s 7d 8c';
  assert.equal(refused(dealt([twice, 'Qh 10h 3d | 9d 9c 2d 3s 5s | Jd Jc 10d 10s 3c']), 0, moveOf(twice)), 'accepted');
});

test('only your own thirteen cards can be laid, each once', () => {
  const state = dealt(EVEN);
  const say = (text: string) => refused(state, 0, moveOf(text));
  assert.equal(say('Kd 7c 5h | 9d 9c 6h 4s 2d | Jd Jc 8h 8s 4c'), 'not_your_cards', 'a card seat 1 holds');
  assert.equal(say('Kd 7c 5h | 9d 9c 6h 4s 2d | Jd Jc 8h 8s Kh'), 'not_your_cards', 'a card nobody holds');
  assert.equal(say('Kd 7c 5h | 9d 9c 6h 4s 2d | Jd Jc 8h 8s 8s'), 'not_your_cards', 'one card twice');
  assert.equal(say('Kd 7c | 9d 9c 6h 4s 2d | Jd Jc 8h 8s 3c'), 'not_your_cards', 'one card missing');
  assert.equal(say('Kd 7c 5h 2d | 9d 9c 6h 4s | Jd Jc 8h 8s 3c'), 'not_your_cards', 'rows of the wrong size');
});

// --- Comparing rows ---

test('every row goes to the stronger hand for one point', () => {
  const state = played(EVEN);
  assert.deepEqual(state.points, [-1, 1]);
  assert.deepEqual(state.last!.won, [
    { row: 'front', seat: 1, over: 0, points: 1 },
    { row: 'middle', seat: 1, over: 0, points: 1 },
    { row: 'back', seat: 0, over: 1, points: 1 },
  ]);
  assert.deepEqual(state.last!.payments, [{ from: 0, to: 1, points: 1, why: 'rows', full: 1 }]);
});

test('equal rows are worth nothing, whatever the suits', () => {
  const state = played(['Kd 7c 5h | 9d 9c 6h 4s 2d | Jd Jc 8h 8s 3c', 'Kc 7d 5s | 9h 9s 6d 4c 2c | Qd Qc 10h 3s 4h']);
  assert.deepEqual(state.points, [1, -1]);
  assert.deepEqual(state.last!.won, [{ row: 'back', seat: 0, over: 1, points: 1 }]);
});

test('hands that are rare in their row are worth more, if they win', () => {
  // In every case the other two rows are equal, so the points are those of this row alone.
  const cases: [string, number, string, string][] = [
    ['three of a kind in front', 3, '5d 5c 5h | 6d 7c 8h 9s 10d | 9d 10h Jc Qs Kd', 'Ad Ac Kh | 6c 7d 8s 9h 10c | 9c 10s Jd Qc Kc'],
    ['a full house in the middle', 2, 'Ah Qs 3d | 7d 7c 7h 2d 2c | 9d 10d Jd Qd Kd', 'As Qh 3s | 2h 4h 8h 9h Jh | 9c 10c Jc Qc Kc'],
    ['four of a kind in the middle', 8, 'Ah Qs 3d | 7d 7c 7h 7s 2c | 9d 10d Jd Qd Kd', 'As Qh 3s | 2h 4h 8h 9h Jh | 9c 10c Jc Qc Kc'],
    ['a straight flush in the middle', 10, 'Ah Qs 3d | 4s 5s 6s 7s 8s | 9d 10d Jd Qd Kd', 'As Qh 3s | 2h 4h 8h 9h Jh | 9c 10c Jc Qc Kc'],
    ['a full house at the back', 1, 'Ah 6s 3d | 9d 10c Jd Qs Kd | 7d 7c 7h 2d 2c', 'As 6d 3s | 9s 10d Js Qd Kc | 2h 4h 8h 9h Jh'],
    ['four of a kind at the back', 4, 'Ah 6s 3d | 9d 10c Jd Qs Kd | 7d 7c 7h 7s 2c', 'As 6d 3s | 9s 10d Js Qd Kc | 2h 4h 8h 9h Jh'],
    ['a straight flush at the back', 5, 'Ah 6s 3d | 9d 10h Jd Qs Kd | 4c 5c 6c 7c 8c', 'As 6d 3s | 9s 10d Js Qd Kc | 2h 4h 8h 9h Jh'],
    ['a full house that loses to four of a kind', 8, 'Ah Qs 3d | 7d 7c 7h 7s 2c | 9d 10d Jd Qd Kd', 'As Qh 3s | 5d 5c 5h 8d 8h | 9c 10c Jc Qc Kc'],
  ];
  for (const [name, points, winner, loser] of cases) assert.deepEqual(played([winner, loser]).points, [points, -points], name);
});

const THREE_AT_ONCE = ['Ad Ac 2h | 8d 8c 8h 3s 4d | 5c 6c 9c Jc Kc', 'Kd Qh 3d | 10d 10h 7s 5h 2s | Js Jh 4h 4s 9d', 'Ks Qs 2d | 9h 9s 7d 6h 5d | Qd Qc 7h 5s 3h'];

test('everybody compares with everybody, and who beats all of them in all rows gets double', () => {
  const state = played(THREE_AT_ONCE);
  // Seat 1 also wins every row against seat 2, but not against everybody.
  assert.deepEqual(state.last!.payments, [
    { from: 1, to: 0, points: 6, why: 'sweep', full: 6 },
    { from: 2, to: 0, points: 6, why: 'sweep', full: 6 },
    { from: 2, to: 1, points: 3, why: 'rows', full: 3 },
  ]);
  assert.equal(state.last!.sweep, 0);
  assert.deepEqual(state.points, [12, -3, -9]);
  assert.deepEqual(state.last!.changes, [12, -3, -9]);
});

test('one row that is only equalled, and there is no double', () => {
  const equalled = played(['Kd Qc 2h | 8d 8c 8h 3s 4d | 5c 6c 9c Jc Kc', 'Kh Qs 2s | 10d 10h 7s 5h 3h | Js Jh 4h 4s 9d']);
  assert.deepEqual([equalled.points, equalled.last!.sweep], [[2, -2], null]);
});

test('somebody with a special hand lays no rows, and does not stand in the way of a double among the others', () => {
  const DRAGON = '2d 3h 4c 5d 6h 7d 8s 9h 10c Jd Qs Kh As';
  const state = played(['Ad Ac 2h | 8d 8c 8h 3s 4d | 5c 6c 9c Jc Kc', 'Kd Qh 3d | 10d 10h 7s 5h 2s | Js Jh 4h 4s 9d', DRAGON]);
  assert.equal(state.last!.sweep, 0);
  assert.deepEqual(eventsOf(state, 'sweep'), [{ type: 'sweep', seat: 0 }]);
  assert.deepEqual(state.last!.payments, [
    { from: 1, to: 0, points: 6, why: 'sweep', full: 6 },
    { from: 0, to: 2, points: 13, why: 'special', full: 13 },
    { from: 1, to: 2, points: 13, why: 'special', full: 13 },
  ]);
  assert.deepEqual(state.points, [6 - 13, -6 - 13, 26]);
  // With nobody else who has laid rows there is nothing to win three times.
  const alone = played(['Ad Ac 2h | 8d 8c 8h 3s 4d | 5c 6c 9c Jc Kc', DRAGON]);
  assert.deepEqual([alone.points, alone.last!.sweep, eventsOf(alone, 'sweep')], [[-13, 13], null, []]);
  // Against two who have, it still takes all three rows against both.
  const two = played(['Jc Jh 2c | 10d 10h 9d 9h 3d | 8d 8c 8h 4d 5c', 'Ad Ac Kd | Qd Qc Qs Kc Ks | Ah 2h 3h 4h 5h', 'Js 6s 3c | 2s 4s 5s 9s 10s | 7c 7h 7s 6d 6c', '2d 3s 4c 5d 6h 7d 8s 9c 10c Jd Qh Kh As']);
  assert.equal(two.last!.sweep, 1);
  assert.deepEqual(two.last!.payments.filter(({ why }) => why !== 'special').map(({ from, to, why }) => [from, to, why]), [[0, 1, 'sweep'], [0, 2, 'rows'], [2, 1, 'sweep']]);
});

test('no more than 13 points change hands between two players', () => {
  const high = played(['Qs 6h 3d | 4s 5s 6s 7s 8s | 9d 10d Jd Qd Kd', 'Ah Qh 3s | 4h 4d 6d 6c 8c | 10c Jh Qc Kh Ac']);
  assert.deepEqual(high.last!.payments, [{ from: 1, to: 0, points: 13, why: 'rows', full: 14 }]);
  const sweep = played(['5d 5c 5h | 7d 7c 7h 7s 2c | 9d 10d Jd Qd Kd', 'Ah Qs 3d | 4h 4s 6h 6s 8c | 10c Jh Qc Kh Ac']);
  assert.deepEqual(sweep.last!.payments, [{ from: 1, to: 0, points: 13, why: 'sweep', full: 32 }]);
  assert.deepEqual(sweep.points, [13, -13]);
});

test('when all are ready everything is turned up: row by row, then what is paid and why', () => {
  const state = played(THREE_AT_ONCE);
  assert.deepEqual(state.happened.map((event) => (event.type === 'row' ? event.row : event.type)), ['ready', 'front', 'middle', 'back', 'sweep', 'pay', 'pay', 'pay']);
  const [front, , back] = eventsOf(state, 'row');
  assert.deepEqual(front!.hands.map(({ seat, hand }) => [seat, hand.rank, ...hand.by]), [
    [0, 'pair', 14, 2],
    [1, 'high', 13, 12, 3],
    [2, 'high', 13, 12, 2],
  ]);
  assert.deepEqual(front!.won, [
    { row: 'front', seat: 0, over: 1, points: 1 },
    { row: 'front', seat: 0, over: 2, points: 1 },
    { row: 'front', seat: 1, over: 2, points: 1 },
  ]);
  assert.deepEqual(back!.hands.map(({ hand }) => hand.rank), ['flush', 'twoPairs', 'pair']);
  assert.deepEqual([...back!.hands[1]!.hand.cards].sort((a, b) => a - b), parseCards('Js Jh 4h 4s 9d').sort((a, b) => a - b));
  assert.deepEqual(eventsOf(state, 'sweep'), [{ type: 'sweep', seat: 0 }]);
  assert.deepEqual(eventsOf(state, 'pay')[2], { type: 'pay', from: 2, to: 1, points: 3, why: 'rows', full: 3 });
});

// --- Special hands ---

test('special hands are recognised', () => {
  const cases: [string, string | null][] = [
    ['2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks Ad', 'dragon'],
    ['2c 2h 4c 4d 6c 6h 8c 8d 10c 10h Qc Qd 3d', 'sixPairs'],
    ['2c 2h 4c 4d 6c 6h 8c 8d 10c 10h Qc Qd Qh', 'sixPairs'],
    ['2c 2h 2d 2s 6c 6h 8c 8d 10c 10h Qc Qd 3d', 'sixPairs'],
    ['2c 2h 4c 4d 6c 6h 8c 8d 10c 10h Qc Kd 3d', null],
    ['2c 2h 2d 4c 4d 4h 6c 6h 8c 8d 10c 10h Qc', null],
    ['Ad 2c 3h 3d 4c 5h 6s 7d 9c 10h Js Qd Kc', 'threeStraights'],
    ['Qd Kc Ah Ad 2c 3h 4s 5d 5c 6h 7s 8d 9c', 'threeStraights'],
    // Taking 2-3-4 for the front would leave cards that are no straights: it has to be 6-7-8.
    ['2d 3c 4h 5s 6d 6c 7h 8s 8d 9c 10h Js Qd', 'threeStraights'],
    // A straight does not go round from the king over the ace to the 2.
    ['Kd Ac 2h 3d 4c 5h 6s 7d 7c 8h 9s 10d Jc', null],
    ['5h 8h Kh 3s 6s 7s 10s As 5d 7d 9d 10d Jd', 'threeFlushes'],
    ['2h 4h 5h 7h 8h 10h Jh Kh 3s 5s 7s 9s Js', 'threeFlushes'],
    ['2h 3h 4h 5h 7h 8h 10h Jh Qh Kh 3s 7s Js', 'threeFlushes'],
    ['3h 7h 9h Kh 3s 5s 7s 9s 5d 7d 9d Jd Kd', null],
    ['2d 2c 3c 4h 4d 5s 6d 7c 7h 8h 8s 9s 9c', 'smallCards'],
    ['2d 2c 3c 4h 4d 5s 6d 7c 7h 8h 8s 9s 10c', null],
  ];
  for (const [text, special] of cases) assert.equal(specialOf(parseCards(text))?.special ?? null, special, text);
});

test('there are as many special hands as the notes say', () => {
  const bytes = bytesFrom(11);
  const found = { dragon: 0, sixPairs: 0, threeStraights: 0, threeFlushes: 0, smallCards: 0 };
  const deals = 40_000;
  for (let n = 0; n < deals; n++) {
    const special = specialOf(shuffledDeck(bytes).slice(0, 13));
    if (special) found[special.special]++;
  }
  const near = (count: number, share: number) => Math.abs(count - share * deals) < 4 * Math.sqrt(share * deals);
  assert.ok(near(found.threeStraights, 0.0032), `${found.threeStraights}`);
  assert.ok(near(found.threeFlushes, 0.009), `${found.threeFlushes}`);
  // The notes count 0.35% with six different pairs and another card. With three or four alike among them it is 0.45%.
  assert.ok(near(found.sixPairs, 0.0045), `${found.sixPairs}`);
});

test('a special hand is laid out so that everyone sees what it is', () => {
  const shown = (text: string) => specialOf(parseCards(text))!.cards;
  assert.deepEqual(shown('4h 5s 6d 7c 2d 3c 8h Jc Qh 9s 10d Ks Ad'), parseCards('2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks Ad'));
  const straights = shown('2d 3c 4h 5s 6d 6c 7h 8s 8d 9c 10h Js Qd');
  assert.deepEqual([straights.slice(0, 3), straights.slice(3, 8), straights.slice(8)].map((row) => row.map(heightOf)), [[6, 7, 8], [2, 3, 4, 5, 6], [8, 9, 10, 11, 12]]);
  const flushes = shown('5h 3s 5d 8h 6s 7d 7s 9d Kh 10s 10d As Jd');
  assert.deepEqual([flushes.slice(0, 3), flushes.slice(3, 8), flushes.slice(8)].map((row) => new Set(row.map((card) => card & 3)).size), [1, 1, 1]);
  const pairs = shown('2c Qd 4c 4d 6c 6h 8c 3d 8d 10c 10h Qc 2h');
  for (let i = 0; i < 12; i += 2) assert.equal(pairs[i]! >> 2, pairs[i + 1]! >> 2);
});

const DRAGON = '2d 3c 4h 5s 6d 7c 8h 9s 10d Jc Qh Ks Ad';
const PAIRS = '2c 2h 4c 4d 6c 6h 8c 8d 10c 10h Qc Qd 3d';
const FLUSHES = '5h 8h Kh 3s 6s 7s 10s As 5d 7d 9d 10d Jd';
const PLAIN = 'Kh 7h 3h | 5c 5d 9h Js 2s | Ac Ah 7d 9c 5h';

test('a dragon is worth 13 from everybody, and another special hand 3 from those who have none', () => {
  const state = played([DRAGON, PAIRS, PLAIN]);
  assert.deepEqual(state.last!.payments, [
    { from: 1, to: 0, points: 13, why: 'special', full: 13 },
    { from: 2, to: 0, points: 13, why: 'special', full: 13 },
    { from: 2, to: 1, points: 3, why: 'special', full: 3 },
  ]);
  assert.deepEqual(state.points, [26, -10, -16]);
  assert.deepEqual(eventsOf(state, 'special').map(({ seat, special, points, cards }) => [seat, special, points, cards.length]), [
    [0, 'dragon', 13, 13],
    [1, 'sixPairs', 3, 13],
  ]);
});

test('two special hands of the same worth cancel each other, and so do two dragons', () => {
  assert.deepEqual(played([PAIRS, FLUSHES, 'Kc Qh 8s | 2d 2s 9c Jc 7c | Ac Ad 4h 4s 6d']).points, [3, 3, -6]);
  const dragons = played([DRAGON, '2c 3h 4s 5d 6c 7h 8s 9d 10c Jh Qs Kd Ac']);
  assert.deepEqual([dragons.points, dragons.last!.payments], [[0, 0], []]);
});

test('a special hand is the choice of whoever holds it, and stays secret until all are ready', () => {
  const rows = '2c 2h 3d | 8c 8d 10c 10h 4c | Qc Qd 6c 6h 4d';
  const state = dealt([rows, PLAIN]);
  assert.deepEqual([view(state, 0).can?.special, view(state, 1).can?.special], ['sixPairs', null]);
  assert.equal(refused(state, 1, { t: 'special' }), 'no_special');
  assert.deepEqual(ok(state, 0, { t: 'special' }).happened, [{ type: 'ready', seat: 0 }]);
  const open = ok(ok(state, 0, moveOf(rows)), 1, moveOf(PLAIN));
  assert.equal(open.last!.laid[0]!.special, null);
  assert.deepEqual(open.points, [6, -6]);
});

// --- What a seat may know ---

test('two deals that differ only in what others hold look the same until all are ready', () => {
  const yours = '3c 7d Jh | 5c 5h 9h Js 2s | Ac Ah 7c 9c Kc';
  /** Everything seat 0 is told while the others get ready, and what it hears when it tries what is not allowed. */
  const told = (one: string, other: string) => {
    let state = dealt([yours, one, other]);
    const heard: unknown[] = [];
    const listen = () => heard.push([view(state, 0), state.happened, thirteen.turnOf(state), thirteen.bot(state, 0, () => 0.5)]);
    listen();
    for (const card of parseCards('2d 3d 4d 5d 6d 8d 9d 10d Jd Qd Kd Ad 2h 3h 4h 6h')) {
      const [front, middle, back] = [parseCards('3c 7d'), parseCards('5c 5h 9h Js 2s'), parseCards('Ac Ah 7c 9c Kc')];
      heard.push(apply(state, 0, { t: 'arrange', front: [...front, card], middle, back }));
    }
    heard.push(apply(state, 0, { t: 'special' }));
    for (const [seat, text] of [[1, one], [2, other]] as const) {
      heard.push(apply(state, 0, { t: 'special' }));
      state = ok(state, seat, moveOf(text));
      listen();
    }
    return heard;
  };
  const plain = told('Kd Qh 3d | 10d 10h 7s 5s 2d | Jd Jc 4h 4s 9d', 'Ks Qs 2h | Qd Qc 7h 3s 10c | 8c 8d 6h 6d 3h');
  assert.deepEqual(told('2d 3d 4d 5d 6d 8d 9d 10d Jd Qd Kd Ad 7h', '2c 2h 4c 4h 6c 6h 8c 8h 10c 10h Qc Qh Ks'), plain);
});

/** The same deal with every card that this seat cannot see exchanged for another one that it cannot see. */
function mixed(state: ThirteenState, seat: number, bytes: () => number): ThirteenState {
  const hidden = shuffled(fullDeck().filter((card) => !state.hands[seat]!.includes(card)), bytes);
  const hands = state.hands.map((hand, other) => (other === seat ? hand : hidden.splice(0, hand.length)));
  return { ...state, hands, laid: state.laid.map((move, other) => (move && other !== seat ? chooseThirteenMove(hands[other]!) : move)) };
}

test('what a seat sees, may do and does never depends on cards it cannot see', () => {
  const bytes = bytesFrom(5);
  for (const seats of [2, 3, 4]) {
    playOut(thirteen, {
      seats,
      sessions: 3,
      seed: 40 + seats,
      after(state) {
        for (let seat = 0; seat < seats; seat++) {
          const changed = mixed(state, seat, bytes);
          assert.deepEqual(view(changed, seat), view(state, seat));
          assert.deepEqual([waitingFor(changed), thirteen.turnOf(changed)], [waitingFor(state), thirteen.turnOf(state)]);
          const [front, middle, back] = [[0, 1, 2], [3, 4, 5, 6, 7], [8, 9, 10, 11, 12]];
          const move = { t: 'arrange' as const, front, middle, back };
          assert.deepEqual(apply(changed, seat, move), apply(state, seat, move));
          if (waitingFor(state).includes(seat)) assert.deepEqual(thirteen.bot(changed, seat, () => 0.5), thirteen.bot(state, seat, () => 0.5));
        }
      },
    });
  }
});

test('the view of a seat holds its own cards and nothing of the others', () => {
  const state = ok(dealt(EVEN), 1, moveOf(EVEN[1]!));
  const seen = view(state, 0);
  assert.deepEqual([seen.yourSeat, seen.phase, seen.round, seen.rounds, seen.points, seen.last], [0, 'arrange', 1, 4, [0, 0], null]);
  assert.deepEqual([...seen.hand].sort((a, b) => a - b), cardsIn(EVEN[0]!).sort((a, b) => a - b));
  assert.deepEqual([seen.laid, seen.can], [null, { arrange: { front: 3, middle: 5, back: 5 }, special: null }]);
  const others = new Set<Card>(cardsIn(EVEN[1]!));
  assert.ok(!JSON.stringify(seen).match(/\d+/g)!.some((n) => Number(n) > 13 && others.has(Number(n))));
  assert.deepEqual([view(state, 1).laid, view(state, 1).can], [moveOf(EVEN[1]!), null]);
});

// --- A session ---

test('a session is four deals, and the last outcome stays in sight between them', () => {
  let state = create({ seconds: 75 }, 2);
  const seen: unknown[] = [];
  for (let round = 1; round <= 4; round++) {
    assert.equal(result(state), null);
    state = played(EVEN, state);
    seen.push([state.phase, state.round, state.points, view(state, 0).last?.round, view(state, 0).can]);
  }
  assert.deepEqual(seen, [
    ['deal', 2, [-1, 1], 1, null],
    ['deal', 3, [-2, 2], 2, null],
    ['deal', 4, [-3, 3], 3, null],
    ['over', 4, [-4, 4], 4, null],
  ]);
  assert.deepEqual(state.happened.at(-1), { type: 'over' });
  assert.deepEqual(state.rowsWon, [4, 8]);
  assert.deepEqual(result(state), { places: [1, 0], points: [-4, 4] });
  assert.equal(refused(state, 0, moveOf(EVEN[0]!)), 'game_over');
  assert.throws(() => deal(state, () => 0));
});

test('with the same points, who won more rows comes first, and after that a place is shared', () => {
  const over = { ...create({ seconds: 75 }, 4), phase: 'over' as const, points: [5, -10, 5, 0], rowsWon: [7, 3, 9, 20] };
  assert.deepEqual(result(over)!.places, [1, 3, 0, 2]);
  assert.deepEqual(result({ ...over, rowsWon: [9, 3, 9, 20] })!.places, [0, 3, 0, 2]);
});

test('bots play it out with two, three and four, and the points always add up to zero', () => {
  for (const seats of [2, 3, 4]) {
    let known: number[] = [];
    const ends = playOut(thirteen, {
      seats,
      sessions: 12,
      seed: seats,
      after(state) {
        assert.equal(sum(state.points), 0);
        if (state.seq === 1) known = new Array<number>(seats).fill(0);
        for (const { from, to, points } of eventsOf(state, 'pay')) {
          assert.ok(points > 0 && points <= 13);
          known[from]! -= points;
          known[to]! += points;
        }
        assert.deepEqual(known, state.points, 'everybody has been told where every point went');
      },
    });
    assert.ok(ends.every((state) => state.last!.round === 4));
  }
});

// --- What the server asks of every game ---

test('it is for two to four players', () => {
  assert.deepEqual(thirteen.seats, { min: 2, max: 4, fillTo: 4 });
  for (const seats of [1, 5]) assert.throws(() => create({ seconds: 75 }, seats));
});

test('options and moves that make no sense are not taken', () => {
  assert.deepEqual([thirteen.readOptions(null), thirteen.readOptions({ seconds: 'soon' }), thirteen.readOptions({ seconds: 45 })], [{ seconds: 75 }, { seconds: 75 }, { seconds: 45 }]);
  const move = moveOf(EVEN[0]!) as Extract<ThirteenMove, { t: 'arrange' }>;
  assert.deepEqual(thirteen.readMove({ ...move, extra: 1 }), move);
  assert.deepEqual(thirteen.readMove({ t: 'special', front: [1] }), { t: 'special' });
  const bad = [
    ...[{ front: 'Kd' }, { front: [1, 2] }, { middle: [0, 1, 2, 3, 52] }, { back: [0, 1, 2, 3, null] }, { back: new Array(5000).fill(1) }, { t: 'fold' }].map((wrong) => ({ ...move, ...wrong })),
    ...[{ t: 'arrange' }, 7, null],
  ];
  for (const raw of bad) assert.equal(thirteen.readMove(raw), null, JSON.stringify(raw)?.slice(0, 80));
});

test('there is time to arrange, and to look at what was laid, but no wait before the first deal', () => {
  const start = thirteen.create(thirteen.readOptions({ seconds: 120 }), 2);
  assert.equal(thirteen.pause(start), 0);
  const state = dealt(EVEN, start);
  assert.equal(thirteen.seconds(state, 0), 120);
  assert.equal(thirteen.turnOf(state), null);
  assert.equal(thirteen.pause(played(EVEN)), 12);
});
