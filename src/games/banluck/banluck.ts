/**
 * Ban Luck, 21点, as families play it at New Year in Malaysia and Singapore: everybody against one banker, with the
 * cards face down. The bluff is the game: whoever goes over 21 on three or four cards keeps a straight face, because
 * the banker may go over as well. Everybody is banker equally often and every hand is worth the same, so nobody can
 * lose more than an evening's pride.
 *
 * Pure rules. The server supplies the bytes that shuffle the pack and carries moves in and views out.
 */
import type { Card } from '../../engine/cards.ts';
import { shuffledDeck } from '../../engine/shuffle.ts';
import { pips } from '../cards.ts';
import { placesBy } from '../game.ts';

/** What a hand is worth. Some are paid several times over. */
export const HAND_POINTS = 10;
export const MIN_SEATS = 3;
export const MAX_SEATS = 8;
/** With less than this nobody may stop, neither a player nor the banker. */
const ENOUGH = 16;
const MOST = 21;
const MOST_CARDS = 5;
/** The one total that may run, on the first two cards. */
const RUNNER = 15;
/** By number of players: everybody is banker equally often, and every session takes about as long. */
const ROUNDS: Record<number, number> = { 3: 9, 4: 8, 5: 10, 6: 6, 7: 7, 8: 8 };

/** Hands with a name: two aces, an ace with a ten or a picture, three sevens, and five cards that are not over 21. */
export type Special = 'banban' | 'banluck' | 'sevens' | 'dragon';
/** How many times over each is paid, to a player and to the banker alike. */
const TIMES: Record<Special, number> = { banban: 3, banluck: 2, sevens: 7, dragon: 2 };
/** And how many times over whoever has five cards and more than 21 pays. */
const FIVE_OVER = 2;

export interface BanluckOptions {
  /** Time to take a card or to stand, and for each step of the banker. */
  seconds?: number;
}

export type BanluckMove =
  /** With 15 on two cards: out of this round for nothing. If it is the banker, the round does not count. */
  | { t: 'run' }
  /** Plays on. */
  | { t: 'stay' }
  | { t: 'draw' }
  | { t: 'stand' }
  /** The banker compares hands with one player, or with everybody who is left. */
  | { t: 'open'; seat: number }
  | { t: 'openAll' };

/** What decided a hand: its name, a higher total, equal totals, or more than 21, on fewer than five cards or on five. */
export type Why = Special | 'higher' | 'equal' | 'over' | 'fiveOver';

/** Cards with what they come to. */
export interface Hand {
  cards: Card[];
  total: number;
  special: Special | null;
}

export type BanluckEvent =
  /** So many cards face down for each seat, in this order. */
  | { type: 'deal'; round: number; banker: number; order: number[]; each: number }
  | { type: 'run'; seat: number }
  /** The banker has run: this round does not count and is dealt again. */
  | { type: 'void'; round: number }
  /** `held`: how many cards the seat has now. Which card it was is told only if it lies open. */
  | { type: 'draw'; seat: number; held: number; card: Card | null }
  | { type: 'stand'; seat: number }
  /**
   * A hand is turned up for everybody, by the banker or, if `by` is null, by the rules. Five cards that are not over
   * 21 are shown a second time, as the hand with a name that they have become: four of them lay open already.
   */
  | ({ type: 'show'; seat: number; by: number | null } & Hand)
  | { type: 'pay'; from: number; to: number; points: number; times: number; why: Why }
  /** Neither this player nor the banker pays. */
  | { type: 'even'; seat: number; why: Why }
  | { type: 'end'; round: number; changes: number[] }
  | { type: 'over' };

/** `in`: not done yet. `stood`: waits for the banker. `ran` and `settled`: out of this round, for nothing or after paying. */
export type Status = 'in' | 'stood' | 'ran' | 'settled';

export interface BanluckState {
  options: BanluckOptions;
  /**
   * `deal`: the pack has to be shuffled. `run`: everybody looks at their cards and says in secret whether they run.
   * `draw`: the players take cards, all at once. `bank`: the banker takes cards and opens hands.
   */
  phase: 'deal' | 'run' | 'draw' | 'bank' | 'over';
  round: number;
  rounds: number;
  banker: number;
  /** The banker has run already in this turn as banker, and may not do so again. */
  bankerRan: boolean;
  /** This round has been played to its end: with the next deal the bank moves on. */
  done: boolean;
  points: number[];
  /** What this round has brought so far. */
  changes: number[];
  /** How many hands with a name each seat has had. */
  specials: number[];
  status: Status[];
  /** What each seat has said about running. Nobody else may know before everybody has answered. */
  answers: ('run' | 'stay' | null)[];
  hands: Card[][];
  /** Whose cards lie open for everybody. */
  open: boolean[];
  /** Face down, next card first. Nobody but the server may see it. */
  pack: Card[];
  /** What the last move, or the last deal, brought about, in order. */
  happened: BanluckEvent[];
  /** Counts moves and deals. */
  seq: number;
}

/** A refusal says no more than this, and only to whoever tried. */
export type BanluckError = 'game_over' | 'not_your_turn' | 'not_allowed';
export type BanluckResult = { ok: true; state: BanluckState } | { ok: false; error: BanluckError };

// --- What cards are worth ---

/** What a card counts at least: an ace one, a picture ten. */
export const countOf = (card: Card): number => Math.min(10, pips(card));
/** What an ace may count: the more cards there are, the less. Among four or five it is one. */
const ACE: Record<number, readonly number[]> = { 2: [11, 10], 3: [10, 1] };

/** The best total that is not over 21, or the lowest if every one is. */
export function totalOf(cards: readonly Card[]): number {
  const ace = ACE[cards.length] ?? [1];
  let totals = [0];
  for (const card of cards) {
    const counts = pips(card) === 1 ? ace : [countOf(card)];
    totals = totals.flatMap((sum) => counts.map((count) => sum + count));
  }
  const good = totals.filter((total) => total <= MOST);
  return good.length > 0 ? Math.max(...good) : Math.min(...totals);
}
const isOver = (cards: readonly Card[]): boolean => totalOf(cards) > MOST;

export function specialOf(cards: readonly Card[]): Special | null {
  const ranks = cards.map(pips);
  const all = (rank: number) => ranks.every((other) => other === rank);
  if (cards.length === 2 && all(1)) return 'banban';
  if (cards.length === 2 && ranks.includes(1) && ranks.some((rank) => rank >= 10)) return 'banluck';
  if (cards.length === 3 && all(7)) return 'sevens';
  return cards.length === MOST_CARDS && !isOver(cards) ? 'dragon' : null;
}
const handOf = (cards: readonly Card[]): Hand => ({ cards: [...cards], total: totalOf(cards), special: specialOf(cards) });

// --- The table ---

export function create(options: BanluckOptions, seats: number): BanluckState {
  const rounds = ROUNDS[seats];
  if (!rounds) throw new Error(`Ban Luck is for ${MIN_SEATS} to ${MAX_SEATS} players, not ${seats}`);
  const each = <T>(make: () => T): T[] => Array.from({ length: seats }, make);
  return {
    options,
    phase: 'deal',
    round: 1,
    rounds,
    banker: 0,
    bankerRan: false,
    done: false,
    points: each(() => 0),
    changes: each(() => 0),
    specials: each(() => 0),
    status: each(() => 'in'),
    answers: each(() => null),
    hands: each(() => []),
    open: each(() => false),
    pack: [],
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: BanluckState): boolean => state.phase === 'deal';
/** Every seat in turn, from the left of the banker on. The banker comes last. */
const around = ({ points, banker }: BanluckState): number[] => points.map((_, i) => (banker + 1 + i) % points.length);
/** Players whose hands are still to be settled. */
const playersLeft = (state: BanluckState): number[] => around(state).filter((seat) => seat !== state.banker && (state.status[seat] === 'in' || state.status[seat] === 'stood'));

/**
 * The seats the table is waiting for. About running everybody is asked, also those who cannot run: if it were only
 * those with 15, the wait itself would tell that somebody has it.
 */
export function waitingFor({ phase, answers, status, banker }: BanluckState): number[] {
  if (phase === 'run') return answers.flatMap((answer, seat) => (answer === null ? [seat] : []));
  if (phase === 'draw') return status.flatMap((at, seat) => (at === 'in' && seat !== banker ? [seat] : []));
  return phase === 'bank' ? [banker] : [];
}

/** What somebody may do now. */
export interface Choices {
  run: boolean;
  stay: boolean;
  draw: boolean;
  stand: boolean;
  /** Seats the banker may open. */
  open: number[];
}
const NOTHING: Choices = { run: false, stay: false, draw: false, stand: false, open: [] };

/** What this seat may do now, or null if the table is not waiting for it. */
export function choices(state: BanluckState, seat: number): Choices | null {
  if (!waitingFor(state).includes(seat)) return null;
  const { phase, banker, bankerRan } = state;
  const cards = state.hands[seat]!;
  const total = totalOf(cards);
  if (phase === 'run') return { ...NOTHING, run: total === RUNNER && !(seat === banker && bankerRan), stay: true };
  // Over 21 there is nothing left but to stand like everybody else.
  const draw = total <= MOST && cards.length < MOST_CARDS;
  const enough = total >= ENOUGH;
  return phase === 'draw' ? { ...NOTHING, draw, stand: enough } : { ...NOTHING, draw, open: enough ? playersLeft(state) : [] };
}
function allows(can: Choices, move: BanluckMove): boolean {
  if (move.t === 'open') return can.open.includes(move.seat);
  if (move.t === 'openAll') return can.open.length > 0;
  return can[move.t] === true;
}

/** Shuffles the pack and deals two cards each, for the next round or, if the banker ran, for the same one again. */
export function deal(state: BanluckState, nextByte: () => number, pack: Card[] = shuffledDeck(nextByte)): BanluckState {
  if (!needsDeal(state)) throw new Error('This round has been dealt already');
  const { options, round, banker, bankerRan, done, points, specials, seq } = state;
  const s: BanluckState = {
    ...create(options, points.length),
    phase: 'run',
    round: done ? round + 1 : round,
    banker: done ? (banker + 1) % points.length : banker,
    bankerRan: bankerRan && !done,
    points: [...points],
    specials: [...specials],
    pack: [...pack],
    seq: seq + 1,
  };
  const order = around(s);
  for (const seat of order) s.hands[seat] = s.pack.splice(0, 2);
  s.happened.push({ type: 'deal', round: s.round, banker: s.banker, order, each: 2 });
  return s;
}

// --- Cards and points change hands ---

/** Turns a hand up for everybody, unless it lies open already. */
function show(s: BanluckState, seat: number, by: number | null = null): void {
  if (s.open[seat]) return;
  s.open[seat] = true;
  s.happened.push({ type: 'show', seat, by, ...handOf(s.hands[seat]!) });
}

/** Says what a hand with a name is, also if its cards lay open before it had one. */
function showNamed(s: BanluckState, seat: number): void {
  if (s.open[seat]) s.happened.push({ type: 'show', seat, by: null, ...handOf(s.hands[seat]!) });
  else show(s, seat);
}

/** One more card, face down if the others are. Before a fifth, the first four are turned up. */
function takeCard(s: BanluckState, seat: number): void {
  const cards = s.hands[seat]!;
  if (cards.length === MOST_CARDS - 1) show(s, seat);
  const card = s.pack.shift()!;
  cards.push(card);
  s.happened.push({ type: 'draw', seat, held: cards.length, card: s.open[seat] ? card : null });
}

/** This player is done. With `times` above zero the banker pays that many times over, below zero the player does. */
function settle(s: BanluckState, seat: number, times: number, why: Why): void {
  s.status[seat] = 'settled';
  if (times === 0) {
    s.happened.push({ type: 'even', seat, why });
    return;
  }
  const from = times > 0 ? s.banker : seat;
  const to = times > 0 ? seat : s.banker;
  const points = HAND_POINTS * Math.abs(times);
  for (const tally of [s.points, s.changes]) {
    tally[from]! -= points;
    tally[to]! += points;
  }
  s.happened.push({ type: 'pay', from, to, points, times: Math.abs(times), why });
}

/** Everybody has played or been paid. All cards are turned up, so that all can see it was done by the rules. */
function endRound(s: BanluckState): void {
  show(s, s.banker);
  s.status[s.banker] = 'settled';
  s.specials = s.specials.map((had, seat) => had + (specialOf(s.hands[seat]!) ? 1 : 0));
  s.happened.push({ type: 'end', round: s.round, changes: [...s.changes] });
  s.pack = [];
  s.done = true;
  s.phase = s.round === s.rounds ? 'over' : 'deal';
  if (s.phase === 'over') s.happened.push({ type: 'over' });
}

// --- Running, and hands that are paid at once ---

/** Once the last answer is in, all of them come out together. If the banker runs, nobody learns who else would have. */
function whoRuns(s: BanluckState): void {
  if (s.answers.includes(null)) return;
  const runners = around(s).filter((seat) => s.answers[seat] === 'run');
  s.answers = s.answers.map(() => null);
  if (runners.includes(s.banker)) {
    runs(s, s.banker);
    s.happened.push({ type: 'void', round: s.round });
    s.bankerRan = true;
    s.phase = 'deal';
    return;
  }
  for (const seat of runners) runs(s, seat);
  payAtOnce(s);
}
/** Whoever runs shows that it is 15. */
function runs(s: BanluckState, seat: number): void {
  s.status[seat] = 'ran';
  s.happened.push({ type: 'run', seat });
  show(s, seat);
}

/** Two aces and ban luck are settled before anybody takes a card. If the banker has either, the round is over. */
function payAtOnce(s: BanluckState): void {
  const own = specialOf(s.hands[s.banker]!);
  const ownTimes = own ? TIMES[own] : 0;
  if (own) show(s, s.banker);
  for (const seat of playersLeft(s)) {
    const theirs = specialOf(s.hands[seat]!);
    const times = theirs ? TIMES[theirs] : 0;
    if (own || theirs) show(s, seat);
    if (theirs && times > ownTimes) settle(s, seat, times, theirs);
    else if (own) settle(s, seat, times === ownTimes ? 0 : -ownTimes, own);
  }
  if (playersLeft(s).length === 0) endRound(s);
  else s.phase = 'draw';
}

// --- The players' cards ---

/** Three sevens and five cards are settled at once. Going over 21 on fewer is for this player alone to know. */
function playerDraws(s: BanluckState, seat: number): void {
  takeCard(s, seat);
  const cards = s.hands[seat]!;
  const special = specialOf(cards);
  if (special) {
    showNamed(s, seat);
    settle(s, seat, TIMES[special], special);
  } else if (cards.length === MOST_CARDS) settle(s, seat, -FIVE_OVER, 'fiveOver');
  bankersTurn(s);
}
function playerStands(s: BanluckState, seat: number): void {
  s.status[seat] = 'stood';
  s.happened.push({ type: 'stand', seat });
  bankersTurn(s);
}
/** When no player is taking cards any more the banker is on, if there is anybody left to play against. */
function bankersTurn(s: BanluckState): void {
  if (waitingFor(s).length > 0) return;
  if (playersLeft(s).length > 0) s.phase = 'bank';
  else endRound(s);
}

// --- The banker's turn ---

/** The banker's own cards are turned up with the first hand they open. */
function openHand(s: BanluckState, seat: number): void {
  show(s, s.banker);
  show(s, seat, s.banker);
  const [theirs, own] = [seat, s.banker].map((of) => totalOf(s.hands[of]!)) as [number, number];
  if (theirs > MOST) settle(s, seat, -1, 'over');
  else settle(s, seat, Math.sign(theirs - own), theirs === own ? 'equal' : 'higher');
}

/** Three sevens, five cards or more than 21 end the banker's turn, and settle every hand that has not been opened. */
function bankerDraws(s: BanluckState): void {
  takeCard(s, s.banker);
  const cards = s.hands[s.banker]!;
  const special = specialOf(cards);
  if (!special && !isOver(cards)) return;
  const five = cards.length === MOST_CARDS;
  if (special) showNamed(s, s.banker);
  else show(s, s.banker);
  for (const seat of playersLeft(s)) {
    show(s, seat);
    if (special) settle(s, seat, -TIMES[special], special);
    // Whoever is over as well has kept a straight face for good reason: they pay nothing.
    else settle(s, seat, isOver(s.hands[seat]!) ? 0 : five ? FIVE_OVER : 1, five ? 'fiveOver' : 'over');
  }
  endRound(s);
}

// --- Moves ---

export function apply(state: BanluckState, seat: number, move: BanluckMove): BanluckResult {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  const can = choices(state, seat);
  if (!can) return { ok: false, error: 'not_your_turn' };
  if (!allows(can, move)) return { ok: false, error: 'not_allowed' };
  const s = structuredClone({ ...state, happened: [] });
  s.seq++;
  act(s, seat, move);
  return { ok: true, state: s };
}

function act(s: BanluckState, seat: number, move: BanluckMove): void {
  switch (move.t) {
    case 'run':
    case 'stay':
      s.answers[seat] = move.t;
      return whoRuns(s);
    case 'draw':
      return seat === s.banker ? bankerDraws(s) : playerDraws(s, seat);
    case 'stand':
      return playerStands(s, seat);
    case 'open':
    case 'openAll':
      for (const other of move.t === 'open' ? [move.seat] : playersLeft(s)) openHand(s, other);
      if (playersLeft(s).length === 0) endRound(s);
  }
}

/**
 * What is done for somebody whose time is up: 15 runs, as playing on with it mostly loses. Otherwise cards are taken
 * up to 16 and no further, and a banker then opens everybody.
 */
export function auto(state: BanluckState, seat: number): BanluckMove {
  const can = choices(state, seat)!;
  if (can.stay) return { t: can.run ? 'run' : 'stay' };
  if (can.open.length > 0) return { t: 'openAll' };
  return { t: can.stand ? 'stand' : 'draw' };
}

/** What one player may know: the table, their own cards, and those that lie open. */
export function view(state: BanluckState, yourSeat: number) {
  const { phase, round, rounds, banker, bankerRan, points, changes, specials, status, answers, hands, open } = state;
  return {
    yourSeat,
    phase,
    round,
    rounds,
    banker,
    bankerRan,
    points,
    changes,
    specials,
    status,
    counts: hands.map((cards) => cards.length),
    /** By seat, and null for cards that are face down. */
    open: hands.map((cards, seat) => (open[seat] ? handOf(cards) : null)),
    yours: handOf(hands[yourSeat]!),
    /** What you have said about running, until all have. The others do not know that you have said anything. */
    answer: answers[yourSeat]!,
    can: choices(state, yourSeat),
  };
}
export type BanluckView = ReturnType<typeof view>;

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, more hands with a name come first. */
export function result(state: BanluckState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, specials } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || specials[b]! - specials[a]!), points };
}
