import { randomInt, randomUUID } from 'node:crypto';
import { isCard, type Move } from '../engine/index.ts';
import { big2, type Big2State } from '../games/big2/index.ts';
import type { AnyGame, GameId } from '../games/game.ts';
import { GAMES } from '../games/index.ts';
import {
  DAILY_CHIPS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SIGNUP_CHIPS,
  TABLE_FEE,
  TIMER_CHOICES,
  type ErrorCode,
  type GameView,
  type PlayerInfo,
  type RoomOptions,
  type RoomView,
  type SeatView,
  type ServerMsg,
  type TableView,
} from '../shared/protocol.ts';
import { commitOf, keystream, newSeed } from './deal.ts';
import { acct, type Ledger } from './ledger.ts';
import { SLAM_SECONDS, slamsIn } from '../games/slams.ts';
import type { PlayerRecord } from './players.ts';
import type { Wardrobe } from './wardrobe.ts';

/** Calendar date in Singapore (also Malaysia's time zone), which decides the daily bonus day. */
export function singaporeDate(nowMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs));
}

/** Draws 6-character codes until one is free. */
export function newRoomCode(isTaken: (code: string) => boolean): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    if (!isTaken(code)) return code;
  }
}

/** The game somebody asks for. Pages from before there were others name none. */
function gameFor(id: unknown): AnyGame | null {
  if (id === undefined || id === big2.id) return big2;
  return typeof id === 'string' && Object.hasOwn(GAMES, id) ? GAMES[id as GameId]! : null;
}

function parseOptions(raw: unknown): RoomOptions | null {
  if (!raw || typeof raw !== 'object') return null;
  const { timerSec, rules } = raw as { timerSec?: unknown; rules?: { flushCompare?: unknown; passRule?: unknown } };
  const timer = TIMER_CHOICES.find((choice) => choice === timerSec);
  if (timer === undefined || !rules || typeof rules !== 'object') return null;
  const { flushCompare, passRule } = rules;
  if (flushCompare !== 'suit' && flushCompare !== 'rank') return null;
  if (passRule !== 'reenter' && passRule !== 'locked') return null;
  return { timerSec: timer, rules: { flushCompare, passRule } };
}

interface HumanSeat {
  kind: 'human';
  playerId: string;
  name: string;
  /** Walked away mid-game: a bot finishes the hand and this player cannot be paid. */
  left: boolean;
  /** Was connected at some point in the current game. */
  seen: boolean;
  /** Identifies this seating's table fee in the ledger. */
  stake: string;
}
interface BotSeat {
  kind: 'bot';
  botNo: number;
}
type Seat = HumanSeat | BotSeat | null;

/** Something a seat has to answer. */
interface Ask {
  id: number;
  /** When the clock starts: everybody sees first what has just happened. */
  since: number;
  /** When the time is up for someone who is there. */
  ends: number;
  /** When it is up as things are: sooner for someone who is not there, or a bot. */
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** One session of a game. The state belongs to the game, and only the game looks into it. */
interface Table {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  state: any;
  seed: Buffer;
  commit: string;
  /** All chance in this session, in order. */
  nextByte: () => number;
  /**
   * By seat: how much each has been told has happened, and what each was told last. What a seat cannot see is not
   * counted for it and not sent to it, or the count and the messages would tell that somebody else has just answered.
   */
  steps: number[];
  told: (string | null)[];
  /** By seat. Several can be asked at once. */
  asks: (Ask | null)[];
  /** By seat: how many questions each has had. A number that all shared would tell who else has been asked in between. */
  asked: number[];
  /**
   * Answers that came before the clock of their question had started, in the order in which they came. They are
   * carried out when it starts: nobody gets ahead of the others by not waiting for the table to show the deal.
   */
  early: { seat: number; ask: Ask; move: unknown }[];
  earlyTimer: ReturnType<typeof setTimeout> | null;
  /** While everybody looks at what has just ended: when the next deal comes, and who has seen enough. */
  nextAt: number | null;
  ready: Set<number>;
  dealTimer: ReturnType<typeof setTimeout> | null;
  pool: number;
}

interface Room {
  /** Ledger identity. Unlike the code it is never reused. */
  id: string;
  code: string;
  game: AnyGame;
  options: unknown;
  hostId: string;
  /** As many as can sit here. While a game is on, only those who play. */
  seats: Seat[];
  round: number;
  stakeSeq: number;
  table: Table | null;
}

export interface GameServerDeps {
  ledger: Ledger;
  wardrobe: Pick<Wardrobe, 'look' | 'finished' | 'toTheTable'> & Partial<Pick<Wardrobe, 'forget'>>;
  /** What somebody has to wear has changed. `got`: what is new. */
  tellWardrobe(playerId: string, got: string[]): void;
  send(playerId: string, msg: ServerMsg): void;
  isOnline(playerId: string): boolean;
  now(): number;
  /** Bots wait a random time in this range before moving. */
  botDelayMs: [number, number];
  /** Replaces the room's turn timer. For tests. */
  turnMsOverride?: number;
  /** Turn time for a human whose connection is down. */
  awayTurnMs: number;
  /** Replaces the time to look at a hand that has ended. For tests. */
  pauseMsOverride?: number;
  /** Replaces the time it takes to see what has happened. For tests. */
  showMsOverride?: number;
  /** How long a disconnected player keeps a seat in a waiting room. */
  waitingGraceMs: number;
  /** After a dozen moves in a row, how long until one more is listened to. 0: no limit. */
  moveRateLimitMs: number;
  /** Told about errors thrown inside timers, which have no request to answer. Defaults to the console. */
  reportError?: (error: unknown) => void;
}

const isPresent = (seat: Seat): seat is HumanSeat => seat?.kind === 'human' && !seat.left;

/** What the result of Big 2 says about the cards. */
function bigTwoEnd({ table, startingHands }: Big2State, yourSeat: number) {
  return { winnerSeat: table!.winner!, hands: table!.hands, startingHand: startingHands[yourSeat]! };
}

/** How many results are kept until they have been seen. The oldest gives way: that player may never come back for it. */
const UNSEEN_RESULTS_MAX = 1000;
/** Moves that may come one right after the other. Ten quick taps in a row are a person; hundreds are not. */
const MOVE_BURST = 12;

/**
 * Everything that happens at the tables. It owns all game state and is the only
 * writer of chips; clients send intents and receive views.
 */
export class GameServer {
  private readonly deps: GameServerDeps;
  private readonly rooms = new Map<string, Room>();
  private readonly roomOf = new Map<string, Room>();
  private readonly records = new Map<string, PlayerRecord>();
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** How many moves each player may still make at once, and when that was counted. */
  private readonly moves = new Map<string, { left: number; at: number }>();
  /**
   * The last result of each player, until their page says it has been on the screen. Sending it is not enough:
   * a phone that is asleep or has lost its signal looks connected for some seconds more.
   */
  private readonly unseen = new Map<string, ServerMsg>();

  constructor(deps: GameServerDeps) {
    this.deps = deps;
  }

  // --- Accounts ---

  playerInfo(player: PlayerRecord): PlayerInfo {
    const { ledger, now } = this.deps;
    return {
      id: player.id,
      name: player.name,
      chips: ledger.balance(acct.player(player.id)),
      dailyAvailable: !ledger.hasPosting(this.dailyKey(player.id, now())),
    };
  }

  grantSignup(playerId: string) {
    this.deps.ledger.post(`signup:${playerId}`, 'signup', [
      { account: acct.grants, amount: -SIGNUP_CHIPS },
      { account: acct.player(playerId), amount: SIGNUP_CHIPS },
    ]);
  }

  claimDaily(player: PlayerRecord) {
    const result = this.deps.ledger.post(this.dailyKey(player.id, this.deps.now()), 'daily', [
      { account: acct.grants, amount: -DAILY_CHIPS },
      { account: acct.player(player.id), amount: DAILY_CHIPS },
    ]);
    if (result !== 'ok') return this.fail(player.id, 'daily_already_claimed');
    this.sendPlayer(player.id);
  }

  private dailyKey(playerId: string, nowMs: number): string {
    return `daily:${playerId}:${singaporeDate(nowMs)}`;
  }

  /**
   * Nobody is ever short of chips for a seat. Whoever has less than a table fee, and none held at a table, is filled
   * up to what a new player has, from where sign-up and daily chips come from. True if that was done.
   */
  private refill(playerId: string): boolean {
    const { ledger } = this.deps;
    const chips = ledger.balance(acct.player(playerId));
    if (chips >= TABLE_FEE) return false;
    // Numbered for each player: the same filling-up cannot be written twice.
    const time = ledger.keysWithPrefix(`refill:${playerId}:`).length + 1;
    const posted = ledger.post(`refill:${playerId}:${time}`, 'refill', [
      { account: acct.grants, amount: chips - SIGNUP_CHIPS },
      { account: acct.player(playerId), amount: SIGNUP_CHIPS - chips },
    ]);
    return posted === 'ok';
  }

  /** Nothing is kept in memory of somebody who has neither a seat nor a connection. They are read again when they come back. */
  private forget(playerId: string) {
    if (this.roomOf.has(playerId) || this.deps.isOnline(playerId)) return;
    this.records.delete(playerId);
    this.moves.delete(playerId);
    this.deps.wardrobe.forget?.(playerId);
  }

  /**
   * Somebody has left a table or been sent from it. They are told what they have now, filled up first if it is too
   * little for another seat. Whoever is not there is filled up, if need be, when they come back.
   */
  private afterTable(playerId: string) {
    this.attempt(() => {
      if (this.deps.isOnline(playerId)) this.sendPlayer(playerId, !this.roomOf.has(playerId) && this.refill(playerId));
    });
    this.forget(playerId);
  }

  // --- Connections ---

  /** Called when a player's connection is established or asks to be brought up to date. */
  connected(player: PlayerRecord) {
    this.records.set(player.id, player);
    this.cancelGrace(player.id);
    const result = this.unseen.get(player.id);
    if (result) this.deps.send(player.id, result);
    const room = this.roomOf.get(player.id);
    if (!room) {
      // Before the news that they sit nowhere, which a page takes as the end of the greeting. If it cannot be written
      // now, the greeting ends all the same, and they are filled up when they sit down.
      this.attempt(() => {
        if (this.refill(player.id)) this.sendPlayer(player.id, true);
      });
      return this.deps.send(player.id, { t: 'room', room: null });
    }
    const seat = this.seatOf(room, player.id);
    (room.seats[seat] as HumanSeat).seen = true;
    this.sendRoom(room);
    if (!room.table) return;
    // Their time was cut short while they were away. They have the rest of it again, and the clock of everyone who can see it says so.
    if (room.table.asks[seat]) this.armClock(room, seat);
    this.sendGame(room, false, seat);
  }

  /** They have put something else on: the others at the table see it. */
  dressed(player: PlayerRecord) {
    const room = this.roomOf.get(player.id);
    if (!room) return;
    // Shown at a table where a game is on, it has been used, just as if they had sat down with it.
    if (room.table) this.deps.wardrobe.toTheTable(player.id);
    this.sendRoom(room);
  }
  /** Whether they sit at a table. */
  seated(player: PlayerRecord): boolean {
    return this.roomOf.has(player.id);
  }

  resultSeen(player: PlayerRecord) {
    this.unseen.delete(player.id);
  }

  disconnected(playerId: string) {
    const room = this.roomOf.get(playerId);
    if (!room) return this.forget(playerId);
    if (room.table) {
      // Don't make the table wait a full turn for someone who is not there. Only those who can see that clock are told
      // of it: nobody learns from this whether a question was open that they could not see.
      const seat = this.seatOf(room, playerId);
      if (room.table.asks[seat]) this.armClock(room, seat);
      this.sendGame(room);
      this.dealIfReady(room);
      if (!room.table) return;
    } else {
      this.startGrace(room, playerId);
    }
    this.sendRoom(room);
  }

  /** A player who is not there keeps a seat in a waiting room for a while, then is refunded and gives it up. */
  private startGrace(room: Room, playerId: string) {
    this.cancelGrace(playerId);
    const timer = this.later(() => {
      this.graceTimers.delete(playerId);
      const stillWaiting = this.roomOf.get(playerId) === room && !room.table;
      if (!stillWaiting || this.deps.isOnline(playerId)) return;
      try {
        this.removeFromRoom(room, playerId);
      } catch (error) {
        // The fee could not be given back, so they still sit there. After the same while it is tried again.
        this.startGrace(room, playerId);
        throw error;
      }
    }, this.deps.waitingGraceMs);
    this.graceTimers.set(playerId, timer);
  }

  /**
   * setTimeout for game logic. A throw inside a bare timer would be an uncaught
   * exception and end the process, and every table with it.
   */
  private later(run: () => void, delayMs: number): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      try {
        run();
      } catch (error) {
        this.report(error);
      }
    }, delayMs);
  }
  private report(error: unknown) {
    (this.deps.reportError ?? ((problem) => console.error('Something went wrong at the tables', problem)))(error);
  }

  private cancelGrace(playerId: string) {
    clearTimeout(this.graceTimers.get(playerId));
    this.graceTimers.delete(playerId);
  }

  /** Stops every timer. Fees still held are refunded by `recoverEscrow` on the next start. */
  close() {
    for (const timer of this.graceTimers.values()) clearTimeout(timer);
    this.graceTimers.clear();
    for (const room of this.rooms.values()) this.stopClocks(room);
  }

  private stopClocks({ table }: Room) {
    if (!table) return;
    for (const ask of table.asks) if (ask?.timer) clearTimeout(ask.timer);
    if (table.dealTimer) clearTimeout(table.dealTimer);
    if (table.earlyTimer) clearTimeout(table.earlyTimer);
  }

  // --- Rooms ---

  createRoom(player: PlayerRecord, rawGame: unknown, rawOptions: unknown) {
    const game = gameFor(rawGame);
    if (!game) return this.fail(player.id, 'bad_message');
    const options = game === big2 ? parseOptions(rawOptions) : game.readOptions(rawOptions);
    if (!options) return this.fail(player.id, 'bad_message');
    if (this.roomOf.has(player.id)) return this.fail(player.id, 'already_in_room');

    const room: Room = {
      id: randomUUID(),
      code: newRoomCode((code) => this.rooms.has(code)),
      game,
      options,
      hostId: player.id,
      seats: new Array<Seat>(game.seats.max).fill(null),
      round: 1,
      stakeSeq: 0,
      table: null,
    };
    const seated = this.seat(room, 0, player);
    if (!seated) return this.fail(player.id, 'insufficient_chips');
    this.rooms.set(room.code, room);
    this.sendRoom(room);
    this.sendPlayer(player.id, seated.refilled);
  }

  /** `knowsGames`: the page can show tables of other games than Big 2. */
  joinRoom(player: PlayerRecord, rawCode: unknown, knowsGames: boolean) {
    if (typeof rawCode !== 'string') return this.fail(player.id, 'bad_message');
    if (this.roomOf.has(player.id)) return this.fail(player.id, 'already_in_room');
    const room = this.rooms.get(rawCode.trim().toUpperCase());
    if (!room) return this.fail(player.id, 'room_not_found');
    if (room.game !== big2 && !knowsGames) return this.fail(player.id, 'bad_message');
    if (room.table) return this.fail(player.id, 'room_in_progress');
    const free = room.seats.indexOf(null);
    if (free < 0) return this.fail(player.id, 'room_full');
    const seated = this.seat(room, free, player);
    if (!seated) return this.fail(player.id, 'insufficient_chips');
    this.sendRoom(room);
    this.sendPlayer(player.id, seated.refilled);
  }

  leaveRoom(player: PlayerRecord, waiting: boolean) {
    const room = this.roomOf.get(player.id);
    if (!room) return this.fail(player.id, 'not_in_room');
    // The game began while this was on its way. Leaving now costs the fee, and the player has not been told so.
    if (waiting && room.table) return;
    this.removeFromRoom(room, player.id);
  }

  /**
   * Holds the table fee and sits the player down. `refilled`: they were short of chips for it, and have been filled
   * up first. Null if the fee could not be held all the same.
   */
  private seat(room: Room, index: number, player: PlayerRecord): { refilled: boolean } | null {
    const refilled = this.refill(player.id);
    const stake = this.holdFee(room, player.id);
    if (!stake) {
      // No seat after all. That they were filled up is said all the same.
      if (refilled) this.sendPlayer(player.id, true);
      return null;
    }
    room.seats[index] = { kind: 'human', playerId: player.id, name: player.name, left: false, seen: true, stake };
    this.roomOf.set(player.id, room);
    return { refilled };
  }

  private holdFee(room: Room, playerId: string): string | null {
    const stake = `${room.id}:${room.round}:${playerId}:${room.stakeSeq++}`;
    const result = this.deps.ledger.post(`fee:${stake}`, 'fee', [
      { account: acct.player(playerId), amount: -TABLE_FEE },
      { account: acct.escrow(room.id), amount: TABLE_FEE },
    ]);
    return result === 'ok' ? stake : null;
  }

  /**
   * Gives a held fee back. Not for a game whose pool has been paid: that fee went out with the pool, and giving it
   * back as well would make chips out of nothing. False if there was nothing to give back.
   */
  private refund(stake: string): boolean {
    const { ledger } = this.deps;
    const [roomId, round, playerId] = stake.split(':');
    if (ledger.hasPosting(`payout:${roomId}:${round}`)) return false;
    const posted = ledger.post(`refund:${stake}`, 'refund', [
      { account: acct.escrow(roomId!), amount: -TABLE_FEE },
      { account: acct.player(playerId!), amount: TABLE_FEE },
    ]);
    return posted === 'ok';
  }
  /** For where one thing that cannot be done must not keep the rest from being done. */
  private attempt(run: () => void) {
    try {
      run();
    } catch (error) {
      this.report(error);
    }
  }

  private removeFromRoom(room: Room, playerId: string) {
    const index = this.seatOf(room, playerId);
    const seat = room.seats[index] as HumanSeat;
    // The fee goes back before the seat is forgotten. If that cannot be written, nothing has changed: they still sit
    // here, cannot sit down anywhere else on top of it, and can leave again.
    if (!room.table) this.refund(seat.stake);
    this.roomOf.delete(playerId);
    this.cancelGrace(playerId);

    if (room.table) {
      // The fee stays in the pool and a bot plays out the hand.
      seat.left = true;
      if (!room.seats.some(isPresent)) {
        // Nobody is left to play for: the game is off, and everybody who paid into it is told what they have again.
        this.deps.send(playerId, { t: 'room', room: null });
        return this.cancelGame(room);
      }
      if (room.table.asks[index]) this.armClock(room, index);
      this.passHostOn(room);
      this.sendRoom(room);
      this.sendGame(room);
      this.dealIfReady(room);
    } else {
      room.seats[index] = null;
      if (room.seats.some(isPresent)) {
        this.passHostOn(room);
        this.sendRoom(room);
      } else {
        this.rooms.delete(room.code);
      }
    }
    this.deps.send(playerId, { t: 'room', room: null });
    // Whoever walked away from a game may have too little left for another seat.
    this.afterTable(playerId);
  }

  /** If the host is not one of these any more, the role goes to someone who is here, if anyone is. */
  private passHostOn(room: Room, candidates = room.seats.filter(isPresent)) {
    if (candidates.some((seat) => seat.playerId === room.hostId)) return;
    const next = candidates.find((seat) => this.deps.isOnline(seat.playerId)) ?? candidates[0]!;
    room.hostId = next.playerId;
  }

  /**
   * Nobody can be paid: every human has walked away from a running game, or its end could not be written. Everyone is
   * refunded and the table is gone. A fee that cannot be given back now comes back when the server starts again.
   */
  private cancelGame(room: Room) {
    this.stopClocks(room);
    room.table = null;
    this.rooms.delete(room.code);
    for (const seat of room.seats) {
      if (seat?.kind !== 'human') continue;
      this.attempt(() => this.refund(seat.stake));
      if (!seat.left) {
        // Still at the table, which has gone from under them.
        this.roomOf.delete(seat.playerId);
        this.cancelGrace(seat.playerId);
        this.fail(seat.playerId, 'bad_message');
        this.deps.send(seat.playerId, { t: 'room', room: null });
      }
      this.afterTable(seat.playerId);
    }
  }

  // --- Playing ---

  start(player: PlayerRecord) {
    const room = this.roomOf.get(player.id);
    if (!room) return this.fail(player.id, 'not_in_room');
    // An impatient second tap: what it asks for has already happened.
    if (room.table) return;
    // While the host is away the others need not wait for them.
    if (room.hostId !== player.id && this.deps.isOnline(room.hostId)) return this.fail(player.id, 'not_host');

    const { game } = room;
    let botNo = 1;
    const bot = (): Seat => ({ kind: 'bot', botNo: botNo++ });
    // Where the number of players is fixed, everyone stays in their seat. Otherwise they move together.
    if (game.seats.min === game.seats.max) room.seats = room.seats.map((seat) => seat ?? bot());
    else {
      room.seats = room.seats.filter(isPresent);
      while (room.seats.length < game.seats.fillTo) room.seats.push(bot());
    }
    for (const seat of room.seats) {
      if (!isPresent(seat)) continue;
      seat.seen = this.deps.isOnline(seat.playerId);
      this.deps.wardrobe.toTheTable(seat.playerId);
    }
    const seed = newSeed();
    room.table = {
      state: game.create(room.options, room.seats.length),
      seed,
      commit: commitOf(seed),
      nextByte: keystream(seed),
      steps: room.seats.map(() => 0),
      told: room.seats.map(() => null),
      asks: room.seats.map(() => null),
      asked: room.seats.map(() => 0),
      early: [],
      earlyTimer: null,
      nextAt: null,
      ready: new Set(),
      dealTimer: null,
      pool: TABLE_FEE * room.seats.filter(isPresent).length,
    };
    // The result of the last game must not get in the way of this one.
    for (const seat of room.seats) if (isPresent(seat)) this.unseen.delete(seat.playerId);
    this.sendRoom(room);
    this.deal(room);
  }

  /**
   * False for somebody who has sent more moves in a row than a person makes. After a dozen at once, one more is
   * listened to every `moveRateLimitMs`: taps that come in quick pairs or runs are all taken, and a program that
   * sends without end is not.
   */
  private mayMove(playerId: string): boolean {
    const every = this.deps.moveRateLimitMs;
    if (every <= 0) return true;
    const now = this.deps.now();
    const spent = this.moves.get(playerId) ?? { left: MOVE_BURST, at: now };
    spent.left = Math.min(MOVE_BURST, spent.left + (now - spent.at) / every);
    spent.at = now;
    this.moves.set(playerId, spent);
    if (spent.left < 1) return false;
    spent.left -= 1;
    return true;
  }

  /** A `play` or `pass` request from a player of Big 2. Nothing in it is trusted. */
  move(player: PlayerRecord, msg: { t: 'play' | 'pass'; seq?: unknown; cards?: unknown }) {
    const room = this.roomOf.get(player.id);
    const table = room?.table;
    if (!room || !table) return this.fail(player.id, 'no_game');
    if (room.game !== big2) return this.fail(player.id, 'bad_message');
    if (!this.mayMove(player.id)) return this.fail(player.id, 'too_fast');

    if (!Number.isInteger(msg.seq)) return this.fail(player.id, 'bad_message');
    if (msg.seq !== (table.state as Big2State).table!.seq) return this.fail(player.id, 'stale_seq');

    let move: Move = { type: 'pass' };
    if (msg.t === 'play') {
      const { cards } = msg;
      if (!Array.isArray(cards) || cards.length < 1 || cards.length > 5 || !cards.every(isCard)) {
        return this.fail(player.id, 'bad_message');
      }
      move = { type: 'play', cards };
    }
    const error = this.applyMove(room, this.seatOf(room, player.id), move);
    if (error) this.fail(player.id, error as ErrorCode);
  }

  /** What a player of any other game answers. Nothing in it is trusted. */
  answer(player: PlayerRecord, msg: { ask?: unknown; move?: unknown }) {
    const room = this.roomOf.get(player.id);
    if (!room?.table) return this.fail(player.id, 'no_game');
    if (room.game === big2 || !Number.isInteger(msg.ask)) return this.fail(player.id, 'bad_message');
    if (!this.mayMove(player.id)) return this.fail(player.id, 'too_fast');
    const seat = this.seatOf(room, player.id);
    const { table } = room;
    const ask = table.asks[seat];
    if (!ask || ask.id !== msg.ask) return this.fail(player.id, 'stale_seq');
    const move = room.game.readMove(msg.move);
    if (move === null) return this.fail(player.id, 'bad_message');
    if (this.deps.now() < ask.since) {
      // The table is still showing what has just happened, and no clock has started. A page that was asleep shows the
      // table at once and may answer already. That is taken, and it counts from the start of the clock, not before.
      // One answer to a question: what a hurried finger sends after it changes nothing, and is not looked at.
      if (table.early.some((held) => held.ask === ask)) return;
      if (!room.game.apply(table.state, seat, move).ok) return this.fail(player.id, 'not_allowed');
      table.early.push({ seat, ask, move });
      return this.armEarly(room);
    }
    // Whatever came early comes first.
    this.takeEarly(room);
    if (room.table !== table || table.asks[seat] !== ask) return this.fail(player.id, 'stale_seq');
    if (this.applyMove(room, seat, move)) this.fail(player.id, 'not_allowed');
  }

  /** Sets the clock for the answers that came early: the first of their questions to start. */
  private armEarly(room: Room) {
    const table = room.table!;
    if (table.earlyTimer) clearTimeout(table.earlyTimer);
    table.earlyTimer = null;
    if (table.early.length === 0) return;
    const next = Math.min(...table.early.map(({ ask }) => ask.since));
    table.earlyTimer = this.later(() => {
      table.earlyTimer = null;
      if (room.table === table) this.takeEarly(room);
    }, Math.max(0, next - this.deps.now()));
  }
  /** Carries out the answers that came early and whose clock has started by now, in the order in which they came. */
  private takeEarly(room: Room) {
    const table = room.table!;
    while (room.table === table) {
      const now = this.deps.now();
      const at = table.early.findIndex(({ ask }) => ask.since <= now);
      if (at < 0) break;
      const [{ seat, ask, move }] = table.early.splice(at, 1) as [Table['early'][number]];
      const player = room.seats[seat];
      // The question has gone in the meantime, or the player has: then so has the answer.
      if (table.asks[seat] !== ask || !isPresent(player)) continue;
      this.attempt(() => {
        if (this.applyMove(room, seat, move)) this.fail(player.playerId, 'not_allowed');
      });
    }
    if (room.table === table) this.armEarly(room);
  }

  /** Passes on how far whoever is on has pulled something, so that the others see it happen. */
  gesture(player: PlayerRecord, at: unknown) {
    const room = this.roomOf.get(player.id);
    if (!room?.table || typeof at !== 'number' || !Number.isFinite(at)) return;
    const seat = this.seatOf(room, player.id);
    if (room.game.turnOf(room.table.state) !== seat) return;
    room.seats.forEach((other, index) => {
      if (index !== seat && isPresent(other)) this.deps.send(other.playerId, { t: 'gesture', seat, at: Math.min(1, Math.max(0, at)) });
    });
  }

  /** The one place a game moves forward, whoever the move came from. Returns why not, if it did not. */
  private applyMove(room: Room, seat: number, move: unknown): string | null {
    const table = room.table!;
    const result = room.game.apply(table.state, seat, move);
    if (!result.ok) return result.error;
    table.state = result.state;
    this.goOn(room, seat);
    return null;
  }

  private deal(room: Room) {
    const table = room.table!;
    if (table.dealTimer) clearTimeout(table.dealTimer);
    table.dealTimer = null;
    table.state = room.game.deal(table.state, table.nextByte);
    this.goOn(room, null);
  }

  /** Something has happened: asks whoever has to answer now, tells everyone, and sees to what comes next. */
  private goOn(room: Room, mover: number | null) {
    const table = room.table!;
    const { game } = room;
    table.nextAt = null;
    table.ready.clear();
    this.askSeats(room, mover);
    if (game.needsDeal(table.state)) {
      const pause = game.pause(table.state) * 1000;
      if (pause === 0) return this.deal(room);
      const wait = (this.deps.pauseMsOverride ?? pause) + this.showMs(room);
      table.nextAt = this.deps.now() + wait;
      table.dealTimer = this.later(() => {
        if (room.table === table) this.deal(room);
      }, wait);
    }
    this.sendGame(room, true);
    if (!game.result(table.state)) return this.dealIfReady(room);
    try {
      this.settle(room);
    } catch (error) {
      // A game that is over and still stands has no clock and no move left to end it.
      this.report(error);
      if (room.table === table) this.cancelGame(room);
    }
  }

  /** How long the tables take to show what has just happened. */
  private showMs({ game, table }: Room): number {
    const seconds = (game.shows?.(table!.state) ?? 0) + slamsIn(game.id, table!.state.happened).length * SLAM_SECONDS;
    return this.deps.showMsOverride ?? Math.round(seconds * 1000);
  }

  /** Has seen enough of what has just ended. */
  ready(player: PlayerRecord) {
    const room = this.roomOf.get(player.id);
    if (!room?.table || room.table.nextAt === null) return;
    room.table.ready.add(this.seatOf(room, player.id));
    this.sendGame(room);
    this.dealIfReady(room);
  }
  /** Nobody has to wait for people who are not there. */
  private dealIfReady(room: Room) {
    const { table } = room;
    if (!table || table.nextAt === null) return;
    const looking = room.seats.some((seat, index) => isPresent(seat) && this.deps.isOnline(seat.playerId) && !table.ready.has(index));
    if (!looking) this.deal(room);
  }

  /**
   * Gives every seat that has to answer a question with a clock of its own. Someone who was being asked already, and
   * did not move themselves, still has the same question and the time that was left.
   */
  private askSeats(room: Room, mover: number | null) {
    const table = room.table!;
    const waiting = new Set(room.game.waitingFor(table.state));
    // Whoever is asked now is asked at the same moment: one clock is read for all of them, so that none starts a
    // millisecond before another, which would put its answer first among those that came early.
    const since = this.deps.now() + this.showMs(room);
    for (const seat of room.seats.keys()) {
      const before = table.asks[seat];
      if (before && waiting.has(seat) && mover !== null && mover !== seat) continue;
      if (before?.timer) clearTimeout(before.timer);
      table.asks[seat] = null;
      if (!waiting.has(seat)) continue;
      const time = this.deps.turnMsOverride ?? room.game.seconds(table.state, seat) * 1000;
      table.asks[seat] = { id: ++table.asked[seat]!, since, ends: since + time, deadline: 0, timer: null };
      this.armClock(room, seat);
    }
  }

  /**
   * Sets the clock for a seat that has been asked: what is left of the time for a human who is there, no more than a
   * moment for one who is not, and a short pause for a bot. Done again when a player goes or comes back.
   */
  private armClock(room: Room, index: number) {
    const table = room.table!;
    const ask = table.asks[index]!;
    const { game } = room;
    const { botDelayMs, awayTurnMs, isOnline, now } = this.deps;
    const seat = room.seats[index]!;

    const at = now();
    const from = Math.max(at, ask.since);
    const human = isPresent(seat);
    if (human) ask.deadline = isOnline(seat.playerId) ? ask.ends : Math.min(ask.ends, from + awayTurnMs);
    else ask.deadline = from + Math.round((botDelayMs[0] + Math.random() * (botDelayMs[1] - botDelayMs[0])) * game.pace);

    if (ask.timer) clearTimeout(ask.timer);
    ask.timer = this.later(() => {
      if (room.table !== table || table.asks[index] !== ask) return;
      ask.timer = null;
      if (!human && this.botMoves(room, index)) return;
      this.applyMove(room, index, game.auto(table.state, index));
    }, Math.max(0, ask.deadline - at));
  }
  /** False if the bot did not find a move that is allowed. The table must not stand still for that. */
  private botMoves(room: Room, seat: number): boolean {
    let move: unknown;
    try {
      move = room.game.bot(room.table!.state, seat, Math.random);
    } catch (error) {
      this.report(error);
      return false;
    }
    return this.applyMove(room, seat, move) === null;
  }

  /**
   * Pays the pool, shows everyone the result, and sets the table up for another round. The pool is written first and
   * the table ends right after it, so that nothing that goes wrong further down can pay twice or leave the game standing.
   */
  private settle(room: Room) {
    const table = room.table!;
    const { game } = room;
    const { pool, state } = table;
    const { places, points } = game.result(state)!;
    // The best placed of the people who are still at the table. Bots take no chips.
    const people = [...room.seats.keys()].filter((index) => isPresent(room.seats[index]!));
    const best = Math.min(...people.map((index) => places[index]!));
    const payees = people.filter((index) => places[index] === best);
    const paid = room.seats.map(() => 0);
    payees.forEach((index, i) => (paid[index] = Math.floor(pool / payees.length) + Number(i < pool % payees.length)));
    // What each of them is shown of the end, while the table is still there to be looked at.
    const shown = room.seats.map((seat, index) => (isPresent(seat) ? { seats: this.roomView(room, index).seats, view: game === big2 ? null : this.shownTo(room, index) } : null));
    if (payees.length > 0) {
      try {
        this.deps.ledger.post(`payout:${room.id}:${room.round}`, 'payout', [
          { account: acct.escrow(room.id), amount: -pool },
          ...payees.map((index) => ({ account: acct.player((room.seats[index] as HumanSeat).playerId), amount: paid[index]! })),
        ]);
      } catch (error) {
        // Without the pool there is no result. Everyone has their fee back instead, unless the pool was written after all.
        this.report(error);
        return this.cancelGame(room);
      }
    }
    this.stopClocks(room);
    room.table = null;
    const round = room.round++;

    room.seats.forEach((seat, index) => {
      if (!isPresent(seat)) return;
      const common = { seats: shown[index]!.seats, yourSeat: index, round, pool, yourDelta: paid[index]! - TABLE_FEE };
      const seed = table.seed.toString('hex');
      const over: ServerMsg =
        game === big2
          ? { t: 'gameOver', result: { ...common, ...bigTwoEnd(state as Big2State, index), paidToSeat: payees[0] ?? null, deckSeed: seed, deckCommit: table.commit } }
          : { t: 'tableOver', result: { ...common, game: game.id, places, points, paid, view: shown[index]!.view, seed, commit: table.commit } };
      this.keepUntilSeen(seat.playerId, over);
      this.deps.send(seat.playerId, over);
      this.attempt(() => {
        // What is worn when the result is shown has been to a table, whenever it was put on.
        this.deps.wardrobe.toTheTable(seat.playerId);
        if (seat.seen) this.deps.tellWardrobe(seat.playerId, this.deps.wardrobe.finished(seat.playerId, places[index] === 0));
      });
    });

    // Next round: bots give up their seats, and so does anyone who was away for the whole game. Everyone else
    // pays in again. Someone who has only just dropped off, to answer a message perhaps, has a while to come back.
    const dropped: { playerId: string; why: ErrorCode }[] = [];
    const refilled = new Set<string>();
    const kept = room.seats.map((seat) => {
      if (!isPresent(seat)) return null;
      let stake: string | null = null;
      let why: ErrorCode = 'insufficient_chips';
      try {
        if (seat.seen) {
          // Whoever has lost too much for another game is filled up, and stays.
          if (this.refill(seat.playerId)) refilled.add(seat.playerId);
          stake = this.holdFee(room, seat.playerId);
        }
      } catch (error) {
        this.report(error);
        why = 'bad_message';
      }
      if (stake) {
        if (!this.deps.isOnline(seat.playerId)) this.startGrace(room, seat.playerId);
        return { ...seat, stake };
      }
      this.roomOf.delete(seat.playerId);
      dropped.push({ playerId: seat.playerId, why });
      return null;
    });
    room.seats = [...kept, ...new Array<Seat>(game.seats.max - kept.length).fill(null)];
    for (const { playerId, why } of dropped) {
      if (this.deps.isOnline(playerId)) {
        this.fail(playerId, why);
        this.deps.send(playerId, { t: 'room', room: null });
      }
      this.afterTable(playerId);
    }

    const staying = room.seats.filter(isPresent);
    if (staying.length === 0) {
      this.rooms.delete(room.code);
      return;
    }
    // Whoever is here must be able to start the next game.
    const here = staying.filter((seat) => this.deps.isOnline(seat.playerId));
    this.passHostOn(room, here.length > 0 ? here : staying);
    this.attempt(() => this.sendRoom(room));
    for (const seat of staying) this.attempt(() => this.sendPlayer(seat.playerId, refilled.has(seat.playerId)));
  }

  private keepUntilSeen(playerId: string, result: ServerMsg) {
    this.unseen.delete(playerId);
    this.unseen.set(playerId, result);
    if (this.unseen.size > UNSEEN_RESULTS_MAX) this.unseen.delete(this.unseen.keys().next().value!);
  }

  /**
   * Refunds table fees that were held when the server last stopped. Run once at
   * start-up, when no table can be live: any fee without a refund or a payout
   * for its round belongs to a game that will never finish.
   */
  recoverEscrow(): number {
    const { ledger } = this.deps;
    let refunded = 0;
    for (const key of ledger.keysWithPrefix('fee:')) if (this.refund(key.slice('fee:'.length))) refunded++;
    return refunded;
  }

  // --- Views ---

  private seatOf(room: Room, playerId: string): number {
    return room.seats.findIndex((seat) => isPresent(seat) && seat.playerId === playerId);
  }

  private roomView(room: Room, yourSeat: number): RoomView {
    const seats = room.seats.map((seat): SeatView => {
      if (!seat) return { kind: 'empty' };
      if (seat.kind === 'bot') return { kind: 'bot', botNo: seat.botNo };
      return { kind: 'human', name: seat.name, connected: !seat.left && this.deps.isOnline(seat.playerId), look: this.deps.wardrobe.look(seat.playerId) };
    });
    return {
      code: room.code,
      game: room.game.id,
      options: room.options,
      phase: room.table ? 'playing' : 'waiting',
      round: room.round,
      hostSeat: this.seatOf(room, room.hostId),
      yourSeat,
      seats,
      fee: TABLE_FEE,
    } as RoomView;
  }

  /**
   * What the game shows this seat. Games count what has happened and show the count; with moves that only some can
   * see, that count would tell the others of them. So each seat is shown its own count instead.
   */
  private shownTo(room: Room, yourSeat: number, seq = room.table!.steps[yourSeat]!): unknown {
    const view = room.game.view(room.table!.state, yourSeat) as unknown;
    return view && typeof view === 'object' && 'seq' in view ? { ...view, seq } : view;
  }

  /** What a player of any other game sees. The game says what that is; here come the clocks. */
  private tableView(room: Room, yourSeat: number, withEvents: boolean): TableView {
    const { game } = room;
    const { state, steps, asks, nextAt, ready, commit } = room.table!;
    const turn = game.turnOf(state);
    const clock = asks[yourSeat] ?? (turn === null ? null : asks[turn]);
    return {
      game: game.id,
      seq: steps[yourSeat]!,
      yourSeat,
      view: this.shownTo(room, yourSeat),
      events: withEvents ? state.happened : [],
      ask: asks[yourSeat]?.id ?? null,
      turn,
      deadline: clock?.deadline ?? null,
      since: clock?.since ?? null,
      nextAt,
      ready: [...ready],
      serverNow: this.deps.now(),
      commit,
    };
  }

  /** Big 2: the only place a hand leaves the server. Each player gets their own and nobody else's. */
  private gameView(room: Room, yourSeat: number): GameView {
    const { commit, asks } = room.table!;
    const state = (room.table!.state as Big2State).table!;
    const { lastPlay } = state;
    const deadline = asks[state.turn]?.deadline ?? this.deps.now();
    return {
      seq: state.seq,
      yourSeat,
      hand: state.hands[yourSeat]!,
      counts: state.hands.map((hand) => hand.length),
      turn: state.turn,
      lastPlay: lastPlay && { seat: lastPlay.seat, cards: lastPlay.combo.cards, type: lastPlay.combo.type },
      passed: state.passed,
      isOpening: state.isOpening,
      deadline,
      serverNow: this.deps.now(),
      deckCommit: commit,
    };
  }

  private sendRoom(room: Room) {
    room.seats.forEach((seat, index) => {
      if (isPresent(seat)) this.deps.send(seat.playerId, { t: 'room', room: this.roomView(room, index) });
    });
  }

  /**
   * `happened`: something has just happened. Otherwise it is only that clocks have changed. `always`: this seat has
   * just come back, and is told whatever it knew before.
   */
  private sendGame(room: Room, happened = false, always: number | null = null) {
    room.seats.forEach((seat, index) => {
      if (isPresent(seat)) this.sendGameTo(room, index, happened, index === always);
    });
  }
  private sendGameTo(room: Room, index: number, happened: boolean, always: boolean) {
    const { playerId } = room.seats[index] as HumanSeat;
    if (room.game === big2) return this.deps.send(playerId, { t: 'game', game: this.gameView(room, index) });
    const table = room.table!;
    const { serverNow, seq: _, events, view, ...rest } = this.tableView(room, index, happened);
    // Whoever can see nothing new is told nothing: a message would say that something has happened all the same.
    const said = JSON.stringify([rest, this.shownTo(room, index, 0)]);
    const news = events.length > 0 || said !== table.told[index];
    if (!news && !always) return;
    table.told[index] = said;
    if (happened && news) table.steps[index]!++;
    const seq = table.steps[index]!;
    this.deps.send(playerId, { t: 'table', table: { ...rest, seq, events, view: this.shownTo(room, index, seq), serverNow } });
  }

  /** `refilled`: their chips have just been filled up, and the page says so. */
  private sendPlayer(playerId: string, refilled = false) {
    const record = this.records.get(playerId);
    if (record) this.deps.send(playerId, { t: 'player', player: this.playerInfo(record), ...(refilled ? { refilled: true as const } : {}) });
  }

  private fail(playerId: string, code: ErrorCode) {
    this.deps.send(playerId, { t: 'error', code });
  }
}
