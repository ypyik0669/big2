/**
 * San Gong, 三公. Everybody has three cards, and only the last digit of what they add up to counts. Tens and pictures
 * add nothing, but three pictures beat everything. Two cards of each hand lie open. Before the third is turned up,
 * everyone secretly chooses whether this round counts ×1 or ×2 for them. Nobody plays against all the others: every two
 * hands are compared.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack, tells the table when somebody's time is up, and shows
 * each player their own `view`. Points count at this table only and always add up to zero.
 */
import type { Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { isPicture, pips } from '../cards.ts';
import { placesBy } from '../game.ts';

export const MIN_SEATS = 2;
export const MAX_SEATS = 8;
const ROUNDS = 8;
const HAND = 3;
/** How often each seat may choose ×2 in a session. */
const DOUBLES = 3;

export interface Rank {
  /** `sangong`: three of J, Q and K. */
  kind: 'sangong' | 'total';
  /** The last digit of what the cards add up to, 0 to 9. */
  value: number;
  /** How many of the three are J, Q or K. Of two equal totals the one with more of them is better. */
  pictures: number;
  /** How many points it takes from a lower hand if both have chosen ×1. */
  times: number;
}

/** What three cards are worth. */
export function rankOf(cards: readonly Card[]): Rank {
  const value = cards.reduce((sum, card) => sum + Math.min(pips(card), 10), 0) % 10;
  const pictures = cards.filter(isPicture).length;
  if (pictures === HAND) return { kind: 'sangong', value, pictures, times: 3 };
  return { kind: 'total', value, pictures, times: value === 9 ? 2 : 1 };
}
/** Above zero if `a` is the better hand, 0 if they are equal. */
export const compare = (a: Rank, b: Rank): number => Number(a.kind === 'sangong') - Number(b.kind === 'sangong') || a.value - b.value || a.pictures - b.pictures;

/** Nothing can be set. */
export type SangongOptions = Record<string, never>;
export type Choice = 1 | 2;
export type SangongMove = { t: 'choose'; times: Choice };

/** Three cards turned up, the one that was face down last. */
export interface Shown {
  cards: Card[];
  choice: Choice;
  rank: Rank;
}

export interface Payment {
  from: number;
  to: number;
  /** The better hand's multiple, times what the one has chosen, times what the other has. */
  points: number;
  /** What made it the better hand: three pictures, a higher total, or more pictures with the same total. */
  why: 'sangong' | 'total' | 'pictures';
}

export interface RoundResult {
  round: number;
  /** By seat. */
  hands: Shown[];
  /** Two seats without a payment between them had equal hands. */
  payments: Payment[];
  /** What the round changed, by seat. */
  changes: number[];
}

export type SangongEvent =
  | { type: 'round'; round: number }
  /** `open`: those of the cards that everybody can see. */
  | { type: 'deal'; seat: number; count: number; open: Card[] }
  /** This seat has chosen. What, nobody may know yet. */
  | { type: 'ready'; seat: number }
  | { type: 'show'; seat: number; hand: Shown }
  | ({ type: 'pay' } & Payment)
  | { type: 'over' };

export interface SangongState {
  options: SangongOptions;
  /** `deal`: the pack has to be shuffled for the next round. `choose`: everybody decides on ×1 or ×2. */
  phase: 'deal' | 'choose' | 'over';
  /** The one being played, or the one that has just ended. */
  round: number;
  rounds: number;
  points: number[];
  /** How often each seat had the better hand of two. */
  won: number[];
  /** How many ×2 each seat has left. One that is used goes only when all cards lie open, or it would tell what was chosen. */
  doubles: number[];
  /** The cards that lie open, by seat: two, and the third once everybody has chosen. */
  open: Card[][];
  /** The third cards, by seat, face down. Nobody may know one before everybody has chosen, not even whose it is. */
  thirds: Card[];
  /** Null while a seat is still choosing. Only that seat may know what it chose. */
  choices: (Choice | null)[];
  /** How the last round ended. Null before the first has. */
  last: RoundResult | null;
  /** What the last move, or the last shuffle, brought about, in order. */
  happened: SangongEvent[];
  /** Counts moves and shuffles, so that late or repeated requests can be refused. */
  seq: number;
}

export type SangongError = 'game_over' | 'not_your_turn' | 'no_doubles_left';
export type SangongOutcome = { ok: true; state: SangongState } | { ok: false; error: SangongError };

export function create(options: SangongOptions, seats: number): SangongState {
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`San Gong is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds: ROUNDS,
    points: each(() => 0),
    won: each(() => 0),
    doubles: each(() => DOUBLES),
    open: each(() => []),
    thirds: [],
    choices: each(() => null),
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: SangongState): boolean => state.phase === 'deal';
/** Everybody who has not chosen yet. */
export const waitingFor = (state: SangongState): number[] => (state.phase === 'choose' ? state.choices.flatMap((choice, seat) => (choice ? [] : [seat])) : []);

/** Shuffles the pack and gives everybody two cards that lie open and one face down. */
export function deal(state: SangongState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): SangongState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const round = state.last ? state.round + 1 : state.round;
  const hands = state.points.map((_, seat) => pack.slice(HAND * seat, HAND * (seat + 1)));
  const open = hands.map((cards) => cards.slice(0, -1));
  return {
    ...state,
    phase: 'choose',
    round,
    open,
    thirds: hands.map((cards) => cards.at(-1)!),
    choices: hands.map(() => null),
    happened: [{ type: 'round', round }, ...open.map((cards, seat) => ({ type: 'deal' as const, seat, count: HAND, open: cards }))],
    seq: state.seq + 1,
  };
}

/** What a seat may choose now. */
const choicesOf = (state: SangongState, seat: number): Choice[] => (state.doubles[seat]! > 0 ? [1, 2] : [1]);

export function apply(state: SangongState, seat: number, { times }: SangongMove): SangongOutcome {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (!waitingFor(state).includes(seat)) return { ok: false, error: 'not_your_turn' };
  if (!choicesOf(state, seat).includes(times)) return { ok: false, error: 'no_doubles_left' };
  const next: SangongState = {
    ...state,
    choices: state.choices.map((chosen, i) => (i === seat ? times : chosen)),
    happened: [{ type: 'ready', seat }],
    seq: state.seq + 1,
  };
  return { ok: true, state: waitingFor(next).length > 0 ? next : turnUp(next) };
}

/** Of every two hands the better one is paid. */
function paymentsFor(hands: readonly Shown[]): Payment[] {
  const payments: Payment[] = [];
  hands.forEach((one, seat) => {
    for (let other = seat + 1; other < hands.length; other++) {
      const lead = compare(one.rank, hands[other]!.rank);
      if (lead === 0) continue;
      const [to, from] = lead > 0 ? [seat, other] : [other, seat];
      const [better, lower] = [hands[to]!, hands[from]!];
      const why = better.rank.kind === 'sangong' ? 'sangong' : better.rank.value > lower.rank.value ? 'total' : 'pictures';
      payments.push({ from, to, points: better.rank.times * better.choice * lower.choice, why });
    }
  });
  return payments;
}

/** Everybody has chosen: the third cards are turned up, the hands are compared, and the round is over. */
function turnUp(state: SangongState): SangongState {
  const { round } = state;
  const open = state.open.map((cards, seat) => [...cards, state.thirds[seat]!]);
  const hands = open.map((cards, seat): Shown => ({ cards, choice: state.choices[seat]!, rank: rankOf(cards) }));
  const payments = paymentsFor(hands);
  const changes = hands.map((_, seat) => payments.reduce((sum, { from, to, points }) => sum + (to === seat ? points : from === seat ? -points : 0), 0));
  const over = round === state.rounds;
  const happened: SangongEvent[] = [
    ...state.happened,
    ...hands.map((hand, seat) => ({ type: 'show' as const, seat, hand })),
    ...payments.map((payment) => ({ type: 'pay' as const, ...payment })),
  ];
  if (over) happened.push({ type: 'over' });
  return {
    ...state,
    phase: over ? 'over' : 'deal',
    points: state.points.map((held, seat) => held + changes[seat]!),
    won: state.won.map((times, seat) => times + payments.filter(({ to }) => to === seat).length),
    doubles: state.doubles.map((left, seat) => (hands[seat]!.choice === 2 ? left - 1 : left)),
    open,
    thirds: [],
    last: { round, hands, payments, changes },
    happened,
  };
}

/** What is done for somebody whose time is up. */
export const auto = (_state: SangongState, _seat: number): SangongMove => ({ t: 'choose', times: 1 });

/** What this seat may know: before everybody has chosen, neither a third card nor what the others have chosen. */
export function view(state: SangongState, yourSeat: number) {
  const { options, phase, round, rounds, points, won, doubles, open, choices, last, seq } = state;
  return {
    options,
    phase,
    round,
    rounds,
    points,
    won,
    doubles,
    yourSeat,
    /** Those that lie open. Your third card is as unknown to you as to everybody else. */
    yourHand: open[yourSeat]!,
    yourChoice: choices[yourSeat] ?? null,
    ready: choices.map((choice) => choice !== null),
    /** The cards that lie open, by seat. */
    open,
    last,
    can: waitingFor(state).includes(yourSeat) ? { times: choicesOf(state, yourSeat) } : null,
    seq,
  };
}
export type SangongView = ReturnType<typeof view>;

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, who had the better hand more often comes first. */
export function result(state: SangongState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, won } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || won[b]! - won[a]!), points };
}
