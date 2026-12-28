import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullDeck, parseCards } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { shuffled } from '../shuffle.ts';
import { apply, create, deal, totalOf, view, waitingFor, type BanluckMove, type BanluckState } from './banluck.ts';
import { chooseBanluckMove } from './bot.ts';
import { banluck } from './index.ts';

/** Seat 0 is the banker. Their cards come first, then those of the players; more than two are taken after the deal. */
function table(hands: string[]): BanluckState {
  const cards = hands.map(parseCards);
  const [banker, ...players] = cards.map((hand) => hand.slice(0, 2));
  const front = [...players.flat(), ...banker!];
  const rest = fullDeck().filter((card) => !cards.flat().includes(card));
  const state = deal(create({}, hands.length), () => 0, [...front, ...rest]);
  return { ...state, pack: rest, hands: cards };
}
const drawing = (hands: string[]): BanluckState => ({ ...table(hands), phase: 'draw' });
const bank = (hands: string[]): BanluckState => ({ ...table(hands), phase: 'bank', status: hands.map((_, seat) => (seat === 0 ? 'in' : 'stood')) });
const coin = (value: number) => () => value;
const does = (state: BanluckState, seat: number, chance = 0.99): BanluckMove => chooseBanluckMove(view(state, seat), coin(chance));
/** What a player with these cards does, and what a banker does. */
const player = (cards: string, chance?: number) => does(drawing(['2s 3s', cards, '2h 3h']), 1, chance).t;

test('a bot runs with 15, as a player and as the banker, and stays with anything else', () => {
  const state = table(['10d 5d', '8h 7h', '10c 6c']);
  assert.deepEqual([0, 1, 2].map((seat) => does(state, seat).t), ['run', 'run', 'stay']);
  assert.equal(does({ ...state, bankerRan: true }, 0).t, 'stay');
});

test('but not with an ace and a four, which no card can take over 21', () => {
  const state = table(['Ad 4d', 'Ah 4h', '10c 6c']);
  assert.deepEqual([0, 1].map((seat) => [view(state, seat).can!.run, does(state, seat).t]), [[true, 'stay'], [true, 'stay']]);
});

test('it draws up to 16 and stands on 17 and more', () => {
  for (const cards of ['10d 5d', '2d 2c', '7d 7c', '6d 4c 5h', '2d 3c 4h 6s']) assert.equal(player(cards), 'draw', cards);
  for (const cards of ['10d 7d', '9d 8c', '10d Jc', '5d 6c 7h', 'Ad 9c']) assert.equal(player(cards, 0), 'stand', cards);
});

test('on 16 it depends on the cards: two are mostly enough, three are not, four are', () => {
  assert.deepEqual(['10d 6d', 'Kd 6d', '9d 7d', '8d 8c'].map((cards) => player(cards)), ['stand', 'stand', 'stand', 'stand']);
  // Now and then it is tempted, but never by two eights.
  assert.deepEqual(['10d 6d', 'Kd 6d', '9d 7d', '8d 8c'].map((cards) => player(cards, 0.2)), ['draw', 'draw', 'draw', 'stand']);
  assert.deepEqual(['10d 6d', '9d 7d'].map((cards) => player(cards, 0.24)), ['draw', 'stand']);
  assert.equal(player('5d 6c 5h'), 'draw');
  assert.equal(player('Ad 5c Kh'), 'draw');
  assert.equal(player('2d 3c 5h 6s', 0), 'stand');
  assert.equal(player('Ad 2c 4h 9s', 0), 'stand');
});

test('while an ace counts high the next card cannot hurt, so it asks for more', () => {
  for (const cards of ['Ad 5c', 'Ad 6c', 'Ad 7c', 'Ad 2c 4h', 'Ad 4c 5h', '5d Ac Ah']) assert.equal(player(cards), 'draw', cards);
  for (const cards of ['Ad 8c', 'Ad 5c 5h', 'Ad 4c 7h', 'Ad 7c 9h']) assert.equal(player(cards, 0), 'stand', cards);
});

test('over 21 it stands like everybody else', () => {
  assert.equal(player('10d 6d Kh', 0), 'stand');
  assert.equal(player('10d 2d 3c Kh', 0), 'stand');
});

test('as banker it draws up to 16, and up to 18 while an ace counts high', () => {
  const others = ['10h 7h', '9h 9c'];
  for (const cards of ['10d 5d', '7d 7c', 'Ad 5d', 'Ad 7d', 'Ad 2d 5c']) assert.equal(does(bank([cards, ...others]), 0).t, 'draw', cards);
  for (const cards of ['Ad 8d', '10d 8d', '9d 8d', '5d 6d 7c', '10d Kd']) assert.equal(does(bank([cards, ...others]), 0).t, 'openAll', cards);
});

test('with a poor 16 or 10-7 it opens those who have taken cards, and then draws against the rest', () => {
  const others = ['10h 7h', '5h 6h 7c', '2h 3h 5c 8c'];
  assert.deepEqual(does(bank(['10d 7d', ...others]), 0), { t: 'open', seat: 2 });
  assert.deepEqual(does(bank(['5d 6d 5s', ...others]), 0), { t: 'open', seat: 2 });
  // With 16 on two cards even somebody with three is left for later.
  assert.deepEqual(does(bank(['10d 6d', ...others]), 0), { t: 'open', seat: 3 });
  const settled = { ...bank(['10d 7d', ...others]), status: ['in', 'stood', 'settled', 'settled'] } as BanluckState;
  assert.deepEqual(does(settled, 0), { t: 'draw' });
});

test('it knows no more than a person in its seat', () => {
  const bytes = bytesFrom(31);
  let looked = 0;
  playOut(banluck, {
    seats: 5,
    sessions: 3,
    seed: 9,
    after(state) {
      for (const seat of waitingFor(state)) {
        // Whatever this seat cannot see is dealt again: the pack, and the other hands that are face down.
        const seen = (other: number) => other === seat || state.open[other];
        const hidden = shuffled([...state.pack, ...state.hands.filter((_, other) => !seen(other)).flat()], bytes);
        const hands = state.hands.map((hand, other) => (seen(other) ? hand : hidden.splice(0, hand.length)));
        assert.deepEqual(banluck.bot({ ...state, hands, pack: hidden }, seat, coin(0.23)), banluck.bot(state, seat, coin(0.23)));
        looked++;
      }
    },
  });
  assert.ok(looked > 200, `${looked}`);
});

test('bots finish every session with moves that are allowed, and hardly anybody has the better of it', () => {
  const bytes = bytesFrom(5);
  const random = () => bytes() / 256;
  const tally = { banker: 0, hands: 0, bluffed: 0, over: 0 };
  for (let session = 0; session < 250; session++) {
    let state = create({}, 6);
    for (let step = 0; state.phase !== 'over'; step++) {
      assert.ok(step < 500, 'a session ends');
      if (banluck.needsDeal(state)) {
        state = deal(state, bytes);
        continue;
      }
      const seat = waitingFor(state)[0]!;
      const done = apply(state, seat, chooseBanluckMove(view(state, seat), random));
      assert.ok(done.ok, done.ok ? '' : done.error);
      state = done.state;
      const end = state.happened.find((event) => event.type === 'end');
      if (!end) continue;
      tally.banker += state.changes[state.banker]!;
      for (const [player, hand] of state.hands.entries()) {
        if (player === state.banker || state.status[player] === 'ran') continue;
        tally.hands++;
        if (hand.length > 4 || totalOf(hand) <= 21) continue;
        tally.over++;
        if (state.changes[player] === 0) tally.bluffed++;
      }
    }
  }
  // Worked out elsewhere: the banker gains about 1% of a hand, a player goes over on three or four cards one time in five.
  const gain = tally.banker / 10 / tally.hands;
  assert.ok(Math.abs(gain) < 0.06, `the banker gains ${gain} of a hand from each player`);
  assert.ok(tally.over / tally.hands > 0.15 && tally.over / tally.hands < 0.25, `${tally.over} of ${tally.hands} went over`);
  // Keeping a straight face pays: many of them lose nothing because the banker goes over as well.
  assert.ok(tally.bluffed / tally.over > 0.1, `${tally.bluffed} of ${tally.over} got away with it`);
});
