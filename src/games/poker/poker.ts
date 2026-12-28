/**
 * Poker as most people know it, Texas hold'em: two cards of your own, five on the table for everybody, and the best
 * five of the seven win, unless all others have folded before. Everybody begins with the same points, which count at
 * this table only. There are never any new ones: whoever has none left watches. A session is eight or ten hands.
 *
 * A hand has up to four stages: before any card lies on the table, and after three, four and five. In each of them
 * everybody answers until all who are still in have put in as much as the others, or everything they have.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack and carries moves in and views out.
 */
import type { Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { placesBy } from '../game.ts';
import { handOf, strength, type Hand } from '../pokerhands.ts';

export const MIN_SEATS = 2;
export const MAX_SEATS = 8;
export const START_POINTS = 200;
/** What the first after the dealer has to put in at the beginning, the small part. The next one puts in twice as much, the big part. */
const SMALL = 5;
/** It doubles after so many hands, or when everybody has dealt once. Otherwise little would happen in a short session. */
const HANDS_TO_DOUBLE = 4;

export interface PokerOptions {
  /** Time to decide. */
  seconds: number;
}

/** `to`: what this seat will have put in during this stage. */
export type PokerMove = { t: 'fold' } | { t: 'check' } | { t: 'call' } | { t: 'raise'; to: number };

/** What somebody may do now. Folding is always possible. */
export interface Choices {
  check: boolean;
  /** Points it takes to stay in: 0 if that is free, and everything if there are not enough. */
  call: number;
  raise: { min: number; max: number } | null;
}

export interface Pot {
  points: number;
  /** Who can win it, from the first after the dealer on. */
  seats: number[];
}
export interface Outcome {
  round: number;
  dealer: number;
  table: Card[];
  /** Only hands that had to be shown. */
  shown: { seat: number; cards: Card[]; hand: Hand }[];
  /** The one that everybody could win comes first. */
  pots: (Pot & { winners: number[] })[];
  changes: number[];
  /** Who has nothing left. */
  out: number[];
}

export type PokerEvent =
  /** What has to be put in is twice as much from now on. */
  | { type: 'double'; small: number; big: number }
  /** So many cards for each of these seats, face down, in this order. */
  | { type: 'deal'; round: number; dealer: number; to: number[]; cards: number }
  /** `to`: what lies before the seat then. `all`: it has nothing left. */
  | { type: 'put'; seat: number; points: number; why: 'small' | 'big' | 'call' | 'raise'; to: number; all: boolean }
  | { type: 'check'; seat: number }
  | { type: 'fold'; seat: number }
  /** Points that nobody has matched. */
  | { type: 'back'; seat: number; points: number }
  | { type: 'table'; cards: Card[] }
  | { type: 'show'; seat: number; cards: Card[] }
  | { type: 'rank'; seat: number; hand: Hand }
  /** Is beaten, and lays the cards away unseen. */
  | { type: 'hide'; seat: number }
  /** `folded`: nobody else was left. `odd`: a point that could not be shared. */
  | { type: 'pay'; to: number; points: number; pot: number; why: 'folded' | 'best' | 'shared' | 'odd' }
  | { type: 'out'; seat: number }
  | { type: 'over' };

export interface PokerState {
  options: PokerOptions;
  /** `deal`: the next hand is due. `play`: somebody has to decide. */
  phase: 'deal' | 'play' | 'over';
  /** This hand, and how many a session has. */
  round: number;
  rounds: number;
  /** Null before the first hand. Once somebody has run out, the deal may be before an empty seat for a hand. */
  dealer: number | null;
  /** Who had to put in the big part last, and where the small one was due, whether or not anybody still sat there. */
  bigSeat: number | null;
  smallSeat: number | null;
  small: number;
  /** Hands dealt since `small` last doubled. */
  sinceDouble: number;
  /** What everybody has now, without what has been put in, and what it was before this hand. */
  points: number[];
  had: number[];
  /** What everybody has put in: during this stage, and during the whole hand. */
  put: number[];
  total: number[];
  folded: boolean[];
  /** What has to be matched in this stage, and the least by which it can be raised. */
  top: number;
  step: number;
  /** What had to be matched when a seat last answered. Null: it has not answered in this stage. */
  answered: (number | null)[];
  /** Who raised last in this stage. */
  raiser: number | null;
  turn: number;
  table: Card[];
  /** Two cards each, or none for those who watch. Only the server and that seat may know. */
  hands: Card[][];
  /** Face down, next card first. Only the server may know. */
  pack: Card[];
  /** The hand in which a seat lost its last points, and what it had before. */
  out: ({ round: number; had: number } | null)[];
  /** How the last hand ended. */
  last: Outcome | null;
  /** What the last deal or move brought about, in order. */
  happened: PokerEvent[];
  /** Counts deals and moves. */
  seq: number;
}

export type PokerError = 'game_over' | 'not_your_turn' | 'cannot_check' | 'nothing_to_call' | 'cannot_raise' | 'bad_amount';
export type PokerResult = { ok: true; state: PokerState } | { ok: false; error: PokerError };

export function create(options: PokerOptions, seats: number): PokerState {
  if (seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`Poker is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(value: T): T[] => new Array<T>(seats).fill(value);
  return {
    options,
    phase: 'deal',
    round: 1,
    // A hand is quicker with fewer players.
    rounds: seats <= 4 ? 10 : 8,
    dealer: null,
    bigSeat: null,
    smallSeat: null,
    small: SMALL,
    sinceDouble: 0,
    points: each(START_POINTS),
    had: each(START_POINTS),
    put: each(0),
    total: each(0),
    folded: each(false),
    top: 0,
    step: 0,
    answered: each(null),
    raiser: null,
    turn: 0,
    table: [],
    hands: each(0).map(() => []),
    pack: [],
    out: each(null),
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: PokerState): boolean => state.phase === 'deal';
export const waitingFor = (state: PokerState): number[] => (state.phase === 'play' ? [state.turn] : []);

/** All seats in the order of play, beginning after this one. */
const after = ({ points }: PokerState, seat: number): number[] => points.map((_, i) => (seat + 1 + i) % points.length);
const isIn = (state: PokerState, seat: number): boolean => state.hands[seat]!.length > 0 && !state.folded[seat];
/** Who can still win this hand, from the first after the dealer on. */
const playersIn = (state: PokerState): number[] => (state.dealer === null ? [] : after(state, state.dealer).filter((seat) => isIn(state, seat)));
const canDecide = (state: PokerState, seat: number): boolean => isIn(state, seat) && state.points[seat]! > 0;
/** There is somebody left who could answer a raise. */
const hasOpponent = (state: PokerState, seat: number): boolean => state.points.some((_, other) => other !== seat && canDecide(state, other));

// --- Dealing ---

/** Evenly one of so many, however the bytes fall. */
function oneOf(count: number, nextByte: () => number): number {
  let byte = nextByte();
  while (byte >= 256 - (256 % count)) byte = nextByte();
  return byte % count;
}

/** Where the deal is in the next hand, and who puts in the small part and the big one. `small` is null if nobody does. */
interface Places {
  dealer: number;
  smallSeat: number;
  small: number | null;
  big: number;
}
/**
 * The first dealer is drawn. After that the big part moves on by one player every hand, so that nobody is passed over
 * and nobody puts it in twice in a row, whoever has run out in between. The small part is due from whoever put in the
 * big one last, and the deal is where the small part was. If nobody sits there any more, nobody puts in the small part
 * that once, or the deal stays before an empty seat for a hand. Of two, the one who does not put in the big part deals,
 * and puts in the small one.
 */
function placesFor(state: PokerState, players: readonly number[], nextByte: () => number): Places {
  const { bigSeat, smallSeat } = state;
  const next = (seat: number) => after(state, seat).find((other) => players.includes(other))!;
  if (bigSeat === null || smallSeat === null) {
    const dealer = players[oneOf(players.length, nextByte)]!;
    const first = next(dealer);
    return players.length === 2 ? { dealer, smallSeat: dealer, small: dealer, big: first } : { dealer, smallSeat: first, small: first, big: next(first) };
  }
  const big = next(bigSeat);
  if (players.length === 2) {
    const other = next(big);
    return { dealer: other, smallSeat: other, small: other, big };
  }
  return { dealer: smallSeat, smallSeat: bigSeat, small: players.includes(bigSeat) ? bigSeat : null, big };
}

/** Shuffles the pack, deals two cards to everybody who has points, and takes the small and the big part. */
export function deal(state: PokerState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): PokerState {
  if (!needsDeal(state)) throw new Error('This hand has been dealt already');
  const players = state.points.flatMap((held, seat) => (held > 0 ? [seat] : []));
  const doubles = state.sinceDouble >= Math.min(HANDS_TO_DOUBLE, players.length);
  const { dealer, smallSeat, small, big } = placesFor(state, players, nextByte);
  const order = after(state, dealer).filter((seat) => players.includes(seat));
  const s: PokerState = {
    ...structuredClone(state),
    phase: 'play',
    dealer,
    small: doubles ? 2 * state.small : state.small,
    sinceDouble: doubles ? 1 : state.sinceDouble + 1,
    had: [...state.points],
    folded: state.points.map(() => false),
    table: [],
    hands: state.points.map((_, seat) => (players.includes(seat) ? [pack[order.indexOf(seat)]!, pack[order.length + order.indexOf(seat)]!] : [])),
    pack: pack.slice(2 * order.length),
    happened: [],
    seq: state.seq + 1,
  };
  if (doubles) s.happened.push({ type: 'double', small: s.small, big: 2 * s.small });
  s.happened.push({ type: 'deal', round: s.round, dealer, to: order, cards: 2 });
  beginStage(s);
  if (small !== null) putIn(s, small, s.small, 'small');
  putIn(s, big, 2 * s.small, 'big');
  s.bigSeat = big;
  s.smallSeat = smallSeat;
  // Also if somebody had less than that to put in.
  s.top = 2 * s.small;
  goOn(s, big);
  return s;
}

// --- What a seat may do ---

/** What this seat has to add to stay in. Never more than somebody else could win from it. */
function owedBy(state: PokerState, seat: number): number {
  const reach = Math.max(...playersIn(state).filter((other) => other !== seat).map((other) => state.put[other]! + state.points[other]!));
  return Math.max(0, Math.min(state.top, reach) - state.put[seat]!);
}
const hasToAnswer = (state: PokerState, seat: number): boolean =>
  canDecide(state, seat) && (owedBy(state, seat) > 0 || (state.answered[seat] === null && hasOpponent(state, seat)));

function raiseLimits(state: PokerState, seat: number): Choices['raise'] {
  const { top, step } = state;
  const max = state.put[seat]! + state.points[seat]!;
  const before = state.answered[seat] ?? null;
  // A raise by less than `step` is only possible with everything. Whoever has answered already may not take it as a
  // reason to raise again, unless several of them come to a full one.
  const reopened = before === null || top - before >= step;
  return max > top && reopened && hasOpponent(state, seat) ? { min: Math.min(max, top + step), max } : null;
}

/** What this seat may do now. Null if it is not on. */
export function choices(state: PokerState, seat: number): Choices | null {
  if (!waitingFor(state).includes(seat)) return null;
  const call = Math.min(state.points[seat]!, owedBy(state, seat));
  return { check: call === 0, call, raise: raiseLimits(state, seat) };
}

function refusal({ check, raise }: Choices, move: PokerMove): PokerError | null {
  if (move.t === 'check') return check ? null : 'cannot_check';
  if (move.t === 'call') return check ? 'nothing_to_call' : null;
  if (move.t === 'fold') return null;
  if (!raise) return 'cannot_raise';
  return Number.isInteger(move.to) && move.to >= raise.min && move.to <= raise.max ? null : 'bad_amount';
}

export function apply(state: PokerState, seat: number, move: PokerMove): PokerResult {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  const can = choices(state, seat);
  if (!can) return { ok: false, error: 'not_your_turn' };
  const error = refusal(can, move);
  if (error) return { ok: false, error };

  const s: PokerState = structuredClone({ ...state, happened: [] });
  s.seq++;
  if (move.t === 'raise') {
    s.step = Math.max(s.step, move.to - s.top);
    s.top = move.to;
    s.raiser = seat;
    putIn(s, seat, move.to - s.put[seat]!, 'raise');
  } else if (move.t === 'call') putIn(s, seat, can.call, 'call');
  else {
    s.folded[seat] = move.t === 'fold';
    s.happened.push({ type: move.t, seat });
  }
  s.answered[seat] = s.top;
  goOn(s, seat);
  return { ok: true, state: s };
}

// --- How a hand goes on. From here on the state is a copy that may be changed. ---

/** As many points as this, or as many as the seat has. */
function putIn(s: PokerState, seat: number, wanted: number, why: 'small' | 'big' | 'call' | 'raise'): void {
  const points = Math.min(wanted, s.points[seat]!);
  s.points[seat]! -= points;
  s.put[seat]! += points;
  s.total[seat]! += points;
  s.happened.push({ type: 'put', seat, points, why, to: s.put[seat]!, all: s.points[seat] === 0 });
}

function beginStage(s: PokerState): void {
  s.put = s.put.map(() => 0);
  s.answered = s.answered.map(() => null);
  s.top = 0;
  s.step = 2 * s.small;
  s.raiser = null;
}

/** Three cards at first, and then one at a time. */
function turnUp(s: PokerState): void {
  const cards = s.pack.splice(0, s.table.length === 0 ? 3 : 1);
  s.table.push(...cards);
  s.happened.push({ type: 'table', cards });
}

/** Asks the next one after this seat who has something to decide. If nobody has, the next stage begins, or the hand ends. */
function goOn(s: PokerState, seat: number): void {
  const left = playersIn(s);
  const next = left.length > 1 ? after(s, seat).find((other) => hasToAnswer(s, other)) : undefined;
  if (next !== undefined) {
    s.turn = next;
    return;
  }
  giveBack(s);
  const deciding = left.filter((other) => canDecide(s, other)).length;
  if (deciding < 2 || s.table.length === 5) return finish(s, left);
  beginStage(s);
  turnUp(s);
  goOn(s, s.dealer!);
}

/** What one seat has put in beyond all others cannot be won by anybody. */
function giveBack(s: PokerState): void {
  const [most, second] = [...s.put].sort((a, b) => b - a) as [number, number];
  if (most === second) return;
  const seat = s.put.indexOf(most);
  const points = most - second;
  s.points[seat]! += points;
  s.put[seat]! -= points;
  s.total[seat]! -= points;
  s.happened.push({ type: 'back', seat, points });
}

// --- The end of a hand ---

/**
 * Whoever has put in everything can win only as much from each of the others. What they put in beyond that is a pot of
 * its own, for those who have matched it.
 */
function potsOf(total: readonly number[], left: readonly number[]): Pot[] {
  const levels = [...new Set(left.map((seat) => total[seat]!))].filter((level) => level > 0).sort((a, b) => a - b);
  return levels.map((level, i) => {
    const below = levels[i - 1] ?? 0;
    return { points: total.reduce((sum, put) => sum + Math.max(0, Math.min(put, level) - below), 0), seats: left.filter((seat) => total[seat]! >= level) };
  });
}

/**
 * Turns up the hands that have to be seen. If somebody has put in everything, all of them are, before the table cards
 * that are still missing. Otherwise the last to raise begins, or the first after the dealer, and whoever is beaten by
 * then keeps the cards to themselves.
 */
function showHands(s: PokerState, left: readonly number[]): Outcome['shown'] {
  const cardsOf = (seat: number) => [...s.hands[seat]!, ...s.table];
  const show = (seat: number) => s.happened.push({ type: 'show', seat, cards: s.hands[seat]! });
  const shown: Outcome['shown'] = [];
  const rank = (seat: number) => {
    const hand = handOf(cardsOf(seat));
    shown.push({ seat, cards: s.hands[seat]!, hand });
    s.happened.push({ type: 'rank', seat, hand });
  };
  if (left.some((seat) => s.points[seat] === 0)) {
    left.forEach(show);
    while (s.table.length < 5) turnUp(s);
    left.forEach(rank);
    return shown;
  }
  const first = s.raiser === null ? 0 : left.indexOf(s.raiser);
  let best = 0;
  for (const seat of [...left.slice(first), ...left.slice(0, first)]) {
    const worth = strength(cardsOf(seat));
    if (worth < best) {
      s.happened.push({ type: 'hide', seat });
      continue;
    }
    best = worth;
    show(seat);
    rank(seat);
  }
  return shown;
}

/** Shares a pot out. Points are whole: what is left over goes to the first winners after the dealer, one each. */
function pay(s: PokerState, pot: number, { points, seats, winners }: Outcome['pots'][number]): void {
  const give = (to: number, share: number, why: 'folded' | 'best' | 'shared' | 'odd') => {
    s.points[to]! += share;
    s.happened.push({ type: 'pay', to, points: share, pot, why });
  };
  const share = Math.floor(points / winners.length);
  if (share > 0) for (const seat of winners) give(seat, share, seats.length === 1 ? 'folded' : winners.length === 1 ? 'best' : 'shared');
  for (const seat of winners.slice(0, points % winners.length)) give(seat, 1, 'odd');
}

/** Nobody has anything to decide any more: hands are shown if they have to be, and every pot goes to whoever has won it. */
function finish(s: PokerState, left: readonly number[]): void {
  const shown = left.length > 1 ? showHands(s, left) : [];
  const worth = new Map(left.map((seat) => [seat, strength([...s.hands[seat]!, ...s.table])]));
  const pots = potsOf(s.total, left).map((pot) => {
    const best = Math.max(...pot.seats.map((seat) => worth.get(seat)!));
    return { ...pot, winners: pot.seats.filter((seat) => worth.get(seat) === best) };
  });
  // The pot that the fewest could win is settled first, and the one that everybody has waited for last.
  for (const [i, pot] of [...pots.entries()].reverse()) pay(s, i, pot);
  s.put = s.put.map(() => 0);
  s.total = s.total.map(() => 0);

  const out = s.points.flatMap((held, seat) => (held === 0 && s.had[seat]! > 0 ? [seat] : []));
  for (const seat of out) {
    s.out[seat] = { round: s.round, had: s.had[seat]! };
    s.happened.push({ type: 'out', seat });
  }
  s.last = { round: s.round, dealer: s.dealer!, table: [...s.table], shown, pots, changes: s.points.map((held, seat) => held - s.had[seat]!), out };
  if (s.round < s.rounds && s.points.filter((held) => held > 0).length > 1) {
    s.phase = 'deal';
    s.round++;
    return;
  }
  s.phase = 'over';
  s.happened.push({ type: 'over' });
}

// --- What a seat may know, and the end ---

/** What is done for somebody whose time is up. */
export const auto = (state: PokerState, seat: number): PokerMove => ({ t: choices(state, seat)!.check ? 'check' : 'fold' });

/** `all`: has put in everything and is not asked any more. `out`: has no points, and watches. */
export type Status = 'in' | 'all' | 'folded' | 'out';
const statusOf = ({ phase, points, folded, out }: PokerState, seat: number): Status =>
  out[seat] ? 'out' : folded[seat] ? 'folded' : phase === 'play' && points[seat] === 0 ? 'all' : 'in';

/** Your own two cards and what lies open. What others hold is only ever in `last`, if they had to show it. */
export function view(state: PokerState, yourSeat: number) {
  const { options, phase, round, rounds, dealer, small, points, put, total, out, table, turn, last, seq } = state;
  return {
    options,
    yourSeat,
    phase,
    round,
    rounds,
    dealer,
    small,
    big: 2 * small,
    points,
    /** What lies before every seat. */
    put,
    /** All that has been put in during this hand. */
    pot: total.reduce((sum, points) => sum + points, 0),
    /** What was put in before this stage, and who can win it. */
    pots: potsOf(total.map((points, seat) => points - put[seat]!), playersIn(state)),
    status: points.map((_, seat) => statusOf(state, seat)),
    out,
    table,
    hand: state.hands[yourSeat]!,
    turn: phase === 'play' ? turn : null,
    can: choices(state, yourSeat),
    last,
    seq,
  };
}

export type PokerView = ReturnType<typeof view>;

/**
 * Once the session is over: the place of every seat, 0 for the winner. Those who ran out come after everybody who did
 * not, and the later the better. Of two in the same hand, whoever had more before it comes first.
 */
export function result(state: PokerState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, out } = state;
  const later = (a: number, b: number) => (out[b]?.round ?? 0) - (out[a]?.round ?? 0) || (out[b]?.had ?? 0) - (out[a]?.had ?? 0);
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || later(a, b)), points };
}
