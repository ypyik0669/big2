import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, parseCards, sortCards, THREE_OF_DIAMONDS } from './cards.ts';
import { classify, DEFAULT_RULES, type Combo } from './combos.ts';
import type { GameState } from './game.ts';
import { allCombos, legalPlays, safeAutoMove } from './moves.ts';

function stateWith(hands: string[], overrides: Partial<GameState> = {}): GameState {
  return {
    rules: DEFAULT_RULES,
    hands: hands.map((text) => sortCards(parseCards(text))),
    turn: 0,
    lastPlay: null,
    passed: [false, false, false, false],
    isOpening: false,
    winner: null,
    seq: 0,
    ...overrides,
  };
}
const combosOf = (text: string) => allCombos(parseCards(text), DEFAULT_RULES);
const countOf = (combos: Combo[], type: Combo['type']) => combos.filter((c) => c.type === type).length;
const lastPlayOf = (seat: number, text: string) => ({ seat, combo: classify(parseCards(text), DEFAULT_RULES)! });

test('allCombos lists every single and pair', () => {
  const combos = combosOf('3d 3c 4d');
  assert.equal(combos.length, 4);
  assert.equal(countOf(combos, 'single'), 3);
  assert.equal(countOf(combos, 'pair'), 1);
});

test('allCombos lists every pair and triple that can be cut from three of a kind', () => {
  const combos = combosOf('7d 7c 7h');
  assert.equal(countOf(combos, 'pair'), 3);
  assert.equal(countOf(combos, 'triple'), 1);
});

test('allCombos finds a full house and its parts', () => {
  const combos = combosOf('3d 3c 3h 4d 4c');
  assert.equal(countOf(combos, 'single'), 5);
  assert.equal(countOf(combos, 'pair'), 4);
  assert.equal(countOf(combos, 'triple'), 1);
  assert.equal(countOf(combos, 'fullHouse'), 1);
  assert.equal(combos.length, 11);
});

test('allCombos finds straights through every suit choice', () => {
  const combos = combosOf('3d 3c 4d 5d 6d 7h');
  assert.equal(countOf(combos, 'straight'), 2);
  assert.equal(countOf(combos, 'flush'), 0);
});

test('allCombos reports a straight flush once, not also as a flush or straight', () => {
  const combos = combosOf('3d 4d 5d 6d 7d');
  assert.equal(countOf(combos, 'straightFlush'), 1);
  assert.equal(countOf(combos, 'flush'), 0);
  assert.equal(countOf(combos, 'straight'), 0);
});

test('allCombos finds every flush in a long suit', () => {
  const combos = combosOf('3h 5h 7h 9h Jh Kh');
  assert.equal(countOf(combos, 'flush'), 6);
});

test('allCombos finds four of a kind with each possible kicker', () => {
  const combos = combosOf('5d 5c 5h 5s 3d 9c');
  assert.equal(countOf(combos, 'fourOfAKind'), 2);
});

test('allCombos finds the low straights that use the ace and the two', () => {
  const combos = combosOf('Ad 2c 3h 4s 5d 6c');
  assert.equal(countOf(combos, 'straight'), 2);
});

test('allCombos never repeats a combination', () => {
  const combos = combosOf('3d 3c 3h 4d 4c 5d 6d 7d 8h 9h 10h Jh Qh');
  const seen = new Set(combos.map((c) => c.cards.join(',')));
  assert.equal(seen.size, combos.length);
  for (const combo of combos) assert.ok(classify(combo.cards, DEFAULT_RULES));
});

test('the opening seat may only play combinations containing 3♦', () => {
  const state = stateWith(['3d 3c 4d 9s', '4c', '5c', '6c'], { isOpening: true });
  const plays = legalPlays(state, 0);
  assert.ok(plays.length > 0);
  for (const combo of plays) assert.ok(combo.cards.includes(THREE_OF_DIAMONDS));
  assert.deepEqual(plays.map((c) => c.type).sort(), ['pair', 'single']);
});

test('a follower may only play same-size combinations that beat the last play', () => {
  const state = stateWith(['4d 4c 9d 9c Ks', '5c', '6c', '5d 5s'], { lastPlay: lastPlayOf(3, '5d 5s') });
  assert.deepEqual(legalPlays(state, 0).map((c) => c.cards.map(cardLabel).join(' ')), ['9♦ 9♣']);
});

test('a seat that is not to act has no legal plays', () => {
  const state = stateWith(['4d', '5c', '6c', '7c']);
  assert.deepEqual(legalPlays(state, 1), []);
  assert.deepEqual(legalPlays({ ...state, winner: 2 }, 0), []);
});

test('the safe auto-move opens with 3♦ alone', () => {
  const state = stateWith(['3d 3c 4d', '4c', '5c', '6c'], { isOpening: true });
  assert.deepEqual(safeAutoMove(state, 0), { type: 'play', cards: [THREE_OF_DIAMONDS] });
});

test('the safe auto-move leads the lowest single', () => {
  const state = stateWith(['9d 5c 5s', '4c', '5d', '6c']);
  assert.deepEqual(safeAutoMove(state, 0), { type: 'play', cards: parseCards('5c') });
});

test('the safe auto-move passes when following', () => {
  const state = stateWith(['9d 2s', '4c', '5c', '6c'], { lastPlay: lastPlayOf(3, '6c') });
  assert.deepEqual(safeAutoMove(state, 0), { type: 'pass' });
});
