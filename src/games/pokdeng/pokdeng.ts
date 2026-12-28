/**
 * Pok Deng, 89点, "8 or 9": two cards each and perhaps a third, everybody against one banker, with the cards face down.
 * Only the last digit of the sum counts. 8 or 9 on two cards is shown at once; pairs, one suit, runs and the like are
 * paid several times over. Everybody is banker equally often and every hand is worth the same.
 *
 * Sources: pagat.com/national/thailand.html and Wikipedia, "Pok Deng" (English) and "ป๊อกเด้ง" (Thai, for ties and the ace in runs).
 * On 89点 in Malaysia only partypotapp.com/games/pok-deng turned up: pairs and one suit twice, three alike five times, as here.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack and carries moves in and views out.
 */
import { suitOf, type Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { isPicture, pips } from '../cards.ts';
import { placesBy } from '../game.ts';

/** What a hand is worth. Some are paid several times over. */
export const HAND_POINTS = 10;
export const MIN_SEATS = 3;
export const MAX_SEATS = 8;
/** By number of players: everybody is banker equally often, and every session takes about as long. */
const ROUNDS: Record<number, number> = { 3: 9, 4: 8, 5: 10, 6: 6, 7: 7, 8: 8 };

/**
 * From the lowest to the highest. `plain`: only the digit counts. `pictures`: three of J, Q and K. `run`: three in a
 * row. `suitedRun`: of one suit. `alike`: three of a rank. `pok`: 8 or 9 on two cards.
 */
const KINDS = ['plain', 'pictures', 'run', 'suitedRun', 'alike', 'pok'] as const;
export type Kind = (typeof KINDS)[number];
/** How many times over each is paid. A hand of the other two kinds is paid once, or more often for a pair or one suit. */
const TIMES = { pictures: 3, run: 3, suitedRun: 5, alike: 5 };

/** Cards with what they come to. */
export interface Hand {
  cards: Card[];
  /** The last digit of the sum. */
  digit: number;
  kind: Kind;
  /** How many times over it is paid if it wins, and why, if the kind does not say. */
  times: number;
  bonus: 'pair' | 'suit' | null;
}

export interface PokdengOptions {
  /** Time to take a card or to stand, and for each step of the banker. */
  seconds?: number;
}

export type PokdengMove =
  | { t: 'draw' }
  | { t: 'stand' }
  /** The banker compares hands with one player, or with everybody who is left. */
  | { t: 'open'; seat: number }
  | { t: 'openAll' };

/** The kind of hand that was paid. `higher`: nothing but a higher digit. */
export type Why = Exclude<Kind, 'plain'> | 'higher';

export type PokdengEvent =
  /** So many cards face down for each seat, in this order. */
  | { type: 'deal'; round: number; banker: number; order: number[]; each: number }
  /** `held`: how many cards the seat has now. Which card it was is told only if it lies open. */
  | { type: 'draw'; seat: number; held: number; card: Card | null }
  | { type: 'stand'; seat: number }
  /**
   * A hand is turned up for everybody, by the banker or, if `by` is null, by the rules. A banker who takes a third card
   * to two that lie open is shown a second time, as what the three come to.
   */
  | ({ type: 'show'; seat: number; by: number | null } & Hand)
  | { type: 'pay'; from: number; to: number; points: number; times: number; why: Why }
  /** This player and the banker have the same, and neither pays. */
  | { type: 'even'; seat: number }
  | { type: 'end'; round: number; changes: number[] }
  | { type: 'over' };

/** `in`: not done yet. `stood`: waits for the banker, with or without a third card. `settled`: out of this round. */
export type Status = 'in' | 'stood' | 'settled';

export interface PokdengState {
  options: PokdengOptions;
  /** `deal`: the pack has to be shuffled. `draw`: the players take a third card or not, all at once. `bank`: the banker is on. */
  phase: 'deal' | 'draw' | 'bank' | 'over';
  round: number;
  rounds: number;
  banker: number;
  /** This round has been played to its end: with the next deal the bank moves on. */
  done: boolean;
  points: number[];
  /** What this round has brought so far. */
  changes: number[];
  /** How many hands above the plain ones each seat has had. */
  specials: number[];
  status: Status[];
  hands: Card[][];
  /** Whose cards lie open for everybody. */
  open: boolean[];
  /** Face down, next card first. Nobody but the server may see it. */
  pack: Card[];
  /** What the last move, or the last deal, brought about, in order. */
  happened: PokdengEvent[];
  /** Counts moves and deals. */
  seq: number;
}

/** A refusal says no more than this, and only to whoever tried. */
export type PokdengError = 'game_over' | 'not_your_turn' | 'not_allowed';
export type PokdengResult = { ok: true; state: PokdengState } | { ok: false; error: PokdengError };

// --- What cards are worth ---

const allEqual = (list: readonly number[]): boolean => list.every((one) => one === list[0]);
/** Three ranks in a row. The ace goes after the king, and not before the two. */
function isRun(ranks: readonly number[]): boolean {
  const [low, middle, high] = ranks.map((rank) => (rank === 1 ? 14 : rank)).sort((a, b) => a - b) as [number, number, number];
  return middle === low + 1 && high === middle + 1;
}
function kindOf(cards: readonly Card[], digit: number): Kind {
  if (cards.length === 2) return digit >= 8 ? 'pok' : 'plain';
  if (cards.length !== 3) return 'plain';
  const ranks = cards.map(pips);
  if (allEqual(ranks)) return 'alike';
  if (isRun(ranks)) return allEqual(cards.map(suitOf)) ? 'suitedRun' : 'run';
  return cards.every(isPicture) ? 'pictures' : 'plain';
}

export function handOf(cards: readonly Card[]): Hand {
  const digit = cards.reduce((sum, card) => sum + Math.min(10, pips(card)), 0) % 10;
  const kind = kindOf(cards, digit);
  const hand: Hand = { cards: [...cards], digit, kind, times: 1, bonus: null };
  if (kind !== 'plain' && kind !== 'pok') return { ...hand, times: TIMES[kind] };
  // A pair counts on two cards only. One suit is paid as many times as there are cards.
  if (cards.length === 2 && allEqual(cards.map(pips))) return { ...hand, times: 2, bonus: 'pair' };
  if (cards.length >= 2 && allEqual(cards.map(suitOf))) return { ...hand, times: cards.length, bonus: 'suit' };
  return hand;
}

/** How many times over the first hand is paid by the second: below zero if the second is better, zero if they are equal. */
export function compare(a: Hand, b: Hand): number {
  const ahead = KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.digit - b.digit;
  return ahead > 0 ? a.times : ahead < 0 ? -b.times : 0;
}

// --- The table ---

export function create(options: PokdengOptions, seats: number): PokdengState {
  const rounds = ROUNDS[seats];
  if (!rounds) throw new Error(`Pok Deng is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds,
    banker: 0,
    done: false,
    points: each(() => 0),
    changes: each(() => 0),
    specials: each(() => 0),
    status: each(() => 'in'),
    hands: each(() => []),
    open: each(() => false),
    pack: [],
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: PokdengState): boolean => state.phase === 'deal';
/** Every seat in turn, from the left of the banker on. The banker comes last. */
const around = ({ points, banker }: PokdengState): number[] => points.map((_, i) => (banker + 1 + i) % points.length);
/** Players whose hands are still to be settled. */
const playersLeft = (state: PokdengState): number[] => around(state).filter((seat) => seat !== state.banker && state.status[seat] !== 'settled');

/** The seats the table is waiting for. */
export function waitingFor({ phase, status, banker }: PokdengState): number[] {
  if (phase === 'draw') return status.flatMap((at, seat) => (at === 'in' && seat !== banker ? [seat] : []));
  return phase === 'bank' ? [banker] : [];
}

/** What somebody may do now. */
export interface Choices {
  draw: boolean;
  stand: boolean;
  /** Seats the banker may open. */
  open: number[];
}

/** What this seat may do now, or null if the table is not waiting for it. Nothing in it depends on the cards. */
export function choices(state: PokdengState, seat: number): Choices | null {
  if (!waitingFor(state).includes(seat)) return null;
  return state.phase === 'draw' ? { draw: true, stand: true, open: [] } : { draw: true, stand: false, open: playersLeft(state) };
}
function allows(can: Choices, move: PokdengMove): boolean {
  if (move.t === 'open') return can.open.includes(move.seat);
  if (move.t === 'openAll') return can.open.length > 0;
  return can[move.t] === true;
}

/** Shuffles the pack and deals two cards each for the next round. Whoever has 8 or 9 is settled at once. */
export function deal(state: PokdengState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): PokdengState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const { options, round, banker, done, points, specials, seq } = state;
  const s: PokdengState = {
    ...create(options, points.length),
    phase: 'draw',
    round: done ? round + 1 : round,
    banker: done ? (banker + 1) % points.length : banker,
    points: [...points],
    specials: [...specials],
    pack: [...pack],
    seq: seq + 1,
  };
  const order = around(s);
  for (const seat of order) s.hands[seat] = s.pack.splice(0, 2);
  s.happened.push({ type: 'deal', round: s.round, banker: s.banker, order, each: 2 });
  settleAtOnce(s);
  return s;
}

/** If the banker has 8 or 9 nobody takes a card, and all hands are compared. Otherwise only players with 8 or 9 are paid. */
function settleAtOnce(s: PokdengState): void {
  const isPok = (seat: number) => handOf(s.hands[seat]!).kind === 'pok';
  const all = isPok(s.banker);
  if (all) show(s, s.banker);
  for (const seat of playersLeft(s)) if (all || isPok(seat)) settle(s, seat, null);
  if (playersLeft(s).length === 0) endRound(s);
}

// --- Cards and points change hands ---

/** Turns a hand up for everybody, unless it lies open already. */
function show(s: PokdengState, seat: number, by: number | null = null): void {
  if (s.open[seat]) return;
  s.open[seat] = true;
  s.happened.push({ type: 'show', seat, by, ...handOf(s.hands[seat]!) });
}

/** One more card, face down if the others are. */
function takeCard(s: PokdengState, seat: number): void {
  const cards = s.hands[seat]!;
  const card = s.pack.shift()!;
  cards.push(card);
  s.happened.push({ type: 'draw', seat, held: cards.length, card: s.open[seat] ? card : null });
}

/** Turns this player's hand up and compares it with the banker's. The better one is paid as often as it is worth. */
function settle(s: PokdengState, seat: number, by: number | null): void {
  show(s, seat, by);
  s.status[seat] = 'settled';
  const [theirs, own] = [handOf(s.hands[seat]!), handOf(s.hands[s.banker]!)];
  const times = compare(theirs, own);
  if (times === 0) {
    s.happened.push({ type: 'even', seat });
    return;
  }
  const [from, to, { kind }] = times > 0 ? [s.banker, seat, theirs] : [seat, s.banker, own];
  const points = HAND_POINTS * Math.abs(times);
  for (const tally of [s.points, s.changes]) {
    tally[from]! -= points;
    tally[to]! += points;
  }
  s.happened.push({ type: 'pay', from, to, points, times: Math.abs(times), why: kind === 'plain' ? 'higher' : kind });
}

/** Everybody has been settled. The banker's cards are turned up as well if nobody was left to open. */
function endRound(s: PokdengState): void {
  show(s, s.banker);
  s.status[s.banker] = 'settled';
  s.specials = s.specials.map((had, seat) => had + (handOf(s.hands[seat]!).kind === 'plain' ? 0 : 1));
  s.happened.push({ type: 'end', round: s.round, changes: [...s.changes] });
  s.pack = [];
  s.done = true;
  s.phase = s.round === s.rounds ? 'over' : 'deal';
  if (s.phase === 'over') s.happened.push({ type: 'over' });
}

// --- Moves ---

export function apply(state: PokdengState, seat: number, move: PokdengMove): PokdengResult {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  const can = choices(state, seat);
  if (!can) return { ok: false, error: 'not_your_turn' };
  if (!allows(can, move)) return { ok: false, error: 'not_allowed' };
  const s = structuredClone({ ...state, happened: [] });
  s.seq++;
  if (s.phase === 'draw') playerMoves(s, seat, move);
  else bankerMoves(s, move);
  return { ok: true, state: s };
}

/** One card or none, and then it is up to the banker. Not even three alike are shown before that. */
function playerMoves(s: PokdengState, seat: number, move: PokdengMove): void {
  if (move.t === 'draw') takeCard(s, seat);
  else s.happened.push({ type: 'stand', seat });
  s.status[seat] = 'stood';
  if (waitingFor(s).length === 0) s.phase = 'bank';
}

/** The banker opens with what they have. After a third card there is nothing left to decide, and everybody is opened. */
function bankerMoves(s: PokdengState, move: PokdengMove): void {
  const third = move.t === 'draw';
  // Whoever was opened before has been settled against two cards. Everybody else meets three, and is told what they are.
  if (third && s.open[s.banker]) {
    takeCard(s, s.banker);
    s.happened.push({ type: 'show', seat: s.banker, by: null, ...handOf(s.hands[s.banker]!) });
  } else {
    if (third) takeCard(s, s.banker);
    show(s, s.banker);
  }
  for (const seat of move.t === 'open' ? [move.seat] : playersLeft(s)) settle(s, seat, s.banker);
  if (playersLeft(s).length === 0) endRound(s);
}

/** What is done for somebody whose time is up: a card is taken up to 4. Above that a player stands, and a banker opens everybody. */
export function auto(state: PokdengState, seat: number): PokdengMove {
  if (handOf(state.hands[seat]!).digit <= 4) return { t: 'draw' };
  return { t: state.phase === 'bank' ? 'openAll' : 'stand' };
}

/** What one player may know: the table, their own cards, and those that lie open. */
export function view(state: PokdengState, yourSeat: number) {
  const { phase, round, rounds, banker, points, changes, specials, status, hands, open } = state;
  return {
    yourSeat,
    phase,
    round,
    rounds,
    banker,
    points,
    changes,
    specials,
    status,
    counts: hands.map((cards) => cards.length),
    /** By seat, and null for cards that are face down. */
    open: hands.map((cards, seat) => (open[seat] ? handOf(cards) : null)),
    yours: handOf(hands[yourSeat]!),
    can: choices(state, yourSeat),
  };
}
export type PokdengView = ReturnType<typeof view>;

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, more hands above the plain ones come first. */
export function result(state: PokdengState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, specials } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || specials[b]! - specials[a]!), points };
}
