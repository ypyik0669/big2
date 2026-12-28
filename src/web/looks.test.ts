import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAIN } from '../shared/shop.ts';
import type { SeatView } from '../shared/protocol.ts';
import { dressOf, partyFor } from './looks.ts';

const human = (name: string, look: Partial<typeof PLAIN> = {}): SeatView => ({ kind: 'human', name, connected: true, look: { ...PLAIN, ...look } });
const bot = (no: number): SeatView => ({ kind: 'bot', botNo: no });

test('everybody has their own backs, and bots the plain ones', () => {
  const { looks } = dressOf([human('Ann', { back: 'kuih' }), bot(1), human('Ben', { back: 'goat', slam: 'durian' })], 0, 0);
  assert.deepEqual(looks.map(({ back, slam }) => [back, slam]), [['kuih', 'hand'], ['nyonya', 'hand'], ['goat', 'durian']]);
});

test('the cloth on a phone is its owner’s, or the host’s for those who have laid none', () => {
  const seats = [human('Host', { cloth: 'marble' }), human('Ann', { cloth: 'news' }), human('Ben')];
  assert.deepEqual([0, 1, 2].map((me) => dressOf(seats, me, 0).cloth), ['marble', 'news', 'marble']);
  assert.equal(dressOf([bot(1), human('Ann')], 1, null).cloth, 'felt', 'nobody is the host any more');
});

test('a look from a newer server that this page knows nothing of is plain', () => {
  const strange = { ...human('Ann'), look: { back: 'hologram', cloth: 'lava', slam: 'meteor', party: 'aliens' } } as SeatView;
  assert.deepEqual(dressOf([strange], 0, 0), { looks: [PLAIN], cloth: PLAIN.cloth });
  assert.deepEqual(dressOf([{ kind: 'human', name: 'Old' }], 0, 0).looks, [PLAIN]);
});

test('the celebration is that of whoever has won, and of a person before a bot who shares the first place', () => {
  const seats = [bot(1), human('Ann', { party: 'lion' }), human('Ben', { party: 'lohei' })];
  assert.equal(partyFor(seats, [1, 0, 2]), 1);
  assert.equal(partyFor(seats, [0, 0, 2]), 1);
  assert.equal(partyFor(seats, [0, 1, 2]), 0);
  assert.equal(partyFor(seats, [2, 0, 0]), 1, 'the same one on every phone');
  assert.equal(partyFor([], []), null);
});
