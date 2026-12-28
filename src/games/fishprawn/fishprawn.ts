/**
 * Fish, prawn and crab, 鱼虾蟹. Three dice with six pictures lie under a cup. Everybody secretly puts three markers on the
 * pictures they think will show, and then one of them lifts the cup. Nobody plays against the others: every marker
 * counts for whoever put it down.
 *
 * Pure rules. The server supplies the bytes that throw the dice, tells the table when somebody's time is up, and shows
 * each player their own `view`. Points count at this table only.
 */
import { placesBy } from '../game.ts';
import { shuffled } from '../shuffle.ts';

export const PICTURES = ['rooster', 'fish', 'prawn', 'crab', 'gourd', 'coin'] as const;
export type Picture = (typeof PICTURES)[number];

export const MIN_SEATS = 2;
export const MAX_SEATS = 8;
const ROUNDS = 10;
/** What everybody puts down in a round. Several may go on the same picture. */
const MARKERS = 3;
/**
 * What a marker brings, by how many dice show its picture. Every die that does adds two points, and on average half a
 * die does. So all choices come to nothing in the long run, and none is better than another.
 */
const WORTH = [-1, 1, 3, 5];

export interface FishPrawnOptions {
  /** What a marker does if no die shows its picture. `free` is for small children: they only ever gain. */
  misses: 'cost' | 'free';
  /** Time to choose. */
  seconds: number;
}

export type FishPrawnMove =
  /** Puts one marker on each of these. */
  | { t: 'mark'; on: Picture[] }
  | { t: 'lift' };

export interface RoundResult {
  round: number;
  /** Who lifted the cup. */
  cup: number;
  dice: Picture[];
  /** By seat, as everything below. */
  markers: Picture[][];
  /** What each of these markers brought. */
  worth: number[][];
  changes: number[];
}

export type FishPrawnEvent =
  /** The dice are shaken in the cup, which seat `cup` holds. `times`: 2 if this round counts double. */
  | { type: 'shake'; round: number; cup: number; times: number }
  /** This seat has put its markers down. Where, nobody may know yet. */
  | { type: 'ready'; seat: number }
  /** Everybody has, so all markers are shown, by seat. */
  | { type: 'markers'; markers: Picture[][] }
  | { type: 'lift'; seat: number; dice: Picture[] }
  /** What every marker brought, by seat and in the same order, and what that makes for each seat. */
  | { type: 'points'; worth: number[][]; changes: number[] }
  | { type: 'over' };

export interface FishPrawnState {
  options: FishPrawnOptions;
  /** `deal`: the dice have to be thrown for the next round. `mark`: everybody is choosing. `lift`: all have, and the cup is still down. */
  phase: 'deal' | 'mark' | 'lift' | 'over';
  /** The one being played, or the one that has just ended. */
  round: number;
  rounds: number;
  points: number[];
  /** How many markers of each seat had their picture on a die. */
  hits: number[];
  /** Under the cup. Nobody but the server may see them before it is lifted. */
  dice: Picture[];
  /** By seat, null for whoever is still choosing. As secret as the dice until everybody has. */
  markers: (Picture[] | null)[];
  /** How the last round ended. Null while one is being played. */
  last: RoundResult | null;
  /** What the last move, or the last throw, brought about, in order. */
  happened: FishPrawnEvent[];
  /** Counts moves and throws, so that late or repeated requests can be refused. */
  seq: number;
}

export type FishPrawnError = 'game_over' | 'not_your_turn' | 'not_allowed';
export type FishPrawnOutcome = { ok: true; state: FishPrawnState } | { ok: false; error: FishPrawnError };

export function create(options: FishPrawnOptions, seats: number): FishPrawnState {
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`Fish, prawn and crab is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const none = () => new Array<number>(seats).fill(0);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds: ROUNDS,
    points: none(),
    hits: none(),
    dice: [],
    markers: none().map(() => null),
    last: null,
    happened: [],
    seq: 0,
  };
}

/** Who holds the cup in this round. It goes on to the next seat every time. */
const cupOf = ({ round, points }: FishPrawnState): number => (round - 1) % points.length;
/** How much everything counts in this round: in the last one, double. */
const timesOf = ({ round, rounds }: FishPrawnState): number => (round === rounds ? 2 : 1);

export const needsDeal = (state: FishPrawnState): boolean => state.phase === 'deal';
/** Everybody who is still choosing, and then whoever holds the cup. */
export function waitingFor(state: FishPrawnState): number[] {
  if (state.phase === 'lift') return [cupOf(state)];
  return state.phase === 'mark' ? state.markers.flatMap((on, seat) => (on ? [] : [seat])) : [];
}
export const turnOf = (state: FishPrawnState): number | null => (state.phase === 'lift' ? cupOf(state) : null);

/** Throws the dice for the next round, before anybody has chosen. They stay under the cup. */
export function deal(state: FishPrawnState, nextByte: () => number, dice: Picture[] = [0, 1, 2].map(() => shuffled(PICTURES, nextByte)[0]!)): FishPrawnState {
  if (!needsDeal(state)) throw new Error('The dice of this round have been thrown already');
  const round = state.last ? state.round + 1 : state.round;
  const next: FishPrawnState = { ...state, phase: 'mark', round, dice, markers: state.markers.map(() => null), last: null, seq: state.seq + 1 };
  return { ...next, happened: [{ type: 'shake', round, cup: cupOf(next), times: timesOf(next) }] };
}

export function apply(state: FishPrawnState, seat: number, move: FishPrawnMove): FishPrawnOutcome {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (!waitingFor(state).includes(seat)) return { ok: false, error: 'not_your_turn' };
  if (state.phase === 'lift' && move.t === 'lift') return { ok: true, state: liftCup(state) };
  if (state.phase === 'mark' && move.t === 'mark' && move.on.length === MARKERS) return { ok: true, state: putDown(state, seat, [...move.on]) };
  return { ok: false, error: 'not_allowed' };
}

/** Once the last markers are down nobody can copy anybody any more, so all of them are shown. */
function putDown(state: FishPrawnState, seat: number, on: Picture[]): FishPrawnState {
  const next: FishPrawnState = { ...state, markers: state.markers.with(seat, on), happened: [{ type: 'ready', seat }], seq: state.seq + 1 };
  if (waitingFor(next).length > 0) return next;
  return { ...next, phase: 'lift', happened: [...next.happened, { type: 'markers', markers: next.markers as Picture[][] }] };
}

function worthOf(picture: Picture, dice: readonly Picture[], { misses }: FishPrawnOptions): number {
  const shown = dice.filter((die) => die === picture).length;
  return shown === 0 && misses === 'free' ? 0 : WORTH[shown]!;
}

/** Everybody sees the dice, every marker brings what they say, and the round is over. */
function liftCup(state: FishPrawnState): FishPrawnState {
  const { options, round, rounds, dice } = state;
  const cup = cupOf(state);
  const markers = state.markers as Picture[][];
  const worth = markers.map((on) => on.map((picture) => timesOf(state) * worthOf(picture, dice, options)));
  const changes = worth.map((each) => each.reduce((a, b) => a + b, 0));
  const over = round === rounds;
  const happened: FishPrawnEvent[] = [{ type: 'lift', seat: cup, dice }, { type: 'points', worth, changes }];
  if (over) happened.push({ type: 'over' });
  return {
    ...state,
    phase: over ? 'over' : 'deal',
    points: state.points.map((held, seat) => held + changes[seat]!),
    hits: state.hits.map((times, seat) => times + markers[seat]!.filter((picture) => dice.includes(picture)).length),
    last: { round, cup, dice, markers, worth, changes },
    happened,
    seq: state.seq + 1,
  };
}

/** What is done for somebody whose time is up: one marker on each of three pictures, which goes up and down the least. Or the cup is lifted. */
export function auto(state: FishPrawnState, seat: number): FishPrawnMove {
  if (state.phase === 'lift') return { t: 'lift' };
  return { t: 'mark', on: [0, 1, 2].map((i) => PICTURES[(state.round + seat + i) % PICTURES.length]!) };
}

/** What this seat may know. While people are choosing, that is its own markers and who has put theirs down. */
export function view(state: FishPrawnState, yourSeat: number) {
  const { options, phase, round, rounds, points, hits, markers, last, seq } = state;
  const ready = markers.map((on) => on !== null);
  return {
    options,
    phase,
    round,
    rounds,
    /** How much everything counts in this round. */
    times: timesOf(state),
    points,
    hits,
    yourSeat,
    yourMarkers: markers[yourSeat]!,
    ready,
    /** Everybody's, once all are down. */
    markers: ready.every(Boolean) ? (markers as Picture[][]) : null,
    /** Who lifts the cup in this round. */
    cup: cupOf(state),
    /** `mark`: how many markers to put down. */
    can: waitingFor(state).includes(yourSeat) ? { mark: phase === 'mark' ? MARKERS : 0, lift: phase === 'lift' } : null,
    last,
    seq,
  };
}

/**
 * Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, whoever had more
 * markers that hit comes first. Seats that cannot be told apart share a place.
 */
export function result(state: FishPrawnState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, hits } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || hits[b]! - hits[a]!), points };
}
