/**
 * Niu Niu, 牛牛, as it is played in Malaysia. Everybody has five cards. Three of them have to add up to 10, 20 or 30:
 * the passport. The last digit of the other two is what the hand is worth. Nobody plays against all the others: everyone
 * looks for their passport at the same time, all hands are turned up together, and every two of them are compared.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack, tells the table when somebody's time is up, and shows
 * each player their own `view`. Points count at this table only.
 */
import { makeCard, type Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { isPicture, pips } from '../cards.ts';
import { placesBy } from '../game.ts';

export const MIN_SEATS = 2;
export const MAX_SEATS = 8;
const ROUNDS = 8;
const HAND = 5;
/** For finding a passport before everybody else. */
const FIRST_POINTS = 1;

/** How five cards are read. With both off there are only totals, and every card counts as what is printed on it. */
export interface HandRules {
  /** A 3 may count as a 6 and a 6 as a 3, every card for itself. */
  swap: boolean;
  /** Five pictures, the ace of spades with a picture, and pairs go before all totals and pay more. */
  specials: boolean;
}

/** From the lowest to the highest. */
const KINDS = ['none', 'total', 'pair', 'tonku', 'pictures'] as const;
type Kind = (typeof KINDS)[number];
const TIMES: Record<Kind, number> = { none: 1, total: 1, pair: 2, tonku: 3, pictures: 5 };

export interface Rank {
  /** `none`: no passport. `tonku`: the ace of spades with a picture, 牛冬菇. `pictures`: five of J, Q and K, 五公. */
  kind: Kind;
  /** Of a pair, what its cards are, 1 to 13. Of a total, its last digit, with 10 for a 0. Otherwise 0. */
  value: number;
  /** How many points it takes from a lower hand. */
  times: number;
}
const rankAs = (kind: Kind, value = 0): Rank => ({ kind, value, times: TIMES[kind] });
/** Above zero if `a` is the better hand, 0 if they are equal. */
export const compare = (a: Rank, b: Rank): number => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.value - b.value;

/** Five cards put together. */
export interface Arranged {
  /** The passport first, then the two that make the rank. Without a passport, as they were dealt. */
  cards: Card[];
  /** What each of `cards` counts as. Only a 3 or a 6 can differ from what is printed on it. */
  counted: number[];
  rank: Rank;
}

const ACE_OF_SPADES = makeCard(11, 3);
/** By pips: everything a card may count as, what is printed on it first. */
const PRINTED: readonly (readonly number[])[] = Array.from({ length: 14 }, (_, n) => [Math.min(n, 10)]);
const SWAPPED = PRINTED.map((worths, n) => (n === 3 ? [3, 6] : n === 6 ? [6, 3] : worths));
export const worthsOf = (card: Card, swap: boolean): readonly number[] => (swap ? SWAPPED : PRINTED)[pips(card)]!;
/** What a card is, for a pair, if it counts as `worth`. A jack and a queen both count 10 and are no pair. */
const pipsAs = (card: Card, worth: number): number => (worth === 10 ? pips(card) : worth);

/** What three cards count as when they make a passport. Null if they cannot. */
export function passportOf([a, b, c]: readonly Card[], swap: boolean): number[] | null {
  for (const x of worthsOf(a!, swap))
    for (const y of worthsOf(b!, swap))
      for (const z of worthsOf(c!, swap)) if ((x + y + z) % 10 === 0) return [x, y, z];
  return null;
}

/** What a hand with a passport is worth if the other two cards count as `x` and `y`. */
function rankOf(three: readonly Card[], two: readonly Card[], x: number, y: number, specials: boolean): Rank {
  if (specials) {
    if (two.every(isPicture) && three.every(isPicture)) return rankAs('pictures');
    if (two.includes(ACE_OF_SPADES) && two.some(isPicture)) return rankAs('tonku');
    const value = pipsAs(two[0]!, x);
    if (value === pipsAs(two[1]!, y)) return rankAs('pair', value);
  }
  return rankAs('total', (x + y) % 10 || 10);
}

/** Puts five cards together with `three` as the passport, and lets the other two count as whatever is best. Null if it is no passport. */
function arrange(three: readonly Card[], two: readonly Card[], { swap, specials }: HandRules): Arranged | null {
  const passport = passportOf(three, swap);
  if (!passport) return null;
  let best: Arranged | null = null;
  for (const x of worthsOf(two[0]!, swap))
    for (const y of worthsOf(two[1]!, swap)) {
      const rank = rankOf(three, two, x, y, specials);
      if (!best || compare(rank, best.rank) > 0) best = { cards: [...three, ...two], counted: [...passport, x, y], rank };
    }
  return best;
}

/** The ten ways to take three of five cards: the places of the three, then of the two that are left. */
const SPLITS = ['01234', '01324', '01423', '02314', '02413', '03412', '12304', '12403', '13402', '23401'].map((places) => [...places].map(Number));

/** The best that can be made of any five cards. */
export function bestArrangement(hand: readonly Card[], rules: HandRules): Arranged {
  let best: Arranged = { cards: [...hand], counted: hand.map((card) => worthsOf(card, false)[0]!), rank: rankAs('none') };
  for (const [a, b, c, d, e] of SPLITS) {
    const next = arrange([hand[a!]!, hand[b!]!, hand[c!]!], [hand[d!]!, hand[e!]!], rules);
    if (next && compare(next.rank, best.rank) > 0) best = next;
  }
  return best;
}

export interface NiuniuOptions extends HandRules {
  /** Time to look for the passport. */
  seconds?: number;
}

export type NiuniuMove =
  /** The three cards that are the passport. `late`: put together for somebody whose time was up, so it was not found. */
  | { t: 'passport'; cards: Card[]; late?: true }
  | { t: 'none' };

export interface Payment {
  /** Null: from nobody. */
  from: number | null;
  to: number;
  points: number;
  /** For being the first with a passport, or for the better hand of two, by its rank. */
  why: 'first' | Kind;
}

export interface RoundResult {
  round: number;
  /** By seat. */
  hands: Arranged[];
  /** Two seats without a payment between them had equal hands. */
  payments: Payment[];
  /** What the round changed, by seat. */
  changes: number[];
}

export type NiuniuEvent =
  | { type: 'round'; round: number }
  /** `open`: those of the cards that everybody can see. */
  | { type: 'deal'; seat: number; count: number; open: Card[] }
  /** This seat has answered. What, nobody may know yet. */
  | { type: 'ready'; seat: number }
  | { type: 'show'; seat: number; hand: Arranged }
  | ({ type: 'pay' } & Payment)
  | { type: 'over' };

export interface NiuniuState {
  options: NiuniuOptions;
  /** `deal`: the pack has to be shuffled for the next round. `arrange`: people are looking for their passport. */
  phase: 'deal' | 'arrange' | 'over';
  /** The one being played, or the one that has just ended. */
  round: number;
  rounds: number;
  points: number[];
  /** How often each seat was the first with a passport. */
  firsts: number[];
  /** Nobody may see another's cards before everybody has answered. */
  hands: Card[][];
  /** What each seat has made of its cards. Null while it is still looking. As secret as the cards. */
  answers: (Arranged | null)[];
  /** Who was the first with a passport in this round. It would tell that this seat has one, so nobody may know yet. */
  first: number | null;
  /** How the last round ended. Null before the first has. */
  last: RoundResult | null;
  /** What the last move, or the last shuffle, brought about, in order. */
  happened: NiuniuEvent[];
  /** Counts moves and shuffles, so that late or repeated requests can be refused. */
  seq: number;
}

export type NiuniuError = 'game_over' | 'not_your_turn' | 'not_your_cards' | 'no_passport' | 'look_again';
export type NiuniuOutcome = { ok: true; state: NiuniuState } | { ok: false; error: NiuniuError };

export function create(options: NiuniuOptions, seats: number): NiuniuState {
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`Niu Niu is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds: ROUNDS,
    points: each(() => 0),
    firsts: each(() => 0),
    hands: each(() => []),
    answers: each(() => null),
    first: null,
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: NiuniuState): boolean => state.phase === 'deal';
/** Everybody who is still looking for a passport. */
export const waitingFor = (state: NiuniuState): number[] => (state.phase === 'arrange' ? state.answers.flatMap((answer, seat) => (answer ? [] : [seat])) : []);

/** Shuffles the pack and gives everybody five cards. */
export function deal(state: NiuniuState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): NiuniuState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const round = state.last ? state.round + 1 : state.round;
  const seats = state.points.map((_, seat) => seat);
  return {
    ...state,
    phase: 'arrange',
    round,
    hands: seats.map((seat) => pack.slice(HAND * seat, HAND * (seat + 1))),
    answers: seats.map(() => null),
    first: null,
    happened: [{ type: 'round', round }, ...seats.map((seat) => ({ type: 'deal' as const, seat, count: HAND, open: [] }))],
    seq: state.seq + 1,
  };
}

/** What an answer makes of these five cards, or why it cannot be one. */
function answerWith(hand: readonly Card[], move: NiuniuMove, rules: HandRules): Arranged | NiuniuError {
  if (move.t === 'none') {
    const best = bestArrangement(hand, rules);
    return best.rank.kind === 'none' ? best : 'look_again';
  }
  const rest = hand.filter((card) => !move.cards.includes(card));
  // Three cards that leave two of the five are three different ones out of this hand.
  if (move.cards.length !== 3 || rest.length !== 2) return 'not_your_cards';
  return arrange(move.cards, rest, rules) ?? 'no_passport';
}

export function apply(state: NiuniuState, seat: number, move: NiuniuMove): NiuniuOutcome {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (!waitingFor(state).includes(seat)) return { ok: false, error: 'not_your_turn' };
  const answer = answerWith(state.hands[seat]!, move, state.options);
  if (typeof answer === 'string') return { ok: false, error: answer };
  const found = move.t === 'passport' && !move.late;
  const next: NiuniuState = {
    ...state,
    answers: state.answers.map((given, i) => (i === seat ? answer : given)),
    first: state.first ?? (found ? seat : null),
    happened: [{ type: 'ready', seat }],
    seq: state.seq + 1,
  };
  return { ok: true, state: waitingFor(next).length > 0 ? next : turnUp(next) };
}

/** The first passport, and then every two hands: the better one is paid as many points as its rank says. */
function paymentsFor(hands: readonly Arranged[], first: number | null): Payment[] {
  const payments: Payment[] = first === null ? [] : [{ from: null, to: first, points: FIRST_POINTS, why: 'first' }];
  hands.forEach((one, seat) => {
    for (let other = seat + 1; other < hands.length; other++) {
      const lead = compare(one.rank, hands[other]!.rank);
      if (lead === 0) continue;
      const [to, from] = lead > 0 ? [seat, other] : [other, seat];
      const { kind, times } = hands[to]!.rank;
      payments.push({ from, to, points: times, why: kind });
    }
  });
  return payments;
}

/** Everybody has answered: all hands are turned up and compared, and the round is over. */
function turnUp(state: NiuniuState): NiuniuState {
  const { round, first } = state;
  const hands = state.answers as Arranged[];
  const payments = paymentsFor(hands, first);
  const changes = hands.map((_, seat) => payments.reduce((sum, { from, to, points }) => sum + (to === seat ? points : from === seat ? -points : 0), 0));
  const over = round === state.rounds;
  const happened: NiuniuEvent[] = [
    ...state.happened,
    ...hands.map((hand, seat) => ({ type: 'show' as const, seat, hand })),
    ...payments.map((payment) => ({ type: 'pay' as const, ...payment })),
  ];
  if (over) happened.push({ type: 'over' });
  return {
    ...state,
    phase: over ? 'over' : 'deal',
    points: state.points.map((held, seat) => held + changes[seat]!),
    firsts: state.firsts.map((times, seat) => (seat === first ? times + 1 : times)),
    last: { round, hands, payments, changes },
    happened,
  };
}

/** What is done for somebody whose time is up: the best that can be made of their cards. */
export function auto(state: NiuniuState, seat: number): NiuniuMove {
  const { cards, rank } = bestArrangement(state.hands[seat]!, state.options);
  return rank.kind === 'none' ? { t: 'none' } : { t: 'passport', cards: cards.slice(0, 3), late: true };
}

/** What this seat may know. Of the others, while people are looking, only who has answered. */
export function view(state: NiuniuState, yourSeat: number) {
  const { options, phase, round, rounds, points, firsts, hands, answers, last, seq } = state;
  return {
    options,
    phase,
    round,
    rounds,
    points,
    firsts,
    yourSeat,
    yourHand: hands[yourSeat]!,
    yourAnswer: answers[yourSeat] ?? null,
    ready: answers.map((answer) => answer !== null),
    /** The cards that lie open, by seat. */
    open: phase === 'arrange' ? hands.map((): Card[] => []) : hands,
    last,
    /** The kinds of answers this seat may give now. Not which of them is right: finding that out is the game. */
    can: waitingFor(state).includes(yourSeat) ? { passport: true, none: true } : null,
    seq,
  };
}

export type NiuniuView = ReturnType<typeof view>;

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, who was first more often comes first. */
export function result(state: NiuniuState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, firsts } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || firsts[b]! - firsts[a]!), points };
}
