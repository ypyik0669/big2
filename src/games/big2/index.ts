/** Big 2 as the server's tables see it. Its rules are in `src/engine`, and its messages and screen are its own. */
import {
  chooseBotMove,
  createGame,
  isCard,
  passTurn,
  playCards,
  RANK_TWO,
  rankOf,
  safeAutoMove,
  SEATS,
  shuffledDeck,
  type Card,
  type GameState,
  type Move,
} from '../../engine/index.ts';
import type { RoomOptions } from '../../shared/protocol.ts';
import { placesBy, type Game } from '../game.ts';

export interface Big2State {
  options: RoomOptions;
  /** Null until the cards are dealt. */
  table: GameState | null;
  startingHands: Card[][];
  happened: never[];
}

/** Who did better: the winner, then the fewest cards left, then the fewest 2s, then who would have played soonest after the winner. */
function better(winner: number, hands: readonly (readonly Card[])[]): (a: number, b: number) => number {
  const twos = (seat: number) => hands[seat]!.filter((card) => rankOf(card) === RANK_TWO).length;
  const after = (seat: number) => (seat - winner + SEATS) % SEATS;
  return (a, b) => {
    if (a === winner || b === winner) return Number(b === winner) - Number(a === winner);
    return hands[a]!.length - hands[b]!.length || twos(a) - twos(b) || after(a) - after(b);
  };
}

/** Seat that receives the pool: of those still at the table, whoever did best. Null if nobody is. */
export function payeeSeat(winner: number, hands: readonly (readonly Card[])[], eligible: readonly boolean[]): number | null {
  const order = better(winner, hands);
  return hands.map((_, seat) => seat).filter((seat) => eligible[seat]).sort(order)[0] ?? null;
}

/** The most cards that can be played at once. */
const MOST_CARDS = 5;

/** A pass, or a play of one to five cards. Anything else is not a move: null. Whether it is allowed is for the rules to say. */
function readMove(raw: unknown): Move | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { type, cards } = raw as { type?: unknown; cards?: unknown };
  if (type === 'pass') return { type: 'pass' };
  if (type !== 'play' || !Array.isArray(cards) || cards.length < 1 || cards.length > MOST_CARDS || !cards.every(isCard)) return null;
  return { type: 'play', cards: [...cards] };
}

export const big2: Game<Big2State, Move, RoomOptions, null, never> = {
  id: 'big2',
  seats: { min: SEATS, max: SEATS, fillTo: SEATS },
  pace: 1,
  // The server reads the options itself: they are older than the other games, and it refuses what makes no sense.
  readOptions: (raw) => raw as RoomOptions,
  readMove,
  create: (options) => ({ options, table: null, startingHands: [], happened: [] }),
  needsDeal: ({ table }) => table === null,
  deal(state, nextByte) {
    const table = createGame(shuffledDeck(nextByte), state.options.rules);
    return { ...state, table, startingHands: table.hands.map((hand) => [...hand]) };
  },
  waitingFor: ({ table }) => (table && table.winner === null ? [table.turn] : []),
  turnOf: ({ table }) => (table && table.winner === null ? table.turn : null),
  apply(state, seat, sent) {
    // The server reads its moves itself too. Whatever reaches this is read once more: nothing but a pass is ever taken
    // as one, and nothing here throws.
    const move = readMove(sent);
    if (!move) return { ok: false, error: 'bad_message' };
    if (!state.table) return { ok: false, error: 'no_game' };
    const done = move.type === 'play' ? playCards(state.table, seat, move.cards) : passTurn(state.table, seat);
    return done.ok ? { ok: true, state: { ...state, table: done.state } } : done;
  },
  auto: ({ table }, seat) => safeAutoMove(table!, seat),
  bot: ({ table }, seat) => chooseBotMove(table!, seat),
  view: () => null,
  seconds: ({ options }) => options.timerSec,
  pause: () => 0,
  result({ table }) {
    if (!table || table.winner === null) return null;
    const { hands, winner } = table;
    return { places: placesBy(SEATS, better(winner, hands)), points: hands.map((hand) => 0 - hand.length || 0) };
  },
};
