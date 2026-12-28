import { isCard, sortCards, THREE_OF_DIAMONDS, type Card } from './cards.ts';
import { beats, classify, type Combo, type Rules } from './combos.ts';

export const SEATS = 4;

/** The whole table. Never mutated: every accepted move returns a new state. */
export interface GameState {
  rules: Rules;
  /** Cards held by each seat, sorted ascending. */
  hands: Card[][];
  /** Seat that must act now. */
  turn: number;
  /** The play to beat, or null when the current seat leads a new trick. */
  lastPlay: { seat: number; combo: Combo } | null;
  /** Seats that have passed since `lastPlay`. */
  passed: boolean[];
  /** True until the first play of the game, which must include 3♦. */
  isOpening: boolean;
  winner: number | null;
  /** Counts accepted moves. Clients echo it so stale or replayed requests can be refused. */
  seq: number;
}

export const MOVE_ERRORS = [
  'game_over',
  'not_your_turn',
  'cards_not_in_hand',
  'invalid_combo',
  'wrong_count',
  'not_higher',
  'must_include_3d',
  'cannot_pass_on_lead',
] as const;
export type MoveError = (typeof MOVE_ERRORS)[number];

export type MoveResult = { ok: true; state: GameState } | { ok: false; error: MoveError };

const fail = (error: MoveError): MoveResult => ({ ok: false, error });
const nobodyPassed = (): boolean[] => new Array<boolean>(SEATS).fill(false);

/** Deals `deck[k]` to seat `k % 4`. The holder of 3♦ leads. */
export function createGame(deck: readonly Card[], rules: Rules): GameState {
  if (deck.length !== 52 || new Set(deck).size !== 52 || !deck.every(isCard)) {
    throw new Error('A game needs a full deck of 52 distinct cards');
  }
  const hands: Card[][] = Array.from({ length: SEATS }, () => []);
  deck.forEach((card, k) => hands[k % SEATS]!.push(card));
  return {
    rules,
    hands: hands.map(sortCards),
    turn: hands.findIndex((hand) => hand.includes(THREE_OF_DIAMONDS)),
    lastPlay: null,
    passed: nobodyPassed(),
    isOpening: true,
    winner: null,
    seq: 0,
  };
}

/**
 * Who acts after `from`: the next seat clockwise that has not passed. Reaching
 * the seat that made the last play means everyone else passed and the trick is over.
 */
function nextToAct(from: number, lastSeat: number, passed: readonly boolean[]): { turn: number; trickOver: boolean } {
  for (let step = 1; step < SEATS; step++) {
    const seat = (from + step) % SEATS;
    if (seat === lastSeat) break;
    if (!passed[seat]) return { turn: seat, trickOver: false };
  }
  return { turn: lastSeat, trickOver: true };
}

export function playCards(state: GameState, seat: number, cards: readonly Card[]): MoveResult {
  if (state.winner !== null) return fail('game_over');
  if (seat !== state.turn) return fail('not_your_turn');

  const hand = state.hands[seat]!;
  if (new Set(cards).size !== cards.length || !cards.every((card) => hand.includes(card))) {
    return fail('cards_not_in_hand');
  }
  const combo = classify(cards, state.rules);
  if (!combo) return fail('invalid_combo');
  if (state.isOpening && !combo.cards.includes(THREE_OF_DIAMONDS)) return fail('must_include_3d');
  if (state.lastPlay) {
    if (combo.cards.length !== state.lastPlay.combo.cards.length) return fail('wrong_count');
    if (!beats(combo, state.lastPlay.combo)) return fail('not_higher');
  }

  const hands = state.hands.map((held, index) => (index === seat ? held.filter((card) => !cards.includes(card)) : held));
  const won = hands[seat]!.length === 0;
  // Re-enter rule: a new play reopens the trick to everyone. Locked rule: earlier passes stand.
  const passed = state.rules.passRule === 'reenter' ? nobodyPassed() : [...state.passed];
  const next = nextToAct(seat, seat, passed);

  return {
    ok: true,
    state: {
      rules: state.rules,
      hands,
      turn: won ? seat : next.turn,
      lastPlay: { seat, combo },
      passed,
      isOpening: false,
      winner: won ? seat : null,
      seq: state.seq + 1,
    },
  };
}

export function passTurn(state: GameState, seat: number): MoveResult {
  if (state.winner !== null) return fail('game_over');
  if (seat !== state.turn) return fail('not_your_turn');
  if (!state.lastPlay) return fail('cannot_pass_on_lead');

  const passed = [...state.passed];
  passed[seat] = true;
  const next = nextToAct(seat, state.lastPlay.seat, passed);

  return {
    ok: true,
    state: {
      ...state,
      turn: next.turn,
      lastPlay: next.trickOver ? null : state.lastPlay,
      passed: next.trickOver ? nobodyPassed() : passed,
      seq: state.seq + 1,
    },
  };
}
