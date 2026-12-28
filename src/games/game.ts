/** What every game can do at a table. The server and the page know no more about a game than this. */

/** Never changed once a game is out: rooms, links and saved settings use them. */
export const GAME_IDS = ['big2', 'gate', 'my3', 'sg4', 'banluck', 'niuniu', 'sangong', 'thirteen', 'turtle', 'fishprawn', 'pokdeng', 'poker'] as const;
export type GameId = (typeof GAME_IDS)[number];

/**
 * One game. The state is a plain object that JSON can carry, and no function ever changes the one it is given.
 * Seats are numbered from 0 in the order of play. Points count at this table only and are gone when it is over.
 */
export interface Game<S extends { happened: readonly E[] }, M, O, V, E> {
  readonly id: GameId;
  /** With fewer people than `fillTo`, bots sit down until there are that many. */
  readonly seats: { min: number; max: number; fillTo: number };
  /** How long bots take over a move, compared with Big 2. */
  readonly pace: number;

  /** What a host has chosen. It may be anything: whatever makes no sense gets its usual value. */
  readOptions(raw: unknown): O;
  /** What a player has sent. It may be anything: null if it is not a move. Whether it is allowed is for `apply` to say. */
  readMove(raw: unknown): M | null;

  /** A session before its first deal. */
  create(options: O, seats: number): S;
  /** The next cards, tiles or dice are due. Nobody is waited for meanwhile. */
  needsDeal(state: S): boolean;
  /** Deals, with bytes from the server. All chance comes from here, or from cards laid out here. */
  deal(state: S, nextByte: () => number): S;

  /** Every seat that has to answer now, in any order. Empty only if a deal is due or the session is over. */
  waitingFor(state: S): number[];
  /** The one seat that everybody can see is on. Null if several choose at once, or if that would tell what somebody holds. */
  turnOf(state: S): number | null;
  /**
   * Carries a move out. What it brought about is in `happened`, in order, for animation and sound. Everyone is told
   * all of it, so it must hold nothing that a seat may not know.
   */
  apply(state: S, seat: number, move: M): { ok: true; state: S } | { ok: false; error: string };

  /** Done for somebody whose time is up: something harmless. */
  auto(state: S, seat: number): M;
  /** The move of a computer player, which knows what a person in this seat would know. */
  bot(state: S, seat: number, random: () => number): M;
  /** All that this seat may know, and what it may do now. */
  view(state: S, seat: number): V;

  /** Time for this seat to answer. */
  seconds(state: S, seat: number): number;
  /** Time to look at what has just ended before the next deal. */
  pause(state: S): number;
  /** How long the table takes to show what is in `happened`. Clocks start after that, and bots look too. */
  shows?(state: S): number;
  /** When the session is over: the place of every seat, 0 for the best, and their points. */
  result(state: S): { places: number[]; points: number[] } | null;
}
// Only for lists of games of different kinds.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = Game<any, any, any, any, any>;

/** The fields of something a player has sent, whatever it is. */
export const fields = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {});
/** This value if it is one of the choices, and the usual one if not. */
export const among = <const T>(value: unknown, choices: readonly T[], usual: NoInfer<T>): T => (choices.includes(value as T) ? (value as T) : usual);

/** Places from points and the like: `ahead(a, b)` is below zero if seat a is better than seat b. Equals share a place. */
export function placesBy(seats: number, ahead: (a: number, b: number) => number): number[] {
  const all = Array.from({ length: seats }, (_, seat) => seat);
  return all.map((seat) => all.filter((other) => ahead(other, seat) < 0).length);
}

/** Adds up how long each kind of happening takes to be seen. Those that are not named take no time. */
export const showTime = <E extends { type: string }>(happened: readonly E[], seconds: Partial<Record<E['type'], number>>): number =>
  happened.reduce((sum, { type }) => sum + (seconds[type as E['type']] ?? 0), 0);
