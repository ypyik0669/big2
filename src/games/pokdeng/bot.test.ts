import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { choosePokdengMove } from './bot.ts';
import { pokdeng } from './index.ts';
import { apply, create, deal, handOf, view, waitingFor, type PokdengMove, type PokdengState } from './pokdeng.ts';

/** Players may hold three cards already. Seat 0 is the banker, and on once `phase` says so. */
function table(phase: 'draw' | 'bank', hands: string[]): PokdengState {
  const cards = hands.map(parseCards);
  const state = deal(create({}, hands.length), bytesFrom(1));
  const status = hands.map((_, seat) => (phase === 'draw' || seat === 0 ? ('in' as const) : ('stood' as const)));
  return { ...state, phase, hands: cards, open: hands.map(() => false), status, pack: fullDeck().filter((card) => !cards.flat().includes(card)) };
}
const player = (cards: string): string => choosePokdengMove(view(table('draw', ['2s 3h', cards, '2h 4s']), 1)).t;
const banker = (cards: string, ...others: string[]): PokdengMove => choosePokdengMove(view(table('bank', [cards, ...others]), 0));

test('a bot takes a third card up to 5 and stands on 6 and 7', () => {
  for (const cards of ['Kd 10c', 'Kd Kc', 'Ad 10c', 'Kd 2c', '2d Ac', 'Kd 3d', 'Kd 4c', '7d 7c', 'Kd 5c', '8d 7c']) assert.equal(player(cards), 'draw', cards);
  for (const cards of ['Kd 6c', '9d 7c', 'Kd 7c', '3d 3c', 'Ad 6d']) assert.equal(player(cards), 'stand', cards);
});

test('but on 5 it stands if that is paid double', () => {
  assert.equal(player('Kd 5d'), 'stand');
  assert.equal(player('8d 7d'), 'stand');
});

test('as banker it opens everybody with 6 or 7, and takes a card with little', () => {
  for (const cards of ['Kd 6c', 'Kd 7c', '3d 3c']) assert.deepEqual(banker(cards, 'Kh 6h', '2h 3s 9h'), { t: 'openAll' }, cards);
  for (const cards of ['Kd 10c', 'Kd 2d', 'Kd 3c', 'Kd 4c']) assert.deepEqual(banker(cards, 'Kh 6h', '2h 3s 9h'), { t: 'draw' }, cards);
});

test('with 5, or 4 that is paid double, it opens those who took a card and then draws against the rest', () => {
  for (const cards of ['Kd 5c', 'Kd 4d', '2d 2c']) {
    assert.deepEqual(banker(cards, 'Kh 6h', '2h 3s 9h'), { t: 'open', seat: 2 }, cards);
    assert.deepEqual(banker(cards, 'Kh 6h', 'Qh 7h'), { t: 'draw' }, cards);
  }
});

test('it knows no more than a person in its seat', () => {
  const bytes = bytesFrom(32);
  let looked = 0;
  playOut(pokdeng, {
    seats: 5,
    sessions: 6,
    seed: 10,
    after(state) {
      for (const seat of waitingFor(state)) {
        // Whatever this seat cannot see is dealt again: the pack, and the other hands that are face down.
        const seen = (other: number) => other === seat || state.open[other];
        const hidden = shuffled([...state.pack, ...state.hands.filter((_, other) => !seen(other)).flat()], bytes);
        const hands = state.hands.map((hand, other) => (seen(other) ? hand : hidden.splice(0, hand.length)));
        assert.deepEqual(pokdeng.bot({ ...state, hands, pack: hidden }, seat, () => 0.5), pokdeng.bot(state, seat, () => 0.5));
        looked++;
      }
    },
  });
  assert.ok(looked > 200, `${looked}`);
});

test('bots finish every session with moves that are allowed, and hardly anybody has the better of it', () => {
  const bytes = bytesFrom(6);
  const tally = { banker: 0, hands: 0, atOnce: 0, high: 0 };
  for (let session = 0; session < 400; session++) {
    let state = create({}, 6);
    for (let step = 0; state.phase !== 'over'; step++) {
      assert.ok(step < 300, 'a session ends');
      if (pokdeng.needsDeal(state)) state = deal(state, bytes);
      else {
        const seat = waitingFor(state)[0]!;
        const done = apply(state, seat, choosePokdengMove(view(state, seat)));
        assert.ok(done.ok, done.ok ? '' : done.error);
        state = done.state;
      }
      if (!state.happened.some((event) => event.type === 'end')) continue;
      tally.banker += state.changes[state.banker]!;
      for (const hand of state.hands) {
        tally.hands++;
        if (handOf(hand).kind === 'pok') tally.atOnce++;
        if (handOf(hand).times >= 3) tally.high++;
      }
    }
  }
  // Worked out by trying hands: the banker gains less than 1% of a hand from each player.
  const gain = tally.banker / 10 / ((tally.hands / 6) * 5);
  assert.ok(Math.abs(gain) < 0.06, `the banker gains ${gain} of a hand from each player`);
  // Of all pairs of cards 252 in 1326 make 8 or 9.
  assert.ok(Math.abs(tally.atOnce / tally.hands - 252 / 1326) < 0.02, `${tally.atOnce} of ${tally.hands} had 8 or 9 at once`);
  assert.ok(tally.high > 0);
});
