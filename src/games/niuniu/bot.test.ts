import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards } from '../../engine/cards.ts';
import { bytesFrom, playOut } from '../check.ts';
import { chooseNiuniuMove } from './bot.ts';
import { niuniu } from './index.ts';
import { bestArrangement, compare, create, deal, view, type NiuniuState } from './niuniu.ts';

const USUAL = niuniu.readOptions(null);
const dealt = (...hands: string[]): NiuniuState => deal(create(USUAL, hands.length), () => 0, hands.flatMap((hand) => parseCards(hand)));
const move = (state: NiuniuState, seat: number) => chooseNiuniuMove(view(state, seat));

test('a bot finds the passport that leaves the most', () => {
  const state = dealt('3d 6c 8d 4h 8s', '9d Ac 10h Ks Kd', '5d As 10c Kh 5c');
  assert.deepEqual([0, 1, 2].map((seat) => move(state, seat)), [
    { t: 'passport', cards: parseCards('3d 6c 4h') },
    { t: 'passport', cards: parseCards('9d Ac 10h') },
    { t: 'passport', cards: parseCards('5d 10c 5c') },
  ]);
});

test('it says there is none only when there is none', () => {
  const state = dealt('Kd Qc 2h 4s 5d', 'Ad Ac Ah 2d 2c');
  assert.deepEqual([move(state, 0), move(state, 1)], [{ t: 'none' }, { t: 'none' }]);
});

test('it plays by the rules of the table', () => {
  const state: NiuniuState = { ...dealt('Ad 3c 3h Kd Qs', '2d 3s 5h Kh Jd'), options: { ...USUAL, swap: false } };
  assert.deepEqual(move(state, 0), { t: 'none' });
});

test('what others hold makes no difference to it', () => {
  const mine = '9d Ac 10h Ks Kd';
  const [one, other] = [dealt(mine, '3d 6c 8d 4h 8s'), dealt(mine, 'Ad Ah As 2d 2c')];
  assert.deepEqual(niuniu.bot(one, 0, Math.random), niuniu.bot(other, 0, Math.random));
});

test('with bots alone every hand is as good as it can be, and mostly somebody is first', () => {
  let rounds = 0;
  let firsts = 0;
  const after = ({ last, options, firsts: tally, phase, happened }: NiuniuState) => {
    if (!last || !happened.some(({ type }) => type === 'show')) return;
    rounds++;
    for (const { cards, rank } of last.hands) assert.equal(compare(bestArrangement(cards, options).rank, rank), 0);
    if (phase === 'over') firsts += tally.reduce((a, b) => a + b, 0);
  };
  for (let seats = 2; seats <= 8; seats++) playOut(niuniu, { seats, sessions: 10, seed: 40 + seats, after });
  assert.equal(rounds, 560);
  assert.ok(firsts / rounds > 0.9, `${firsts} of ${rounds}`);
});
