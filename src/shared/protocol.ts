/** WebSocket messages shared by the game server and the web client. */
import { MOVE_ERRORS, type Card, type ComboType, type MoveError, type Rules } from '../engine/index.ts';
import type { GameId } from '../games/game.ts';
import type { Currency, Look } from './shop.ts';

export const TABLE_FEE = 100;
export const SIGNUP_CHIPS = 1000;
export const DAILY_CHIPS = 100;
export const NAME_MAX = 16;
export const TIMER_CHOICES = [20, 30, 45] as const;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

/** What this page understands. 2: tables for other games than Big 2. 3: looks, and buying them. */
export const PROTOCOL_VERSION = 3;

/** For Big 2. Other games read their own, and give whatever makes no sense its usual value. */
export interface RoomOptions {
  timerSec: (typeof TIMER_CHOICES)[number];
  rules: Rules;
}

export type ClientMsg =
  | { t: 'hello'; token?: string; v?: number }
  | { t: 'register'; name: string; adult: boolean }
  | { t: 'claimDaily' }
  /** Without a game it is Big 2. */
  | { t: 'createRoom'; game?: GameId; options: RoomOptions | object }
  | { t: 'joinRoom'; code: string }
  /** `waiting`: meant for the waiting room, where the fee comes back. If a game has begun by then, it does nothing. */
  | { t: 'leaveRoom'; waiting?: boolean }
  | { t: 'start' }
  | { t: 'play'; seq: number; cards: Card[] }
  | { t: 'pass'; seq: number }
  /** An answer to question `ask` at the table of any other game. */
  | { t: 'move'; ask: number; move: unknown }
  /** Has seen enough of what has just ended: the next deal may come. */
  | { t: 'ready' }
  /** How far whoever is on has pulled, turned or lifted something, from 0 to 1. The others see it happen. */
  | { t: 'gesture'; at: number }
  /** The result has been on the player's screen, so it need not be told again. */
  | { t: 'resultSeen' }
  /** From now on this look. */
  | { t: 'wear'; item: string }
  /** Wants to pay for something. The answer is the page to pay on. */
  | { t: 'buy'; item: string; currency: Currency }
  /** Back from that page. The payment may not have been heard of yet. */
  | { t: 'paidFor'; order: string }
  | { t: 'giveBack'; item: string }
  /** Wants a code with which another phone can take this player over, and uses one there. */
  | { t: 'moveOut' }
  | { t: 'moveIn'; code: string };

/** What somebody has to dress their table with. */
export interface WardrobeView {
  owned: string[];
  worn: Look;
  /** Sessions played and won, which some things are given for. */
  played: number;
  won: number;
  /** What can still be given back. */
  returnable: string[];
  /** Who sells, with everything the law wants shown. Null: nothing can be bought. */
  seller: { name: string; email: string; phone: string; address: string } | null;
}

export interface PlayerInfo {
  id: string;
  name: string;
  chips: number;
  dailyAvailable: boolean;
}

export interface SeatView {
  kind: 'empty' | 'human' | 'bot';
  name?: string;
  botNo?: number;
  connected?: boolean;
  /** What they dress their cards and table with. Bots have none of their own. */
  look?: Look;
}

interface AnyRoomView {
  code: string;
  phase: 'waiting' | 'playing';
  round: number;
  hostSeat: number;
  yourSeat: number;
  /** For games that take fewer or more people: as many as could sit here. */
  seats: SeatView[];
  fee: number;
}
export type RoomView = AnyRoomView & ({ game: 'big2'; options: RoomOptions } | { game: Exclude<GameId, 'big2'>; options: Record<string, unknown> });

/** What one player may know about a running game: their own hand and public information only. */
export interface GameView {
  seq: number;
  yourSeat: number;
  hand: Card[];
  counts: number[];
  turn: number;
  lastPlay: { seat: number; cards: Card[]; type: ComboType } | null;
  passed: boolean[];
  isOpening: boolean;
  /** Server time (epoch ms) at which the current turn is played automatically. */
  deadline: number;
  serverNow: number;
  /** SHA-256 of the deal seed, published before play so the deal can be checked afterwards. */
  deckCommit: string;
}

export interface GameResult {
  /** The seating as the game ended. Bots give up their seats right after. */
  seats: SeatView[];
  yourSeat: number;
  round: number;
  winnerSeat: number;
  /** Cards left in every hand when the game ended. */
  hands: Card[][];
  pool: number;
  /** Seat that received the pool. */
  paidToSeat: number | null;
  /** This player's chip change for the round, table fee included. */
  yourDelta: number;
  deckSeed: string;
  deckCommit: string;
  startingHand: Card[];
}

/** The table of any game but Big 2, as one player may see it. */
export interface TableView {
  game: GameId;
  /**
   * Counts what this seat has been told has happened: every seat has a count of its own, because not everything that
   * happens can be seen from every seat. After a gap, `events` do not tell the whole story.
   */
  seq: number;
  yourSeat: number;
  /** What the game shows this seat: see its `view`. */
  view: unknown;
  /** What has happened since the last update, in order. Empty if nothing has, or if it is not known what this page has seen. */
  events: unknown[];
  /** The question this player has to answer, numbered for this seat alone. It is sent back with the answer. */
  ask: number | null;
  /** The seat everyone can see is on. */
  turn: number | null;
  /**
   * Server time at which the question, or whoever's turn it is, is answered for them, and at which that clock starts.
   * An answer may be sent before `since`. It is taken, and carried out at `since`: nobody is ahead of the others for
   * not having waited until the table had shown what happened.
   */
  deadline: number | null;
  since: number | null;
  /** Server time of the next deal, while everybody looks at what has ended. */
  nextAt: number | null;
  /** Seats that have seen enough. */
  ready: number[];
  serverNow: number;
  /** SHA-256 of the seed of all deals of this session. */
  commit: string;
}

export interface TableResult {
  game: GameId;
  /** The seating as the game ended. */
  seats: SeatView[];
  yourSeat: number;
  round: number;
  /** Place of every seat, 0 for the best. */
  places: number[];
  /** They count at this table only, and are gone with it. */
  points: number[];
  pool: number;
  /** What each seat got from the pool. */
  paid: number[];
  /** This player's chip change for the round, table fee included. */
  yourDelta: number;
  view: unknown;
  seed: string;
  commit: string;
}

const SERVER_ERRORS = [
  'bad_message',
  'not_registered',
  'already_registered',
  'name_invalid',
  'adult_required',
  'room_not_found',
  'room_full',
  'room_in_progress',
  'already_in_room',
  'not_in_room',
  'not_host',
  'insufficient_chips',
  'daily_already_claimed',
  'no_game',
  'stale_seq',
  'too_fast',
  'not_allowed',
  'not_owned',
  'not_selling',
  'already_owned',
  'pay_unavailable',
  'not_returnable',
  'move_code_wrong',
] as const;
export type ErrorCode = MoveError | (typeof SERVER_ERRORS)[number];
/** Every code the server can answer with. The client needs wording for each. */
export const ERROR_CODES: readonly ErrorCode[] = [...MOVE_ERRORS, ...SERVER_ERRORS];

export type ServerMsg =
  | { t: 'welcome'; player: PlayerInfo | null }
  | { t: 'registered'; token: string; player: PlayerInfo }
  /** `refilled`: the chips had run too low for a seat, and have just been filled up again. */
  | { t: 'player'; player: PlayerInfo; refilled?: true }
  | { t: 'room'; room: RoomView | null }
  | { t: 'game'; game: GameView }
  | { t: 'gameOver'; result: GameResult }
  | { t: 'table'; table: TableView }
  | { t: 'tableOver'; result: TableResult }
  | { t: 'gesture'; seat: number; at: number }
  /** `got`: what has just become theirs. */
  | { t: 'wardrobe'; wardrobe: WardrobeView; got?: string[] }
  /** The page on which something can be paid for. */
  | { t: 'payAt'; url: string }
  /** What has become of something that was given back. `by_hand`: the seller has to send the money. */
  | { t: 'givenBack'; item: string; how: 'refunded' | 'by_hand' }
  | { t: 'moveCode'; code: string }
  | { t: 'error'; code: ErrorCode };
