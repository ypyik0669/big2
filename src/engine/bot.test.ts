import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLabel, parseCards, sortCards, THREE_OF_DIAMONDS } from './cards.ts';
import { classify, DEFAULT_RULES, type Rules } from './combos.ts';
import { createGame, passTurn, playCards, type GameState } from './game.ts';
import { chooseBotMove } from './bot.ts';
import { shuffledDeck } from './shuffle.ts';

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
const lastPlayOf = (seat: number, text: string) => ({ seat, combo: classify(parseCards(text), DEFAULT_RULES)! });
const played = (state: GameState, seat = 0) => {
  const move = chooseBotMove(state, seat);
  return move.type === 'play' ? move.cards.map(cardLabel).join(' ') : 'pass';
};

test('the bot goes out when it can lead its whole hand', () => {
  assert.equal(played(stateWith(['9d 9c', '4c 4s 5c', '5d 6d 7d', '6c 8d 8c'])), '9♦ 9♣');
});

test('the bot goes out when its whole hand beats the last play', () => {
  const state = stateWith(['9d 9c', '4c 4s 5c', '6d 7d 8s', '6c 8d 8c'], { lastPlay: lastPlayOf(3, '5d 5s') });
  assert.equal(played(state), '9♦ 9♣');
});

test('the bot opens with a play that contains 3♦', () => {
  const state = stateWith(['3d 4c 5h 9s Kd', '4d 6d 7d', '5d 6c 7c', '8d 8c 9c'], { isOpening: true });
  const move = chooseBotMove(state, 0);
  assert.equal(move.type, 'play');
  assert.ok(move.type === 'play' && move.cards.includes(THREE_OF_DIAMONDS));
});

test('the bot passes when nothing in its hand beats the last play', () => {
  const state = stateWith(['4d 5c 6h', '4c 4s 5d', '6d 7d 8s', '6c 8d 8c'], { lastPlay: lastPlayOf(3, '2s') });
  assert.equal(played(state), 'pass');
});

test('the bot follows with the smallest card that wins when nothing is at stake', () => {
  const state = stateWith(['6d 9d Kc', '4c 4s 5c', '6c 7d 8s', '7c 8d 8c'], { lastPlay: lastPlayOf(3, '5d') });
  assert.equal(played(state), '6♦');
});

test('the bot blocks with its highest single when an opponent has one card left', () => {
  const state = stateWith(['6d 9d Kc 2s', '4c 4s 5c', '6c 7d 8s', '8c'], { lastPlay: lastPlayOf(3, '5d') });
  assert.equal(played(state), '2♠');
});

test('the bot does not lead its lowest single into an opponent with one card left', () => {
  const state = stateWith(['4d 9d 9c Ks', '4c 4s 5c', '6c 7d 8s', '8c']);
  assert.notEqual(played(state), '4♦');
});

test('the bot holds a 2 back early instead of spending it on a low single', () => {
  const state = stateWith(
    ['4d 5c 6h 7s 9d Jc Kd 2s', '4c 4s 5d 8h 9h 10h', '6d 7d 8s 9s 10s Js', '6c 8d 8c 9c 10c Qc'],
    { lastPlay: lastPlayOf(3, 'As') },
  );
  assert.equal(played(state), 'pass');
});

/** Small deterministic generator so the simulation is repeatable. */
function byteStream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % 256;
  };
}

test('3,000 simulated bot games finish with zero illegal moves', () => {
  const ruleSets: Rules[] = [
    { flushCompare: 'suit', passRule: 'reenter' },
    { flushCompare: 'suit', passRule: 'locked' },
    { flushCompare: 'rank', passRule: 'reenter' },
    { flushCompare: 'rank', passRule: 'locked' },
  ];
  let illegal = 0;
  let unfinished = 0;
  for (let gameNo = 0; gameNo < 3000; gameNo++) {
    let state = createGame(shuffledDeck(byteStream(gameNo + 1)), ruleSets[gameNo % 4]!);
    let moves = 0;
    while (state.winner === null && moves < 600) {
      const seat = state.turn;
      const move = chooseBotMove(state, seat);
      const result = move.type === 'play' ? playCards(state, seat, move.cards) : passTurn(state, seat);
      if (!result.ok) {
        illegal++;
        break;
      }
      state = result.state;
      moves++;
    }
    if (state.winner === null) unfinished++;
    else {
      assert.equal(state.hands[state.winner]!.length, 0);
      assert.equal(state.hands.filter((hand) => hand.length === 0).length, 1);
    }
  }
  assert.equal(illegal, 0);
  assert.equal(unfinished, 0);
});
