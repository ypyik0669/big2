/**
 * Thirteen Cards, 十三张 or 罗宋, as played in Singapore and Malaysia. Everybody splits thirteen cards into a front row
 * of three, a middle row of five and a back row of five, none stronger than the next, and compares them row by row with
 * every other player. A session is four deals. Points count at this table only and always add up to zero.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack and carries moves in and views out.
 */
import { suitOf, type Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { placesBy } from '../game.ts';
import { handOf, heightOf, strength, type Hand, type HandRank } from '../pokerhands.ts';

export const MIN_SEATS = 2;
export const MAX_SEATS = 4;
const ROUNDS = 4;
/** The most one player gives another for a deal. Without it a single hand could decide the session. */
const LIMIT = 13;

export const ROWS = ['front', 'middle', 'back'] as const;
export type Row = (typeof ROWS)[number];
export type Rows = Record<Row, Card[]>;
export const SIZES: Record<Row, number> = { front: 3, middle: 5, back: 5 };

/** What winning a row is worth with a hand that is rare in that place. With any other it is one point. */
const WORTH: Record<Row, Partial<Record<HandRank, number>>> = {
  front: { three: 3 },
  middle: { fullHouse: 2, four: 8, straightFlush: 10 },
  back: { four: 4, straightFlush: 5 },
};
export const worthOf = (row: Row, rank: HandRank): number => WORTH[row][rank] ?? 1;

/** Hands that count as a whole, rarest first, and what each player without one gives for it. */
export const SPECIALS = { dragon: 13, smallCards: 3, threeStraights: 3, sixPairs: 3, threeFlushes: 3 };
export type Special = keyof typeof SPECIALS;

export interface ThirteenOptions {
  /** Time to arrange the cards. */
  seconds: number;
}

/** `special`: shows the thirteen cards as they are, instead of three rows. */
export type ThirteenMove = ({ t: 'arrange' } & Rows) | { t: 'special' };

/** One row that somebody has won against somebody else. */
export interface Win {
  row: Row;
  seat: number;
  over: number;
  points: number;
}
export interface Payment {
  from: number;
  to: number;
  points: number;
  /** `sweep`: for all three rows against everybody who has laid rows, which counts double. */
  why: 'rows' | 'sweep' | 'special';
  /** What it came to before the limit. */
  full: number;
}
/** What lies before a seat once everything is turned up. */
export type Laid = { special: Special; cards: Card[] } | { special: null; rows: Record<Row, Hand> };

export interface Outcome {
  round: number;
  laid: Laid[];
  won: Win[];
  sweep: number | null;
  payments: Payment[];
  changes: number[];
}

export type ThirteenEvent =
  /** So many cards for each of these seats, face down. */
  | { type: 'deal'; round: number; to: number[]; cards: number }
  | { type: 'ready'; seat: number }
  /** Everybody is ready. Special hands are turned up first, then one row after the other. */
  | { type: 'special'; seat: number; special: Special; cards: Card[]; points: number }
  | { type: 'row'; row: Row; hands: { seat: number; hand: Hand }[]; won: Win[] }
  | { type: 'sweep'; seat: number }
  | ({ type: 'pay' } & Payment)
  | { type: 'over' };

export interface ThirteenState {
  options: ThirteenOptions;
  /** `deal`: the next cards are due. `arrange`: somebody is still arranging theirs. */
  phase: 'deal' | 'arrange' | 'over';
  round: number;
  rounds: number;
  points: number[];
  rowsWon: number[];
  /** What each seat has been dealt. Only the server and that seat may know. */
  hands: Card[][];
  /** What each seat has decided on, face down. Null: not ready yet. */
  laid: (ThirteenMove | null)[];
  /** How the last deal ended. */
  last: Outcome | null;
  /** What the last deal or move brought about, in order. */
  happened: ThirteenEvent[];
  /** Counts deals and moves. */
  seq: number;
}

export type ThirteenError = 'game_over' | 'not_your_turn' | 'not_your_cards' | 'front_over_middle' | 'middle_over_back' | 'no_special';
export type ThirteenResult = { ok: true; state: ThirteenState } | { ok: false; error: ThirteenError };

export function create(options: ThirteenOptions, seats: number): ThirteenState {
  if (seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`Thirteen Cards is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds: ROUNDS,
    points: each(() => 0),
    rowsWon: each(() => 0),
    hands: each(() => []),
    laid: each(() => null),
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: ThirteenState): boolean => state.phase === 'deal';
/** Everybody who is not ready. They all arrange at the same time. */
export const waitingFor = (state: ThirteenState): number[] => (state.phase === 'arrange' ? state.laid.flatMap((laid, seat) => (laid ? [] : [seat])) : []);

/** Shuffles the pack and deals thirteen cards to everybody. What is left over with two or three players nobody ever sees. */
export function deal(state: ThirteenState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): ThirteenState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const hands = state.hands.map((_, seat) => pack.slice(seat * 13, (seat + 1) * 13).sort(lowFirst));
  return { ...state, phase: 'arrange', hands, happened: [{ type: 'deal', round: state.round, to: hands.map((_, seat) => seat), cards: 13 }], seq: state.seq + 1 };
}
const lowFirst = (a: Card, b: Card): number => heightOf(a) - heightOf(b) || a - b;

// --- Special hands ---

/** Every straight of this many cards that can be taken from these. */
const straightsIn = (cards: readonly Card[], size: number): Card[][] =>
  Array.from({ length: 15 - size }, (_, i) => i + 1)
    // The ace also stands below the 2.
    .map((bottom) => Array.from({ length: size }, (_, i) => cards.find((card) => heightOf(card) === (bottom + i === 1 ? 14 : bottom + i))).filter((card) => card !== undefined))
    .filter((row) => row.length === size);
/** One flush of this many cards for every suit that has enough. */
const flushesIn = (cards: readonly Card[], size: number): Card[][] =>
  [0, 1, 2, 3].map((suit) => cards.filter((card) => suitOf(card) === suit).slice(0, size)).filter((row) => row.length === size);

/** Splits cards into rows of these sizes that are all of one kind, the rows after each other. Null if they cannot be split. */
function split(cards: readonly Card[], [size, ...sizes]: number[], rowsIn: typeof straightsIn): Card[] | null {
  if (!size) return [];
  for (const row of rowsIn(cards, size)) {
    const rest = split(cards.filter((card) => !row.includes(card)), sizes, rowsIn);
    if (rest) return [...row, ...rest];
  }
  return null;
}

/** Six pairs and the card that is over. Of three alike one can be over, and four alike are two pairs. */
function sixPairs(sorted: readonly Card[]): Card[] | null {
  const pairs: Card[] = [];
  const over: Card[] = [];
  for (const card of sorted) {
    const before = over.at(-1);
    if (before !== undefined && heightOf(before) === heightOf(card)) pairs.push(over.pop()!, card);
    else over.push(card);
  }
  return over.length === 1 ? [...pairs, ...over] : null;
}

/** The special hand that these thirteen cards make, if any, laid out so that everybody can see what it is. */
export function specialOf(hand: readonly Card[]): { special: Special; cards: Card[] } | null {
  const sorted = [...hand].sort(lowFirst);
  const heights = sorted.map(heightOf);
  const sizes = ROWS.map((row) => SIZES[row]);
  const found: Record<Special, () => Card[] | null> = {
    dragon: () => (new Set(heights).size === 13 ? sorted : null),
    smallCards: () => (heights.every((height) => height <= 9) ? sorted : null),
    threeStraights: () => split(sorted, sizes, straightsIn),
    sixPairs: () => sixPairs(sorted),
    threeFlushes: () => split(sorted, sizes, flushesIn),
  };
  for (const special of Object.keys(SPECIALS) as Special[]) {
    const cards = found[special]();
    if (cards) return { special, cards };
  }
  return null;
}

// --- Laying ---

/** What is wrong with these rows for somebody who holds this hand. Null if nothing is. */
export function faultIn(rows: Rows, hand: readonly Card[]): ThirteenError | null {
  const cards = ROWS.flatMap((row) => rows[row]);
  if (ROWS.some((row) => rows[row].length !== SIZES[row]) || new Set(cards).size !== cards.length || !cards.every((card) => hand.includes(card))) return 'not_your_cards';
  const [front, middle, back] = ROWS.map((row) => strength(rows[row])) as [number, number, number];
  return front > middle ? 'front_over_middle' : middle > back ? 'middle_over_back' : null;
}

export function apply(state: ThirteenState, seat: number, move: ThirteenMove): ThirteenResult {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (!waitingFor(state).includes(seat)) return { ok: false, error: 'not_your_turn' };
  const hand = state.hands[seat]!;
  const fault = move.t === 'arrange' ? faultIn(move, hand) : specialOf(hand) ? null : 'no_special';
  if (fault) return { ok: false, error: fault };
  const laid = state.laid.map((before, other) => (other === seat ? move : before));
  const next: ThirteenState = { ...state, laid, happened: [{ type: 'ready', seat }], seq: state.seq + 1 };
  return { ok: true, state: waitingFor(next).length > 0 ? next : settle(next) };
}

// --- Comparing ---

const turnedUp = (hand: readonly Card[], move: ThirteenMove): Laid =>
  move.t === 'special' ? specialOf(hand)! : { special: null, rows: { front: handOf(move.front), middle: handOf(move.middle), back: handOf(move.back) } };

/** Turns up one row of everybody who has laid rows, and compares each with all others. */
function compare(row: Row, laid: readonly Laid[]): Extract<ThirteenEvent, { type: 'row' }> {
  const hands = laid.flatMap((own, seat) => (own.special ? [] : [{ seat, hand: own.rows[row] }]));
  const won = hands.flatMap(({ seat, hand }) =>
    hands.filter((other) => strength(hand.cards) > strength(other.hand.cards)).map((other) => ({ row, seat, over: other.seat, points: worthOf(row, hand.rank) })),
  );
  return { type: 'row', row, hands, won };
}

/** What one of two players has to give the other. Null if they are even. */
function between(a: number, b: number, { laid, won, sweep }: Pick<Outcome, 'laid' | 'won' | 'sweep'>): Payment | null {
  const special = (seat: number) => (laid[seat]!.special ? SPECIALS[laid[seat]!.special] : 0);
  const pay = (ahead: number, why: Payment['why'], full: number): Payment | null =>
    ahead === 0 ? null : { from: ahead > 0 ? b : a, to: ahead > 0 ? a : b, points: Math.min(LIMIT, full), why, full };
  // The better special hand takes all it is worth, and equal ones cancel each other.
  if (special(a) || special(b)) return pay(special(a) - special(b), 'special', Math.max(special(a), special(b)));
  const gained = (seat: number, over: number) => won.reduce((sum, win) => sum + (win.seat === seat && win.over === over ? win.points : 0), 0);
  const ahead = gained(a, b) - gained(b, a);
  return sweep === a || sweep === b ? pay(ahead, 'sweep', 2 * Math.abs(ahead)) : pay(ahead, 'rows', Math.abs(ahead));
}

/** Everybody is ready: all hands are turned up, compared and paid. */
function settle(state: ThirteenState): ThirteenState {
  const seats = state.points.map((_, seat) => seat);
  const laid = seats.map((seat) => turnedUp(state.hands[seat]!, state.laid[seat]!));
  const rows = ROWS.map((row) => compare(row, laid)).filter(({ hands }) => hands.length > 0);
  const won = rows.flatMap((event) => event.won);
  const rowsOf = seats.map((seat) => won.filter((win) => win.seat === seat).length);
  // Whoever shows a special hand has laid no rows: it takes all three against everybody else who has, and at least one.
  const rowed = seats.filter((seat) => !laid[seat]!.special);
  const sweep = (rowed.length > 1 ? rowed.find((seat) => rowsOf[seat] === ROWS.length * (rowed.length - 1)) : undefined) ?? null;
  const payments = seats.flatMap((a) => seats.slice(a + 1).flatMap((b) => between(a, b, { laid, won, sweep }) ?? []));
  const changes = seats.map((seat) => payments.reduce((sum, { from, to, points }) => sum + (seat === to ? points : seat === from ? -points : 0), 0));

  const over = state.round === state.rounds;
  const happened: ThirteenEvent[] = [...state.happened];
  for (const [seat, own] of laid.entries()) if (own.special) happened.push({ type: 'special', seat, special: own.special, cards: own.cards, points: SPECIALS[own.special] });
  happened.push(...rows);
  if (sweep !== null) happened.push({ type: 'sweep', seat: sweep });
  for (const payment of payments) happened.push({ type: 'pay', ...payment });
  if (over) happened.push({ type: 'over' });
  return {
    ...state,
    phase: over ? 'over' : 'deal',
    round: over ? state.round : state.round + 1,
    points: state.points.map((held, seat) => held + changes[seat]!),
    rowsWon: state.rowsWon.map((before, seat) => before + rowsOf[seat]!),
    hands: seats.map(() => []),
    laid: seats.map(() => null),
    last: { round: state.round, laid, won, sweep, payments, changes },
    happened,
  };
}

// --- What a seat may know, and the end ---

/** Your own cards and what you have laid; of the others only who is ready. Once all are, everything lies open in `last`. */
export function view(state: ThirteenState, yourSeat: number) {
  const { options, phase, round, rounds, points, rowsWon, last, seq } = state;
  const hand = state.hands[yourSeat]!;
  return {
    options,
    yourSeat,
    phase,
    round,
    rounds,
    points,
    rowsWon,
    hand,
    laid: state.laid[yourSeat] ?? null,
    ready: state.laid.map((laid) => laid !== null),
    can: waitingFor(state).includes(yourSeat) ? { arrange: SIZES, special: specialOf(hand)?.special ?? null } : null,
    last,
    seq,
  };
}

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, who won more rows comes first. */
export function result(state: ThirteenState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, rowsWon } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || rowsWon[b]! - rowsWon[a]!), points };
}
