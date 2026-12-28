import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, fullDeck, parseCards, sortCards, type Card } from './cards.ts';
import { DEFAULT_RULES, type Rules } from './combos.ts';
import { createGame, passTurn, playCards, type GameState, type MoveError, type MoveResult } from './game.ts';

const LOCKED: Rules = { ...DEFAULT_RULES, passRule: 'locked' };

/** A mid-game state with exactly these hands; seat 0 leads unless overridden. */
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

/** A full deck in which the given seat is dealt the listed cards. */
function deckGiving(seat: number, text: string): Card[] {
  const wanted = parseCards(text);
  const rest = fullDeck().filter((card) => !wanted.includes(card));
  const deck: Card[] = [];
  for (let k = 0; k < 52; k++) {
    deck.push(k % 4 === seat && wanted.length > 0 ? wanted.shift()! : rest.shift()!);
  }
  return deck;
}

function ok(result: MoveResult): GameState {
  assert.ok(result.ok, `expected the move to be accepted, got ${result.ok ? '' : result.error}`);
  return result.state;
}
function rejected(result: MoveResult, error: MoveError) {
  assert.deepEqual(result, { ok: false, error });
}
const play = (state: GameState, seat: number, text: string) => playCards(state, seat, parseCards(text));

// Seat 0 holds 3♦ and opens. Used by most turn-order tests.
const OPENING_HANDS = ['3d 5d 5s 9d', '4c 4s 6d Kd', '4d 6c 7d 7c', '8d 8c 2s'];
const opening = (rules: Rules = DEFAULT_RULES) => stateWith(OPENING_HANDS, { isOpening: true, rules });

test('createGame deals 13 sorted cards to each seat', () => {
  const game = createGame(fullDeck(), DEFAULT_RULES);
  for (const hand of game.hands) {
    assert.equal(hand.length, 13);
    assert.deepEqual(hand, sortCards(hand));
  }
  assert.equal(new Set(game.hands.flat()).size, 52);
});

test('createGame deals deck[k] to seat k % 4', () => {
  const game = createGame(fullDeck(), DEFAULT_RULES);
  assert.deepEqual(game.hands[1], [1, 5, 9, 13, 17, 21, 25, 29, 33, 37, 41, 45, 49]);
});

test('the holder of 3♦ leads the opening trick', () => {
  const game = createGame(deckGiving(2, '3d'), DEFAULT_RULES);
  assert.equal(game.turn, 2);
  assert.equal(game.isOpening, true);
  assert.equal(game.lastPlay, null);
  assert.equal(game.winner, null);
  assert.equal(game.seq, 0);
  assert.deepEqual(game.passed, [false, false, false, false]);
});

test('createGame rejects an incomplete deck', () => {
  assert.throws(() => createGame(fullDeck().slice(1), DEFAULT_RULES));
  assert.throws(() => createGame([...fullDeck().slice(1), 1], DEFAULT_RULES));
});

test('the opening play must include 3♦', () => {
  rejected(play(opening(), 0, '5d'), 'must_include_3d');
  ok(play(opening(), 0, '3d'));
});

test('3♦ may open as part of a bigger combination', () => {
  const state = stateWith(['3d 3c 9d', '4c', '4d', '8d'], { isOpening: true });
  const next = ok(play(state, 0, '3d 3c'));
  assert.equal(next.isOpening, false);
  assert.deepEqual(next.hands[0].map(cardLabel), ['9♦']);
});

test('the leader cannot pass', () => {
  rejected(passTurn(opening(), 0), 'cannot_pass_on_lead');
});

test('only the seat whose turn it is may act', () => {
  rejected(play(opening(), 1, '4c'), 'not_your_turn');
  rejected(passTurn(opening(), 2), 'not_your_turn');
});

test('cards must be in the hand, with no repeats', () => {
  rejected(play(opening(), 0, '3d 3c'), 'cards_not_in_hand');
  rejected(playCards(opening(), 0, [0, 0]), 'cards_not_in_hand');
});

test('cards must form a combination', () => {
  rejected(play(opening(), 0, '3d 5d'), 'invalid_combo');
  rejected(playCards(opening(), 0, []), 'invalid_combo');
});

test('a follower must match the number of cards', () => {
  const afterLead = ok(play(opening(), 0, '3d'));
  rejected(play(afterLead, 1, '4c 4s'), 'wrong_count');
});

test('a follower must beat the previous play', () => {
  const afterLead = ok(play(opening(), 0, '3d'));
  const afterSix = ok(play(afterLead, 1, '6d'));
  rejected(play(afterSix, 2, '4d'), 'not_higher');
  ok(play(afterSix, 2, '6c'));
});

test('an accepted play removes the cards, records the play and moves the turn on', () => {
  const next = ok(play(opening(), 0, '3d'));
  assert.deepEqual(next.hands[0].map(cardLabel), ['5♦', '5♠', '9♦']);
  assert.equal(next.lastPlay?.seat, 0);
  assert.equal(next.lastPlay?.combo.type, 'single');
  assert.equal(next.turn, 1);
  assert.equal(next.seq, 1);
});

test('a pass moves the turn on and counts as a move', () => {
  const afterLead = ok(play(opening(), 0, '3d'));
  const next = ok(passTurn(afterLead, 1));
  assert.equal(next.turn, 2);
  assert.equal(next.seq, 2);
  assert.deepEqual(next.passed, [false, true, false, false]);
});

test('re-enter rule: a player who passed may play again later in the trick', () => {
  let state = ok(play(opening(), 0, '3d'));
  state = ok(passTurn(state, 1));
  state = ok(play(state, 2, '6c'));
  state = ok(passTurn(state, 3));
  state = ok(passTurn(state, 0));
  assert.equal(state.turn, 1);
  assert.ok(state.lastPlay);
  ok(play(state, 1, 'Kd'));
});

test('locked rule: a player who passed is skipped until the trick ends', () => {
  let state = ok(play(opening(LOCKED), 0, '3d'));
  state = ok(passTurn(state, 1));
  state = ok(play(state, 2, '6c'));
  state = ok(play(state, 3, '8d'));
  state = ok(play(state, 0, '9d'));
  assert.equal(state.turn, 2, 'seat 1 passed earlier and is skipped');
});

test('locked rule: the trick ends when everyone else has passed, even non-consecutively', () => {
  let state = ok(play(opening(LOCKED), 0, '3d'));
  state = ok(passTurn(state, 1));
  state = ok(play(state, 2, '6c'));
  state = ok(passTurn(state, 3));
  state = ok(passTurn(state, 0));
  assert.equal(state.turn, 2);
  assert.equal(state.lastPlay, null);
  assert.deepEqual(state.passed, [false, false, false, false]);
});

test('when all others pass, the last player leads anything', () => {
  let state = ok(play(opening(), 0, '3d'));
  state = ok(passTurn(state, 1));
  state = ok(passTurn(state, 2));
  state = ok(passTurn(state, 3));
  assert.equal(state.turn, 0);
  assert.equal(state.lastPlay, null);
  assert.deepEqual(state.passed, [false, false, false, false]);
  ok(play(state, 0, '5d 5s'));
});

test('the first player to empty their hand wins and the game stops', () => {
  const state = stateWith(['5d', '4c 4s', '6c', '8d']);
  const won = ok(play(state, 0, '5d'));
  assert.equal(won.winner, 0);
  assert.deepEqual(won.hands[0], []);
  rejected(play(won, 1, '4c'), 'game_over');
  rejected(passTurn(won, 1), 'game_over');
});

test('a player can win by following', () => {
  const state = stateWith(['5d 9d', '6d', '6c', '8d']);
  const afterLead = ok(play(state, 0, '5d'));
  assert.equal(ok(play(afterLead, 1, '6d')).winner, 1);
});

test('moves never change the state they were given', () => {
  const state = opening();
  const snapshot = structuredClone(state);
  play(state, 0, '5d');
  play(state, 0, '3d');
  passTurn(state, 0);
  assert.deepEqual(state, snapshot);
});

test('a rejected move does not advance the sequence number', () => {
  const state = opening();
  const result = play(state, 0, '5d');
  assert.equal(result.ok, false);
  assert.equal(state.seq, 0);
});
