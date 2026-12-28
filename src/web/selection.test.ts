import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, DEFAULT_RULES, parseCards, type Rules } from '../engine/index.ts';
import type { GameView } from '../shared/protocol.ts';
import { judgeSelection, sortBySuit, suggestPlays } from './selection.ts';

function view(overrides: Partial<GameView>): GameView {
  return {
    seq: 0, yourSeat: 0, hand: parseCards('3d 3c 4d 9d 9c Ks 2s'), counts: [7, 13, 13, 13], turn: 0, lastPlay: null,
    passed: [false, false, false, false], isOpening: false, deadline: 0, serverNow: 0, deckCommit: '',
    ...overrides,
  };
}
const lastPlay = (text: string, type: NonNullable<GameView['lastPlay']>['type']) => ({ seat: 3, cards: parseCards(text), type });
const judge = (game: GameView, text: string, rules: Rules = DEFAULT_RULES) => judgeSelection(game, rules, parseCards(text));

test('nothing can be played when it is someone else\'s turn', () => {
  assert.deepEqual(judge(view({ turn: 2 }), '3d'), { ok: false, reason: 'not_your_turn' });
});

test('an empty selection asks the player to pick cards', () => {
  assert.deepEqual(judge(view({}), ''), { ok: false, reason: 'none_selected' });
});

test('cards that are not a combination cannot be played', () => {
  assert.deepEqual(judge(view({}), '3d 4d'), { ok: false, reason: 'invalid_combo' });
});

test('the opening play must include 3♦', () => {
  assert.deepEqual(judge(view({ isOpening: true }), '4d'), { ok: false, reason: 'must_include_3d' });
  assert.equal(judge(view({ isOpening: true }), '3d 3c').ok, true);
});

test('a follower must match the count and beat the last play', () => {
  const game = view({ lastPlay: lastPlay('5d 5s', 'pair') });
  assert.deepEqual(judge(game, 'Ks'), { ok: false, reason: 'wrong_count' });
  assert.deepEqual(judge(game, '3d 3c'), { ok: false, reason: 'not_higher' });
  const verdict = judge(game, '9d 9c');
  assert.ok(verdict.ok);
  assert.equal(verdict.combo.type, 'pair');
});

test('the table\'s flush rule decides which flush wins', () => {
  const hand = parseCards('2h Ah Kh Qh 10h');
  const game = view({ hand, lastPlay: lastPlay('3s 4s 6s 7s 8s', 'flush') });
  assert.deepEqual(judge(game, '2h Ah Kh Qh 10h'), { ok: false, reason: 'not_higher' });
  assert.equal(judge(game, '2h Ah Kh Qh 10h', { ...DEFAULT_RULES, flushCompare: 'rank' }).ok, true);
});

test('sorting by suit groups suits low to high and keeps ranks in order inside each', () => {
  assert.deepEqual(sortBySuit(parseCards('2s 3d 9c Kd 4s 3c')).map(cardLabel), ['3♦', 'K♦', '3♣', '9♣', '4♠', '2♠']);
});

const labels = (combos: { cards: number[] }[]) => combos.map((combo) => combo.cards.map(cardLabel).join(' '));

test('suggestions when following are the plays that beat the table, weakest first', () => {
  const game = view({ hand: parseCards('4d 6c 6h 9s Kd Kh'), lastPlay: lastPlay('5d 5s', 'pair') });
  assert.deepEqual(labels(suggestPlays(game, DEFAULT_RULES)), ['6♣ 6♥', 'K♦ K♥']);
});

test('there is nothing to suggest when no play beats the table', () => {
  const game = view({ hand: parseCards('4d 6c 9s'), lastPlay: lastPlay('Kd Ks', 'pair') });
  assert.deepEqual(suggestPlays(game, DEFAULT_RULES), []);
});

test('suggestions when leading start with the biggest combination that uses the lowest card', () => {
  const game = view({ hand: parseCards('4d 4s 9c Kd'), lastPlay: null });
  assert.deepEqual(labels(suggestPlays(game, DEFAULT_RULES)).slice(0, 2), ['4♦ 4♠', '4♦']);
});

test('every opening suggestion includes 3♦', () => {
  const game = view({ hand: parseCards('3d 3s 8c Ad'), lastPlay: null, isOpening: true });
  const offered = suggestPlays(game, DEFAULT_RULES);
  assert.ok(offered.length > 0);
  for (const combo of offered) assert.ok(combo.cards.includes(0));
});

test('nothing is suggested when it is not the player\'s turn', () => {
  assert.deepEqual(suggestPlays(view({ turn: 1 }), DEFAULT_RULES), []);
});
