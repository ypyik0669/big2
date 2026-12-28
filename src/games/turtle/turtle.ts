/**
 * Old Maid with a turtle, 抽乌龟. Everybody lays down their pairs, and then takes a card, unseen, out of the next
 * player's hand, hoping that it makes another one. The turtle has no partner: whoever is left with it has lost the round.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack, tells the table when somebody's time is up, and shows
 * each player their own `view`. Points count at this table only.
 */
import { fullDeck, rankOf, type Card } from '../../engine/cards.ts';
import { pips } from '../cards.ts';
import { placesBy } from '../game.ts';
import { shuffled } from '../shuffle.ts';

/** It comes after the 52 cards that all games share, and has a rank of its own. */
export const TURTLE: Card = 52;
export const MIN_SEATS = 3;
export const MAX_SEATS = 8;
/** By number of players. A round of eight takes 81 draws where one of seven takes 57, so two of theirs are as long as three of anybody else's. */
const ROUNDS: Record<number, number> = { 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 2 };
/**
 * From this many players on, ace to seven are enough. With the whole pack, eight would have to draw 119 times. Eight
 * take the eights as well: 33 cards make one hand of five and seven of four, where 29 would make three hands shorter
 * than the others, which hardly ever keep the turtle.
 */
const SHORT_FROM = 5;
const SHORT_TOP = 7;
const TOP_FOR_EIGHT = 8;
/** Bytes laid out with the cards, two for every draw. Hardly any round takes more than 256 draws, and then more are made from these. */
const LUCK = 512;

/** There is nothing for a host to choose. */
export type TurtleOptions = Record<string, never>;

/** The lower card first, whichever of the two was drawn. */
export type Pair = [Card, Card];

export type TurtleMove =
  /** Holds the hand out to be drawn from: in this order, or as it is, with the card at place `up` pushed up as bait, or none. */
  | { t: 'hold'; order: Card[] | null; up: number | null }
  /** Holds it out as it is, and need not be asked again in this round. */
  | { t: 'ready' }
  /** Takes the card at this place in the next player's hand, 0 for the first. */
  | { t: 'draw'; at: number };

export interface RoundResult {
  round: number;
  /** By seat: 0 for the first who had no cards left. The last place is that of the turtle. */
  places: number[];
  /** Who was left with it. */
  turtle: number;
  changes: number[];
}

export type TurtleEvent =
  /** So many cards for every seat, and the pairs that each lays down at once. Seat `first` draws first: chance has just decided that. */
  | { type: 'deal'; round: number; first: number; counts: number[]; pairs: Pair[][] }
  /** A hand is held out, in a new order or not, with the card at place `up` pushed up, or none. */
  | { type: 'hold'; seat: number; mixed: boolean; up: number | null }
  /** The card at place `at` goes from one hand to the other. Which one it was, only these two know. */
  | { type: 'draw'; seat: number; from: number; at: number }
  /** It has made a pair, which is laid open. */
  | { type: 'pair'; seat: number; cards: Pair }
  /** No cards left. `place`: 0 for the first in this round. */
  | { type: 'out'; seat: number; place: number; change: number }
  /** Everybody else is out, and the last card is turned up. */
  | { type: 'turtle'; seat: number; change: number }
  | { type: 'over' };

export interface TurtleState {
  /** `deal`: the pack has to be shuffled for the next round. `hold`: whoever is drawn from may arrange their hand. `draw`: a card is taken from it. */
  phase: 'deal' | 'hold' | 'draw' | 'over';
  /** The one being played, or the one that has just ended. */
  round: number;
  rounds: number;
  points: number[];
  /** How often each seat was left with the turtle. */
  turtles: number[];
  /** Where this round began: chance decides that anew every time. */
  first: number;
  /**
   * In the order in which they are held, never sorted: cards are taken by their place, so a place must not tell what is
   * there. Nobody but the owner may see them.
   */
  hands: Card[][];
  /** What each seat has laid down in this round. */
  pairs: Pair[][];
  /** Seats without cards, in the order in which they got rid of them. */
  out: number[];
  /** Seats that need not be asked again in this round before somebody draws from them. */
  ready: boolean[];
  /** Who draws, and from whom. */
  turn: number;
  from: number;
  /** The place of the card that is pushed up. */
  up: number | null;
  /** The card drawn last. Only the two who have had it may know which it was. */
  drawn: { card: Card; from: number; to: number } | null;
  draws: number;
  /** Chance for the rest of the round, laid out with the cards. Nobody but the server may see it. */
  luck: number[];
  /** How the last round ended. Null while one is being played. */
  last: RoundResult | null;
  /** What the last move, or the last shuffle, brought about, in order. */
  happened: TurtleEvent[];
  /** Counts moves and shuffles, so that late or repeated requests can be refused. */
  seq: number;
}

export type TurtleError = 'game_over' | 'not_your_turn' | 'not_allowed';
export type TurtleOutcome = { ok: true; state: TurtleState } | { ok: false; error: TurtleError };

export function create(seats: number): TurtleState {
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`The turtle game is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    phase: 'deal',
    round: 1,
    rounds: ROUNDS[seats]!,
    points: each(() => 0),
    turtles: each(() => 0),
    first: 0,
    hands: each(() => []),
    pairs: each(() => []),
    out: [],
    ready: each(() => false),
    turn: 0,
    from: 0,
    up: null,
    drawn: null,
    draws: 0,
    luck: [],
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: TurtleState): boolean => state.phase === 'deal';
/**
 * Whoever is drawn from is on first, and then whoever draws. They do not move at the same time: a hand that somebody is
 * already reaching for stays as it is.
 */
export const turnOf = ({ phase, turn, from }: TurtleState): number | null => (phase === 'hold' ? from : phase === 'draw' ? turn : null);
export function waitingFor(state: TurtleState): number[] {
  const seat = turnOf(state);
  return seat === null ? [] : [seat];
}

// --- Dealing ---

const packFor = (seats: number): Card[] => [...fullDeck().filter((card) => seats < SHORT_FROM || pips(card) <= (seats === MAX_SEATS ? TOP_FOR_EIGHT : SHORT_TOP)), TURTLE];
/**
 * Who draws first: chance decides, before every round. Whoever begins does a little worse than the others, and a
 * session has only two or three rounds: if the first draw moved on by a seat, most people at a large table would never
 * have it. Drawn anew every time, every seat is as good as any other.
 */
const firstOf = ({ points }: TurtleState, nextByte: () => number): number => shuffled([...points.keys()], nextByte)[0]!;

/**
 * Deals one card at a time until none are left, which never comes out even. A hand that is odd whenever it is drawn from
 * can go out by losing its last card, and one that is even needs a lucky draw for that. So whoever has a card more or a
 * card fewer than everybody else has to draw first: after that all hands are alike. Every pack of `packFor` leaves
 * exactly one such hand.
 */
function handsFrom(pack: readonly Card[], seats: number, first: number): Card[][] {
  const start = pack.length % seats === seats - 1 ? first + 1 : first;
  const hands = Array.from({ length: seats }, (): Card[] => []);
  pack.forEach((card, i) => hands[(start + i) % seats]!.push(card));
  return hands;
}

/** Takes all pairs out of a hand. Of three alike one stays. What is left keeps its order. */
function sortOut(hand: readonly Card[]): { kept: Card[]; pairs: Pair[] } {
  const kept: Card[] = [];
  const pairs: Pair[] = [];
  for (const card of hand) {
    const partner = kept.findIndex((other) => rankOf(other) === rankOf(card));
    if (partner < 0) kept.push(card);
    else pairs.push([kept.splice(partner, 1)[0]!, card].sort((a, b) => a - b) as Pair);
  }
  return { kept, pairs };
}

/** Shuffles and deals the next round. Everybody lays down their pairs, and the first one may draw. */
export function deal(
  state: TurtleState,
  nextByte: () => number,
  pack: Card[] = shuffled(packFor(state.points.length), nextByte),
  first: number = firstOf(state, nextByte),
): TurtleState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const seats = state.points.length;
  const round = state.last ? state.round + 1 : state.round;
  const given = handsFrom(pack, seats, first);
  const sorted = given.map(sortOut);
  const pairs = sorted.map((hand) => hand.pairs);
  const dealt: TurtleState = {
    ...create(seats),
    round,
    points: state.points,
    turtles: state.turtles,
    first,
    hands: sorted.map((hand) => hand.kept),
    pairs,
    luck: Array.from({ length: LUCK }, () => nextByte()),
    happened: [{ type: 'deal', round, first, counts: given.map((hand) => hand.length), pairs }],
    seq: state.seq + 1,
  };
  const order = given.map((_, i) => (first + i) % seats);
  return goOn(order.reduce(leave, dealt), first);
}

// --- Going out ---

/** A point for everybody who is still in when you go out. The turtle takes one. */
const changeFor = (place: number, seats: number): number => (place === seats - 1 ? -1 : seats - 1 - place);
const add = (list: readonly number[], seat: number, n: number): number[] => list.with(seat, list[seat]! + n);

/** Whoever has no cards left is out. Nothing changes for anybody else. */
function leave(state: TurtleState, seat: number): TurtleState {
  if (state.hands[seat]!.length > 0) return state;
  const place = state.out.length;
  const change = changeFor(place, state.points.length);
  return { ...state, out: [...state.out, seat], points: add(state.points, seat, change), happened: [...state.happened, { type: 'out', seat, place, change }] };
}

/** The next one after this seat who still has cards. */
function nextIn({ hands }: TurtleState, seat: number): number {
  do seat = (seat + 1) % hands.length;
  while (hands[seat]!.length === 0);
  return seat;
}

/** It is the turn of this seat, or of the next one who still has cards. With only one of them left the round is over. */
function goOn(state: TurtleState, seat: number): TurtleState {
  const { hands, out, ready } = state;
  if (out.length === hands.length - 1) return endRound(state);
  const turn = hands[seat]!.length > 0 ? seat : nextIn(state, seat);
  const from = nextIn(state, turn);
  // With a single card there is nothing to arrange.
  return { ...state, turn, from, up: null, phase: hands[from]!.length > 1 && !ready[from] ? 'hold' : 'draw' };
}

/** All pairs are gone, so the only card left is the turtle. */
function endRound(state: TurtleState): TurtleState {
  const { round, rounds, points, turtles, hands, out } = state;
  const seats = points.length;
  const turtle = hands.findIndex((hand) => hand.length > 0);
  const places = points.map((_, seat) => (seat === turtle ? seats - 1 : out.indexOf(seat)));
  const changes = places.map((place) => changeFor(place, seats));
  const over = round === rounds;
  const happened: TurtleEvent[] = [...state.happened, { type: 'turtle', seat: turtle, change: changes[turtle]! }];
  if (over) happened.push({ type: 'over' });
  return {
    ...state,
    phase: over ? 'over' : 'deal',
    points: add(points, turtle, changes[turtle]!),
    turtles: add(turtles, turtle, 1),
    up: null,
    last: { round, places, turtle, changes },
    happened,
  };
}

// --- Moves ---

/** Mixes numbers into one below 2^32 in which every bit hangs on all of them: MurmurHash3, a word at a time. */
function mixed(words: readonly number[]): number {
  let hash = 0;
  for (const word of words) {
    const k = Math.imul(word, 0xcc9e2d51);
    hash ^= Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    hash = (Math.imul((hash << 13) | (hash >>> 19), 5) + 0xe6546b64) | 0;
  }
  hash ^= words.length * 4;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/**
 * A place among `n` by chance, although a move has none of its own. `use`: 0 for the card taken when time is up, 1 for
 * where a drawn card goes. Each of these questions has a byte of its own among those laid out with the cards. A byte
 * from the uneven end of the range would favour the first places, as in `shuffle.ts`, and a long round outlasts what
 * was laid out: then another byte is made from all of them, so that none is ever used a second time.
 */
function placeOf({ luck, draws }: TurtleState, use: 0 | 1, n: number): number {
  const question = 2 * draws + use;
  const limit = 256 - (256 % n);
  for (let attempt = 0; ; attempt++) {
    const byte = attempt === 0 && question < luck.length ? luck[question]! : mixed([...luck, question, attempt]) & 255;
    if (byte < limit) return byte % n;
  }
}

/** The hand is held out the way its owner wants it. Null if that cannot be done with these cards. */
function holdOut(state: TurtleState, order: readonly Card[] | null, up: number | null): TurtleState | null {
  const { from, hands } = state;
  const hand = hands[from]!;
  const held = [...(order ?? hand)];
  const same = held.length === hand.length && hand.every((card) => held.includes(card));
  if (state.phase !== 'hold' || !same || (up !== null && held[up] === undefined)) return null;
  const mixed = held.some((card, i) => card !== hand[i]);
  return { ...state, phase: 'draw', hands: hands.with(from, held), up, happened: [{ type: 'hold', seat: from, mixed, up }] };
}

/**
 * Whoever is on takes the card at this place. In their own hand it can go anywhere: if it always went to the same end,
 * whoever had it before would know where it is.
 */
function take(state: TurtleState, at: number): TurtleState | null {
  const { turn, from, hands, pairs, draws } = state;
  const card = hands[from]![at];
  if (state.phase !== 'draw' || card === undefined) return null;
  const hand = hands[turn]!;
  const { kept, pairs: made } = sortOut(hand.toSpliced(placeOf(state, 1, hand.length + 1), 0, card));
  const drew: TurtleState = {
    ...state,
    hands: hands.with(from, hands[from]!.toSpliced(at, 1)).with(turn, kept),
    pairs: pairs.with(turn, [...pairs[turn]!, ...made]),
    drawn: { card, from, to: turn },
    draws: draws + 1,
    happened: [{ type: 'draw', seat: turn, from, at }],
  };
  // The one who gave the last card away was rid of it before the other could lay down a pair.
  const given = leave(drew, from);
  const laid: TurtleState = { ...given, happened: [...given.happened, ...made.map((cards) => ({ type: 'pair' as const, seat: turn, cards }))] };
  return goOn(leave(laid, turn), (turn + 1) % hands.length);
}

/** What a move by the seat that is on leads to. Null if it cannot be made. */
function carryOut(state: TurtleState, move: TurtleMove): TurtleState | null {
  switch (move.t) {
    case 'hold':
      return holdOut(state, move.order, move.up);
    case 'ready':
      return holdOut({ ...state, ready: state.ready.with(state.from, true) }, null, null);
    case 'draw':
      return take(state, move.at);
  }
}

export function apply(state: TurtleState, seat: number, move: TurtleMove): TurtleOutcome {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (turnOf(state) !== seat) return { ok: false, error: 'not_your_turn' };
  const next = carryOut(state, move);
  return next ? { ok: true, state: { ...next, seq: state.seq + 1 } } : { ok: false, error: 'not_allowed' };
}

/**
 * What is done for somebody whose time is up. The hand stays as it is, and the table does not wait for them again in this
 * round. Or a card is drawn, by chance: if it were always the same place, the turtle would soon be waiting there.
 */
export function auto(state: TurtleState, _seat: number): TurtleMove {
  if (state.phase === 'hold') return { t: 'ready' };
  return { t: 'draw', at: placeOf(state, 0, state.hands[state.from]!.length) };
}

/** What this seat may know: its own cards, and of the others only how many they have. */
export function view(state: TurtleState, yourSeat: number) {
  const { phase, round, rounds, points, turtles, hands, pairs, out, ready, turn, from, up, drawn, last, seq } = state;
  const playing = phase === 'hold' || phase === 'draw';
  const asked = turnOf(state) === yourSeat;
  return {
    phase,
    round,
    rounds,
    points,
    turtles,
    yourSeat,
    /** In the order in which it is held out. */
    yourHand: hands[yourSeat]!,
    counts: hands.map((hand) => hand.length),
    pairs,
    out,
    ready,
    /** Who draws, and from whom. */
    turn: playing ? turn : null,
    from: playing ? from : null,
    up,
    /** The card drawn last, if you have drawn it or it was yours. */
    drawn: drawn && (drawn.to === yourSeat || drawn.from === yourSeat) ? drawn.card : null,
    /** `draw`: how many cards there are to choose from. */
    can: asked ? { hold: phase === 'hold', draw: phase === 'draw' ? hands[from]!.length : 0 } : null,
    last,
    seq,
  };
}

/**
 * Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, whoever had the turtle
 * less often comes first, and then whoever did better in the last round, so that no place is ever shared.
 */
export function result(state: TurtleState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, turtles } = state;
  const { places } = state.last!;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || turtles[a]! - turtles[b]! || places[a]! - places[b]!), points };
}
