/**
 * In-Between, 射龙门: two cards stand as goal posts, and you risk points that the next one falls strictly
 * between them, up to everything that is in the tin, as it is played wherever the game is at home. Everyone
 * starts with the same points, which count at this table only and may go below zero, and a session has a
 * fixed number of laps, so nobody can lose more than an evening's pride.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack and carries moves in and views out.
 */
import type { Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { pips } from '../cards.ts';
import { placesBy } from '../game.ts';

export const START_POINTS = 100;
/** What everyone puts into the tin when it is empty, and the step in which points are risked. */
export const STEP = 10;
export const MIN_SEATS = 3;
export const MAX_SEATS = 8;
/** By number of players, so that every session takes about as long. */
const LAPS: Record<number, number> = { 3: 6, 4: 5, 5: 4, 6: 4, 7: 3, 8: 3 };

export interface GateOptions {
  /** Two equal cards: call whether the next is higher or lower, or treat them as no gate. */
  pairs: 'call' | 'skip';
  /** Time for a shot. */
  seconds?: number;
}

export type Side = 'high' | 'low';
export type GateMove = { t: 'pass' } | { t: 'shoot'; stake: number; side?: Side };

export type GateEvent =
  /** Everyone has put `STEP` into the tin. */
  | { type: 'fill' }
  | { type: 'gate'; seat: number; gate: [Card, Card] }
  /** Two cards with nothing between them: that turn is over before it began. */
  | { type: 'shut'; seat: number; gate: [Card, Card] }
  | { type: 'pass'; seat: number }
  /** `post`: it hit one of the two cards. `third`: the same card as a pair, a third time. */
  | { type: 'shot'; seat: number; card: Card; stake: number; outcome: 'goal' | 'outside' | 'post' | 'third'; change: number }
  | { type: 'lap'; lap: number }
  | { type: 'over' };

export interface GateState {
  options: GateOptions;
  /** `deal`: the pack has to be shuffled for the next lap. `aim`: somebody is standing before a gate. */
  phase: 'deal' | 'aim' | 'over';
  points: number[];
  pot: number;
  lap: number;
  laps: number;
  /** Who shoots when in this lap, and how far along it is. */
  order: number[];
  at: number;
  turn: number;
  /** Lower card first. */
  gate: [Card, Card] | null;
  /** Face down, next card first. Nobody but the server may see it. */
  pack: Card[];
  /** Everything turned up earlier in this lap. */
  used: Card[];
  posts: number[];
  goals: number[];
  /** What the last move, or the last shuffle, brought about, in order. */
  happened: GateEvent[];
  /** Counts moves and shuffles, so that late or repeated requests can be refused. */
  seq: number;
}

export type GateError = 'game_over' | 'not_your_turn' | 'bad_stake' | 'side_needed' | 'side_impossible';
export type GateResult = { ok: true; state: GateState; events: GateEvent[] } | { ok: false; error: GateError };

export function create(options: GateOptions, seats: number): GateState {
  const laps = LAPS[seats];
  if (!laps) throw new Error(`In-Between is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const none = () => new Array<number>(seats).fill(0);
  return {
    options,
    phase: 'deal',
    points: none().map(() => START_POINTS),
    pot: 0,
    lap: 1,
    laps,
    order: none().map((_, seat) => seat),
    at: 0,
    turn: 0,
    gate: null,
    pack: [],
    used: [],
    posts: none(),
    goals: none(),
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: GateState): boolean => state.phase === 'deal';
/** The seats the table is waiting for. */
export const waitingFor = (state: GateState): number[] => (state.phase === 'aim' ? [state.turn] : []);
export const isPair = (gate: readonly [Card, Card]): boolean => pips(gate[0]) === pips(gate[1]);
/** The most that may be risked now: all that is in the tin, in every lap. */
export const capOf = (state: GateState): number => state.pot;

/** The first shooter moves on by one with every lap. In the last one the leader goes first, and the one who trails has the last word. */
function orderFor({ points, lap, laps }: GateState): number[] {
  const seats = points.map((_, seat) => seat);
  if (lap === laps) return seats.sort((a, b) => points[b]! - points[a]! || a - b);
  return seats.map((seat) => (seat + lap - 1) % seats.length);
}

/** Shuffles the pack for the next lap and opens its first gate. */
export function deal(state: GateState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): GateState {
  if (!needsDeal(state)) throw new Error('This lap has been dealt already');
  const next: GateState = { ...state, pack, used: [], order: orderFor(state), at: 0, happened: [{ type: 'lap', lap: state.lap }], seq: state.seq + 1 };
  return openGate(next);
}

/** Turns up two cards for whoever is next, and goes on past those that are no gate. */
function openGate(state: GateState): GateState {
  let { points, pot, pack, used, at, lap } = state;
  const happened = [...state.happened];
  for (;;) {
    if (at === state.order.length) {
      const over = lap === state.laps;
      if (over) happened.push({ type: 'over' });
      return { ...state, points, pot, pack: [], used: [], at: 0, lap: over ? lap : lap + 1, gate: null, phase: over ? 'over' : 'deal', happened };
    }
    if (pot === 0) {
      points = points.map((held) => held - STEP);
      pot = STEP * points.length;
      happened.push({ type: 'fill' });
    }
    const seat = state.order[at]!;
    const gate = pack.slice(0, 2).sort((a, b) => pips(a) - pips(b)) as [Card, Card];
    pack = pack.slice(2);
    const between = pips(gate[1]) - pips(gate[0]) - 1;
    if (between > 0 || (between < 0 && state.options.pairs === 'call')) {
      happened.push({ type: 'gate', seat, gate });
      return { ...state, points, pot, pack, used, at, turn: seat, gate, phase: 'aim', happened };
    }
    happened.push({ type: 'shut', seat, gate });
    used = [...used, ...gate];
    at++;
  }
}

const outcomeOf = (gate: readonly [Card, Card], card: Card, side?: Side): 'goal' | 'outside' | 'post' | 'third' => {
  const [low, high, third] = [pips(gate[0]), pips(gate[1]), pips(card)];
  if (low === high) return third === low ? 'third' : third > low === (side === 'high') ? 'goal' : 'outside';
  return third === low || third === high ? 'post' : third > low && third < high ? 'goal' : 'outside';
};
/** What a stake turns into. */
const TIMES = { goal: 1, outside: -1, post: -2, third: -3 };

export function apply(state: GateState, seat: number, move: GateMove): GateResult {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (state.phase !== 'aim' || seat !== state.turn) return { ok: false, error: 'not_your_turn' };
  const gate = state.gate!;
  const after = { ...state, at: state.at + 1, seq: state.seq + 1 };
  const done = (next: GateState): GateResult => {
    const opened = openGate(next);
    return { ok: true, state: opened, events: opened.happened };
  };
  if (move.t === 'pass') return done({ ...after, used: [...state.used, ...gate], happened: [{ type: 'pass', seat }] });

  const { stake, side } = move;
  if (!Number.isInteger(stake) || stake < STEP || stake % STEP !== 0 || stake > capOf(state)) return { ok: false, error: 'bad_stake' };
  if (isPair(gate)) {
    if (side !== 'high' && side !== 'low') return { ok: false, error: 'side_needed' };
    if (pips(gate[0]) === (side === 'high' ? 13 : 1)) return { ok: false, error: 'side_impossible' };
  }
  const card = state.pack[0]!;
  const outcome = outcomeOf(gate, card, side);
  const change = stake * TIMES[outcome];
  const count = (tally: number[], yes: boolean) => (yes ? tally.map((n, i) => (i === seat ? n + 1 : n)) : tally);
  return done({
    ...after,
    pack: state.pack.slice(1),
    used: [...state.used, ...gate, card],
    points: state.points.map((held, i) => (i === seat ? held + change : held)),
    pot: state.pot - change,
    posts: count(state.posts, outcome === 'post' || outcome === 'third'),
    goals: count(state.goals, outcome === 'goal'),
    happened: [{ type: 'shot', seat, card, stake, outcome, change }],
  });
}

/** How many of the cards nobody has seen in this lap would go in, hit a post, or miss. For a pair, on the better side. */
export function oddsOf(state: GateState, side: Side = betterSide(state)): { goal: number; post: number; outside: number; unseen: number } {
  const gate = state.gate!;
  const seen = new Set([...state.used, ...gate]);
  const tally = { goal: 0, post: 0, outside: 0, unseen: 0 };
  for (let card = 0; card < 52; card++) {
    if (seen.has(card)) continue;
    const outcome = outcomeOf(gate, card, side);
    tally[outcome === 'third' ? 'post' : outcome]++;
    tally.unseen++;
  }
  return tally;
}
function betterSide(state: GateState): Side {
  const gate = state.gate!;
  if (!isPair(gate)) return 'high';
  return oddsOf(state, 'high').goal >= oddsOf(state, 'low').goal ? 'high' : 'low';
}
export const sideToCall = (state: GateState): Side | undefined => (isPair(state.gate!) ? betterSide(state) : undefined);
export const bestChance = (state: GateState): number => {
  const { goal, unseen } = oddsOf(state);
  return goal / unseen;
};

/** What is done for somebody whose time is up. */
export const auto = (_state: GateState, _seat: number): GateMove => ({ t: 'pass' });

/** Everything but the pack. All of it lies open on the table, so every seat sees the same. */
export function view(state: GateState, yourSeat: number) {
  const { pack: _, ...open } = state;
  return { ...open, yourSeat, cap: capOf(state) };
}

/** Once the session is over: the place of every seat, 0 for the winner. Seats that cannot be told apart share a place. */
export function result(state: GateState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, posts, goals } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || posts[a]! - posts[b]! || goals[b]! - goals[a]!), points };
}
