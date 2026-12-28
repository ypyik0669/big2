/**
 * How mahjong is played here: the Malaysian game for three, with fei, and the Singapore game for four.
 *
 * Pure rules. The server supplies the bytes that mix the tiles, tells the table when somebody's time is up, and shows
 * each player their own `view`. A session is a few hands; points count at this table only and always add up to zero.
 */
import { placesBy } from '../game.ts';
import { shuffled } from '../shuffle.ts';
import { bonusParts, LEAST, most, payments, score, valueOf, type After, type By, type Meld, type Score } from './score.ts';
import { groupOf, isBonus, isDragon, isSuited, isWind, FEI, kindOf, numberOf, rankOf, suitOf, tallyOf, tilesFor, type Kind, type RuleSet, type Tile } from './tiles.ts';

export interface MahjongOptions {
  rules: RuleSet;
  /** Hands in a session. */
  hands: number;
  /** On a discard everybody pays and whoever threw it pays double, or that player pays for all. */
  shooter: 'double' | 'all';
  /** 包: whoever feeds a big hand that everyone can see coming pays for all. */
  liability: boolean;
  /** What a hand has to be worth. */
  least: number;
  /** Time for a turn. */
  seconds?: number;
}
export const optionsFor = (rules: RuleSet): MahjongOptions => ({ rules, hands: 4, shooter: 'double', liability: true, least: LEAST[rules] });
export const SEATS: Record<RuleSet, number> = { my3: 3, sg4: 4 };
/** Tiles that stay in the wall. */
const RESERVE: Record<RuleSet, number> = { my3: 0, sg4: 15 };
/** With this many tiles left to draw or fewer, a tile nobody has seen yet is thrown at one's own risk. */
const LATE = { win: 5, kong: 7 };

export type MahjongMove =
  | { t: 'discard'; tile: Tile }
  | { t: 'win' }
  /** Four of one's own, the fourth for a set on the table, or three with the tile just thrown. */
  | { t: 'kong'; kind: Kind }
  | { t: 'pong' }
  | { t: 'chow'; low: Kind }
  /** Gives a fei up for a fan: it lies open like a flower, and another tile is drawn. */
  | { t: 'layFei' }
  /** Puts the real tile into this set on the table and takes its fei back. */
  | { t: 'swapFei'; meld: number }
  | { t: 'pass' };

/** What somebody may do now. */
export interface Choices {
  win: boolean;
  discard: Tile[];
  kong: Kind[];
  pong: boolean;
  /** The lowest tiles of the runs that could be made. */
  chow: Kind[];
  lay: boolean;
  swap: number[];
  pass: boolean;
}
const NOTHING: Choices = { win: false, discard: [], kong: [], pong: false, chow: [], lay: false, swap: [], pass: false };

export interface HandResult {
  hand: number;
  dealer: number;
  /** Null: the tiles ran out. */
  winner: number | null;
  by: By | null;
  feeder: number | null;
  /** Somebody who had to pay for everyone. */
  payer: number | null;
  score: Score | null;
  tile: Tile | null;
  /** What the win changed. Kongs and flowers were paid before. */
  changes: number[];
}

export type MahjongEvent =
  | { type: 'deal'; hand: number; dealer: number }
  | { type: 'bonus'; seat: number; tile: Tile }
  | { type: 'draw'; seat: number; from: 'front' | 'back' }
  | { type: 'discard'; seat: number; tile: Tile }
  | { type: 'meld'; seat: number; meld: Meld }
  | { type: 'swap'; seat: number; meld: number; tile: Tile }
  | { type: 'pay'; to: number; changes: number[]; why: string }
  | { type: 'end'; result: HandResult };

/** Why somebody may have to pay for all if this seat wins, and who. */
interface Debt {
  by: number;
  why: 'dragons' | 'winds' | 'flush' | 'limit';
}

export interface MahjongState {
  options: MahjongOptions;
  /** `deal`: the tiles have to be mixed for the next hand. `claim`: others may take the tile on offer. */
  phase: 'deal' | 'turn' | 'claim' | 'over';
  hand: number;
  dealer: number;
  points: number[];
  won: number[];
  /** Face down, next tile first; what replaces flowers and kongs comes from the end. Only the server may see it. */
  wall: Tile[];
  hands: Tile[][];
  melds: Meld[][];
  bonus: Tile[][];
  /** What was thrown and nobody took, in order. */
  pool: { seat: number; tile: Tile }[];
  /** How often each seat has thrown a tile. */
  thrown: number[];
  turn: number;
  /** The tile this turn began with. None after taking somebody else's. */
  drawn: Tile | null;
  after: After;
  /** Kongs made since the last tile was thrown. */
  kongs: number;
  lastDrawer: number;
  /** `rob`: it is not thrown but about to make a kong. */
  offer: { seat: number; tile: Tile; rob: boolean } | null;
  /** By seat, what each could do with the tile on offer, and what they answered. Nobody else may know. */
  claims: (Choices | null)[];
  answers: (MahjongMove | null)[];
  /** Tiles a seat has let go or thrown, and may not take before it has drawn again. */
  locked: Kind[][];
  debts: Debt[][];
  /** How the last hand ended. Null while one is being played. */
  last: HandResult | null;
  /** What the last move brought about, in order. */
  happened: MahjongEvent[];
  seq: number;
}

export type MahjongError = 'game_over' | 'not_your_turn' | 'not_allowed';
export type MahjongOutcome = { ok: true; state: MahjongState; events: MahjongEvent[] } | { ok: false; error: MahjongError };

export function create(options: MahjongOptions): MahjongState {
  const each = <T>(make: () => T): T[] => Array.from({ length: SEATS[options.rules] }, make);
  return {
    options,
    phase: 'deal',
    hand: 1,
    dealer: 0,
    points: each(() => 0),
    won: each(() => 0),
    wall: [],
    hands: each(() => []),
    melds: each(() => []),
    bonus: each(() => []),
    pool: [],
    thrown: each(() => 0),
    turn: 0,
    drawn: null,
    after: null,
    kongs: 0,
    lastDrawer: 0,
    offer: null,
    claims: each(() => null),
    answers: each(() => null),
    locked: each(() => []),
    debts: each(() => []),
    last: null,
    happened: [],
    seq: 0,
  };
}

export const needsDeal = (state: MahjongState): boolean => state.phase === 'deal';
export const windOf = (state: MahjongState, seat: number): number => ((seat - state.dealer + state.points.length) % state.points.length) + 1;
/** For three it is always east. For four it moves on when everybody has dealt. */
export const roundWindOf = ({ options, hand }: MahjongState): number => (options.rules === 'my3' ? 1 : (Math.floor((hand - 1) / 4) % 4) + 1);
/** Tiles that can still be drawn. */
export const leftOf = (state: MahjongState): number => Math.max(0, state.wall.length - RESERVE[state.options.rules]);
const nextOf = (state: MahjongState, seat: number): number => (seat + 1) % state.points.length;

// --- Dealing ---

/** Evenly one of `n`, however the bytes fall. */
function oneOf(n: number, nextByte: () => number): number {
  let byte = nextByte();
  while (byte >= 256 - (256 % n)) byte = nextByte();
  return byte % n;
}

/** Mixes the tiles and deals the next hand: thirteen in a row for each seat from the dealer on, then the dealer draws. */
export function deal(state: MahjongState, nextByte: () => number, wall: Tile[] = shuffled(tilesFor(state.options.rules), nextByte)): MahjongState {
  if (!needsDeal(state)) throw new Error('This hand has been dealt already');
  const { options, hand, points, won, seq } = state;
  const seats = points.length;
  const dealer = hand === 1 ? oneOf(seats, nextByte) : state.dealer;
  const s: MahjongState = { ...create(options), phase: 'turn', hand, dealer, points: [...points], won: [...won], wall: [...wall], seq: seq + 1, happened: [{ type: 'deal', hand, dealer }] };
  const order = Array.from({ length: seats }, (_, i) => (dealer + i) % seats);
  for (const seat of order) s.hands[seat] = s.wall.splice(0, 13);
  for (const seat of order) {
    const first = new Set(s.hands[seat]);
    for (;;) {
      const flowers = s.hands[seat]!.filter((tile) => isBonus(kindOf(tile)));
      if (flowers.length === 0) break;
      for (const tile of flowers) {
        drop(s.hands[seat]!, tile);
        layOpen(s, seat, tile, first);
        if (s.last) return s;
        s.hands[seat]!.push(s.wall.pop()!);
      }
    }
  }
  draw(s, dealer, 'front');
  if (options.rules === 'my3' && !s.last) {
    const lucky = order.find((seat) => tallyOf(s.hands[seat]!).fei === 4);
    if (lucky !== undefined) finish(s, lucky, 'draw', null, most('my3', 'fourFei'), null);
  }
  return s;
}

// --- Small things ---

function drop(from: Tile[], tile: Tile): void {
  from.splice(from.indexOf(tile), 1);
}
/** Takes one tile of this kind out of a hand. */
function pick(hand: Tile[], kind: Kind): Tile | undefined {
  const tile = hand.find((held) => kindOf(held) === kind);
  if (tile !== undefined) drop(hand, tile);
  return tile;
}
/** What the fei in a set stand for. */
function standIns({ type, kind, tiles }: Meld): Kind[] {
  if (!tiles.some((tile) => kindOf(tile) === FEI)) return [];
  return type === 'chow' ? [kind, kind + 1, kind + 2].filter((wanted) => !tiles.some((tile) => kindOf(tile) === wanted)) : [kind];
}
const threesOf = (melds: readonly Meld[]): Kind[] => melds.filter((meld) => meld.type !== 'chow').map((meld) => meld.kind);

/** Everyone else pays this seat, or one of them does for all. */
function pay(s: MahjongState, to: number, each: number, why: string, alone: number | null = null): void {
  const others = s.points.length - 1;
  const changes = s.points.map((_, seat) => (seat === to ? each * others : alone === null ? -each : seat === alone ? -each * others : 0));
  s.points = s.points.map((held, seat) => held + changes[seat]!);
  s.happened.push({ type: 'pay', to, changes, why });
}

/** The tile that goes with this one, for a seat with this number: cat and rat, rooster and centipede, flower and season. */
function partnerOf(kind: Kind, wind: number): Kind | null {
  if (kind >= 47) return null;
  if (kind >= 43) return kind % 2 ? kind + 1 : kind - 1;
  return numberOf(kind) === wind ? (kind < 39 ? kind + 4 : kind - 4) : null;
}

/** Lays a flower or the like beside the hand. For four, some are paid at once. `first`: the thirteen tiles that were dealt. */
function layOpen(s: MahjongState, seat: number, tile: Tile, first?: ReadonlySet<Tile>): void {
  const open = s.bonus[seat]!;
  open.push(tile);
  s.happened.push({ type: 'bonus', seat, tile });
  if (s.options.rules !== 'sg4') return;
  const kind = kindOf(tile);
  const partner = open.find((other) => kindOf(other) === partnerOf(kind, windOf(s, seat)));
  if (partner !== undefined) pay(s, seat, first?.has(tile) && first.has(partner) ? 4 : 2, groupOf(kind) === 'animal' ? 'animals' : 'flowers');
  if (open.filter((other) => groupOf(kindOf(other)) === groupOf(kind)).length === 4) pay(s, seat, 4, `all.${groupOf(kind)}`);
  if (groupOf(kind) === 'animal') return;
  // All eight flowers and seasons win. So do seven, as soon as the eighth lies open with somebody else: it is taken
  // from them, whether they showed it before the seventh or after.
  const flowers = s.bonus.map((shown) => shown.filter((other) => groupOf(kindOf(other)) !== 'animal').length);
  const [seven, one] = [flowers.indexOf(7), flowers.indexOf(1)];
  if (flowers[seat] === 8) finish(s, seat, 'draw', null, most('sg4', 'eightFlowers'), null);
  else if (seven >= 0 && one >= 0) finish(s, seven, 'discard', one, most('sg4', 'eightFlowers'), null);
}

// --- Drawing ---

/** Takes a tile for this seat, and another one from the back for every flower. Without one left, nobody has won. */
function draw(s: MahjongState, seat: number, from: 'front' | 'back', after: After = null): void {
  if (from === 'front') s.kongs = 0;
  s.phase = 'turn';
  s.turn = seat;
  s.offer = null;
  s.locked[seat] = [];
  for (;;) {
    if (leftOf(s) === 0) return end(s, null);
    const tile = from === 'front' ? s.wall.shift()! : s.wall.pop()!;
    s.lastDrawer = seat;
    s.happened.push({ type: 'draw', seat, from });
    if (!isBonus(kindOf(tile))) {
      s.hands[seat]!.push(tile);
      s.drawn = tile;
      s.after = after;
      return stuck(s);
    }
    layOpen(s, seat, tile);
    if (s.last) return;
    from = 'back';
    after ??= 'flower';
  }
}
/** Ends the hand if whoever is on has nothing to do: the last tile for four, or nothing left but fei. */
function stuck(s: MahjongState): void {
  const can = choices(s, s.turn)!;
  if (!can.win && !can.lay && can.discard.length === 0 && can.kong.length === 0) end(s, null);
}

// --- What a hand is worth here ---

/** What this seat would win with the tile it has drawn, or with somebody else's. */
export function worth(state: MahjongState, seat: number, by: By, tile: Tile | null): Score | null {
  if (tile === null) return null;
  const { options, dealer, melds, bonus, thrown, pool } = state;
  const { rules } = options;
  const untouched = melds.every((sets) => sets.length === 0) && bonus.every((open) => !open.some((other) => kindOf(other) === FEI));
  const nobodyThrew = thrown.every((times) => times === 0);
  let first: 'heaven' | 'earth' | null = null;
  if (untouched && by === 'draw' && seat === dealer && nobodyThrew) first = 'heaven';
  else if (untouched && rules === 'my3' && seat !== dealer && thrown[seat] === 0) first = 'earth';
  else if (untouched && rules === 'sg4' && by === 'discard' && pool.length === 1 && thrown[dealer] === 1) first = 'earth';
  return score({
    rules,
    hand: by === 'draw' ? state.hands[seat]! : [...state.hands[seat]!, tile],
    melds: melds[seat]!,
    bonus: bonus[seat]!,
    seatWind: windOf(state, seat),
    roundWind: roundWindOf(state),
    tile,
    by,
    after: by === 'draw' ? state.after : null,
    last: leftOf(state) === 0,
    first,
  });
}
const enough = (state: MahjongState, found: Score | null) => found !== null && found.value >= state.options.least;

/** What this seat may do now, or null if the table is not waiting for it. */
export function choices(state: MahjongState, seat: number): Choices | null {
  const { options, phase, turn, drawn, melds } = state;
  if (phase === 'claim') return state.answers[seat] ? null : state.claims[seat]!;
  if (phase !== 'turn' || seat !== turn) return null;
  const hand = state.hands[seat]!;
  const { counts, fei } = tallyOf(hand);
  const left = leftOf(state);
  const three = options.rules === 'my3';
  // For four, whoever takes the last tile does not throw one. A kong is still paid.
  const lastOne = !three && left === 0;
  const fours = counts.flatMap((held, kind) => (held === 4 ? [kind] : []));
  const added = melds[seat]!.filter((meld) => meld.type === 'pong' && standIns(meld).length === 0 && counts[meld.kind]! > 0).map((meld) => meld.kind);
  return {
    ...NOTHING,
    win: enough(state, worth(state, seat, 'draw', drawn)),
    discard: lastOne ? [] : hand.filter((tile) => kindOf(tile) !== FEI),
    kong: drawn !== null && (left > 0 || lastOne) ? [...fours, ...added] : [],
    lay: three && fei > 0 && left > 0,
    // Also in a turn that began with somebody else's tile: the real one may have been in the hand for a while.
    swap: melds[seat]!.flatMap((meld, i) => (standIns(meld).some((kind) => counts[kind]! > 0) ? [i] : [])),
    pass: lastOne,
  };
}

// --- Taking somebody else's tile ---

function claimsOf(s: MahjongState, seat: number): Choices | null {
  const { seat: from, tile, rob } = s.offer!;
  const kind = kindOf(tile);
  const { counts, fei } = tallyOf(s.hands[seat]!);
  const locked = s.locked[seat]!.includes(kind);
  const win = !locked && enough(s, worth(s, seat, rob ? 'rob' : 'discard', tile));
  // Once the wall is empty the last tile can be won with, but the game does not go on.
  const goesOn = !rob && leftOf(s) > 0;
  const pong = goesOn && !locked && counts[kind]! + fei >= 2;
  const kong = goesOn && counts[kind] === 3 ? [kind] : [];
  const lows: Kind[] = [];
  if (goesOn && seat === nextOf(s, from) && isSuited(kind))
    for (let low = kind - 2; low <= kind; low++) {
      if (low < 0 || suitOf(low) !== suitOf(kind) || rankOf(low) > 6) continue;
      const missing = [low, low + 1, low + 2].filter((other) => other !== kind && counts[other] === 0).length;
      if (missing <= Math.min(1, fei)) lows.push(low);
    }
  return win || pong || kong.length > 0 || lows.length > 0 ? { ...NOTHING, win, pong, kong, chow: lows, pass: true } : null;
}

/** Whose claim goes first: a win, then three or four real tiles, then three with a fei, then a run; and the next in turn before others. */
function rankOfClaim(s: MahjongState, seat: number, t: MahjongMove['t']): number {
  const { seat: from, tile } = s.offer!;
  const seats = s.points.length;
  const near = seats - ((seat - from + seats) % seats);
  if (t === 'win') return 300 + near;
  if (t === 'kong') return 200 + near;
  if (t === 'pong') return (tallyOf(s.hands[seat]!).counts[kindOf(tile)]! >= 2 ? 200 : 100) + near;
  return t === 'chow' ? near : -1;
}
const highest = (s: MahjongState, seat: number): number => {
  const can = s.claims[seat]!;
  return Math.max(...(['win', 'kong', 'pong', 'chow'] as const).filter((t) => (Array.isArray(can[t]) ? can[t].length > 0 : can[t])).map((t) => rankOfClaim(s, seat, t)));
};
/** The seats that have not answered and could still go before everyone who has. */
function undecided(s: MahjongState): number[] {
  const open = s.points.map((_, seat) => seat).filter((seat) => s.claims[seat]);
  const best = Math.max(-1, ...open.filter((seat) => s.answers[seat]).map((seat) => rankOfClaim(s, seat, s.answers[seat]!.t)));
  return open.filter((seat) => !s.answers[seat] && highest(s, seat) > best);
}
/** The seats the table is waiting for. With a tile on offer, this is not for players to know. */
export const waitingFor = (state: MahjongState): number[] => (state.phase === 'turn' ? [state.turn] : state.phase === 'claim' ? undecided(state) : []);

function offerTile(s: MahjongState, seat: number, tile: Tile, rob: boolean): void {
  s.phase = 'claim';
  s.offer = { seat, tile, rob };
  s.answers = s.points.map(() => null);
  s.claims = s.points.map((_, other) => {
    const can = other === seat ? null : claimsOf(s, other);
    return rob && !can?.win ? null : can;
  });
  decide(s);
}

/** Once nobody can go before the best claim any more, it is carried out. */
function decide(s: MahjongState): void {
  if (undecided(s).length > 0) return;
  const { seat: from, tile, rob } = s.offer!;
  const kind = kindOf(tile);
  let taker = -1;
  for (const [seat, answer] of s.answers.entries()) {
    if (!answer) continue;
    // For four, whoever could have won with this tile and did not may not win with the next one like it, whatever
    // they asked for instead. Nor may whoever let a tile for three of a kind go take the next one.
    const letGo = answer.t === 'pass' ? s.claims[seat]!.win || s.claims[seat]!.pong : answer.t !== 'win' && s.claims[seat]!.win;
    if (s.options.rules === 'sg4' && letGo) s.locked[seat]!.push(kind);
    if (answer.t !== 'pass' && (taker < 0 || rankOfClaim(s, seat, answer.t) > rankOfClaim(s, taker, s.answers[taker]!.t))) taker = seat;
  }
  const move = taker < 0 ? null : s.answers[taker]!;
  s.claims = s.points.map(() => null);
  s.answers = s.points.map(() => null);
  if (!move) return rob ? addToKong(s, from, tile) : draw(s, nextOf(s, from), 'front');
  if (move.t === 'win') {
    const by = rob ? 'rob' : 'discard';
    const found = worth(s, taker, by, tile)!;
    const payer = whoOwes(s, taker, by, from, found, tile);
    if (!rob) s.pool.pop();
    s.hands[taker]!.push(tile);
    return finish(s, taker, by, from, found, tile, payer);
  }
  s.pool.pop();
  take(s, taker, move, from, tile);
}

function take(s: MahjongState, seat: number, move: MahjongMove, from: number, tile: Tile): void {
  const hand = s.hands[seat]!;
  const kind = kindOf(tile);
  const wanted = move.t === 'chow' ? [move.low, move.low + 1, move.low + 2].filter((other) => other !== kind) : new Array<Kind>(move.t === 'kong' ? 3 : 2).fill(kind);
  const late = s.options.liability && s.options.rules === 'sg4' && leftOf(s) <= LATE.kong && isFresh(s, kind);
  const own = wanted.map((other) => pick(hand, other) ?? pick(hand, FEI)!);
  const meld: Meld = { type: move.t as Meld['type'], kind: move.t === 'chow' ? move.low : kind, tiles: [...own, tile], concealed: false, from };
  remember(s, seat, from, meld);
  s.melds[seat]!.push(meld);
  s.happened.push({ type: 'meld', seat, meld });
  s.phase = 'turn';
  s.turn = seat;
  s.offer = null;
  s.drawn = null;
  s.after = null;
  s.kongs = 0;
  s.locked[seat] = [];
  if (move.t === 'kong') {
    s.kongs = 1;
    if (s.options.rules === 'sg4') pay(s, seat, 2, 'kong', late ? from : null);
    // For three, only whoever threw it pays, for both.
    else pay(s, seat, 1, 'kong', from);
  }
  if (wonOnTheTable(s, seat, from)) return;
  if (move.t === 'kong') draw(s, seat, 'back', 'kong');
  else stuck(s);
}

// --- Kongs of one's own ---

function ownKong(s: MahjongState, seat: number, kind: Kind): void {
  const hand = s.hands[seat]!;
  const three = s.melds[seat]!.find((meld) => meld.type === 'pong' && meld.kind === kind);
  if (three) {
    const tile = pick(hand, kind)!;
    s.drawn = null;
    return offerTile(s, seat, tile, true);
  }
  const meld: Meld = { type: 'kong', kind, tiles: [0, 1, 2, 3].map(() => pick(hand, kind)!), concealed: true, from: null };
  s.melds[seat]!.push(meld);
  s.happened.push({ type: 'meld', seat, meld });
  kongMade(s, seat, s.options.rules === 'sg4' ? 4 : 2);
}
function addToKong(s: MahjongState, seat: number, tile: Tile): void {
  const meld = s.melds[seat]!.find((set) => set.type === 'pong' && set.kind === kindOf(tile))!;
  meld.type = 'kong';
  meld.tiles.push(tile);
  s.offer = null;
  s.happened.push({ type: 'meld', seat, meld });
  kongMade(s, seat, s.options.rules === 'sg4' ? 2 : 1);
}
function kongMade(s: MahjongState, seat: number, each: number): void {
  s.kongs++;
  pay(s, seat, each, 'kong');
  if (wonOnTheTable(s, seat, null)) return;
  draw(s, seat, 'back', s.kongs > 1 ? 'kongs' : 'kong');
}

/** For four, all three dragons or all four winds on the table win at once, whatever is in the hand. */
function wonOnTheTable(s: MahjongState, seat: number, from: number | null): boolean {
  if (s.options.rules !== 'sg4') return false;
  const threes = threesOf(s.melds[seat]!);
  const key = threes.filter(isDragon).length === 3 ? 'bigDragons' : threes.filter(isWind).length === 4 ? 'bigWinds' : null;
  if (!key) return false;
  const found = most('sg4', key);
  finish(s, seat, from === null ? 'draw' : 'discard', from, found, null, whoOwes(s, seat, from === null ? 'draw' : 'discard', from, found, null));
  return true;
}

// --- Who pays for all ---

/** No other tile like it lies open. */
const isFresh = (s: MahjongState, kind: Kind): boolean =>
  !s.pool.some(({ tile }) => kindOf(tile) === kind && tile !== s.offer?.tile) && !s.melds.flat().some((meld) => meld.tiles.some((tile) => kindOf(tile) === kind));

/** What everyone can see this seat has for certain. */
function shownBy(s: MahjongState, seat: number): number {
  const open = bonusParts(s.options.rules, s.bonus[seat]!, windOf(s, seat)).reduce((sum, part) => sum + part.value, 0);
  return threesOf(s.melds[seat]!).reduce((sum, kind) => sum + valueOf(kind, s.options.rules, windOf(s, seat), roundWindOf(s)), open);
}
/** Why feeding this seat a set of these would be asking for it. */
function dangerOf(s: MahjongState, seat: number, kind: Kind, asThree: boolean): Debt['why'] | null {
  const threes = threesOf(s.melds[seat]!);
  if (asThree && isDragon(kind) && threes.filter(isDragon).length === 2) return 'dragons';
  if (asThree && isWind(kind) && threes.filter(isWind).length === 3) return 'winds';
  if (s.options.rules !== 'sg4') return null;
  const value = asThree ? valueOf(kind, 'sg4', windOf(s, seat), roundWindOf(s)) : 0;
  const shown = shownBy(s, seat);
  if (value > 0 && shown < 5 && shown + value >= 5) return 'limit';
  const sets = s.melds[seat]!;
  return sets.length >= 3 && isSuited(kind) && sets.every((meld) => suitOf(meld.kind) === suitOf(kind)) ? 'flush' : null;
}
function remember(s: MahjongState, seat: number, from: number, meld: Meld): void {
  if (!s.options.liability) return;
  const why = dangerOf(s, seat, meld.kind, meld.type !== 'chow');
  if (why) s.debts[seat]!.push({ by: from, why });
}
/** Whoever fed this hand has to pay for all, if it has become what it looked like. Not when a third player's tile completes it. */
function whoOwes(s: MahjongState, seat: number, by: By, feeder: number | null, found: Score, tile: Tile | null): number | null {
  if (!s.options.liability) return null;
  const has = (key: string) => found.parts.some((part) => part.key === key);
  const became = { dragons: has('bigDragons'), winds: has('bigWinds'), flush: has('fullFlush'), limit: true };
  const debt = s.debts[seat]!.findLast(({ by: who, why }) => became[why] && (by === 'draw' || who === feeder));
  if (debt) return debt.by;
  if (by !== 'discard' || tile === null) return null;
  const kind = kindOf(tile);
  const why = dangerOf(s, seat, kind, found.parts.some((part) => part.key === 'pong' && part.kind === kind) || became.dragons || became.winds);
  if (why && became[why]) return feeder;
  return s.options.rules === 'sg4' && leftOf(s) <= LATE.win && isFresh(s, kind) ? feeder : null;
}
/** The tiles in this hand that could make their owner pay for all if somebody takes them. The table says so before they are thrown. */
export function riskyTiles(state: MahjongState, seat: number): Tile[] {
  if (!state.options.liability) return [];
  const { rules } = state.options;
  return state.hands[seat]!.filter((tile) => {
    const kind = kindOf(tile);
    if (kind === FEI) return false;
    if (state.points.some((_, other) => other !== seat && dangerOf(state, other, kind, true))) return true;
    return rules === 'sg4' && leftOf(state) <= LATE.kong && isFresh(state, kind);
  });
}

// --- The end of a hand ---

function finish(s: MahjongState, winner: number, by: By, feeder: number | null, found: Score, tile: Tile | null, payer: number | null = null): void {
  const changes = payments(s.options, { seats: s.points.length, winner, by, feeder, payer }, found);
  s.points = s.points.map((held, seat) => held + changes[seat]!);
  s.won[winner]!++;
  end(s, { hand: s.hand, dealer: s.dealer, winner, by, feeder, payer, score: found, tile, changes });
}
function end(s: MahjongState, won: HandResult | null): void {
  s.last = won ?? { hand: s.hand, dealer: s.dealer, winner: null, by: null, feeder: null, payer: null, score: null, tile: null, changes: s.points.map(() => 0) };
  s.happened.push({ type: 'end', result: s.last });
  s.offer = null;
  if (s.hand === s.options.hands) {
    s.phase = 'over';
    return;
  }
  s.phase = 'deal';
  s.hand++;
  s.dealer = s.options.rules === 'my3' ? (s.last.winner ?? s.lastDrawer) : nextOf(s, s.dealer);
}

// --- Moves ---

function allowed(can: Choices, move: MahjongMove): boolean {
  switch (move.t) {
    case 'discard':
      return can.discard.includes(move.tile);
    case 'kong':
      return can.kong.includes(move.kind);
    case 'chow':
      return can.chow.includes(move.low);
    case 'swapFei':
      return can.swap.includes(move.meld);
    case 'layFei':
      return can.lay;
    case 'win':
    case 'pong':
    case 'pass':
      return can[move.t];
    default:
      return false;
  }
}

export function apply(state: MahjongState, seat: number, move: MahjongMove): MahjongOutcome {
  if (state.phase === 'over') return { ok: false, error: 'game_over' };
  if (!waitingFor(state).includes(seat)) return { ok: false, error: 'not_your_turn' };
  if (!allowed(choices(state, seat)!, move)) return { ok: false, error: 'not_allowed' };
  const s = structuredClone({ ...state, happened: [] });
  s.seq++;
  if (s.phase === 'claim') {
    s.answers[seat] = move;
    decide(s);
  } else act(s, seat, move);
  return { ok: true, state: s, events: s.happened };
}

function act(s: MahjongState, seat: number, move: MahjongMove): void {
  const hand = s.hands[seat]!;
  switch (move.t) {
    case 'win': {
      const found = worth(s, seat, 'draw', s.drawn)!;
      return finish(s, seat, 'draw', null, found, s.drawn, whoOwes(s, seat, 'draw', null, found, s.drawn));
    }
    case 'kong':
      return ownKong(s, seat, move.kind);
    case 'layFei':
      layOpen(s, seat, pick(hand, FEI)!);
      return draw(s, seat, 'back', 'flower');
    case 'swapFei': {
      const meld = s.melds[seat]![move.meld]!;
      const real = pick(hand, standIns(meld)[0]!)!;
      const at = meld.tiles.findIndex((tile) => kindOf(tile) === FEI);
      const fei = meld.tiles[at]!;
      meld.tiles[at] = real;
      hand.push(fei);
      if (s.drawn === real) s.drawn = fei;
      s.happened.push({ type: 'swap', seat, meld: move.meld, tile: real });
      return;
    }
    case 'discard':
      drop(hand, move.tile);
      s.pool.push({ seat, tile: move.tile });
      s.thrown[seat]!++;
      s.drawn = null;
      s.after = null;
      s.kongs = 0;
      s.locked[seat] = s.options.rules === 'sg4' ? [kindOf(move.tile)] : [];
      s.happened.push({ type: 'discard', seat, tile: move.tile });
      return offerTile(s, seat, move.tile, false);
    case 'pass':
      return end(s, null);
  }
}

/** What is done for somebody whose time is up: a win is taken, a tile let go, and what was just drawn goes out again. */
export function auto(state: MahjongState, seat: number): MahjongMove {
  const can = choices(state, seat)!;
  if (can.win) return { t: 'win' };
  if (can.pass) return { t: 'pass' };
  if (can.discard.length === 0) return { t: 'layFei' };
  return { t: 'discard', tile: state.drawn !== null && can.discard.includes(state.drawn) ? state.drawn : can.discard.at(-1)! };
}

/** What one player may know: their own tiles, and what lies open. Between hands everything does. */
export function view(state: MahjongState, yourSeat: number) {
  const { options, phase, hand, dealer, points, melds, bonus, pool, turn, drawn, offer, last, seq } = state;
  const over = last !== null;
  return {
    options,
    phase,
    hand,
    dealer,
    roundWind: roundWindOf(state),
    points,
    melds,
    bonus,
    pool,
    left: leftOf(state),
    counts: state.hands.map((held) => held.length),
    turn: phase === 'turn' ? turn : null,
    offer,
    yourSeat,
    yourHand: state.hands[yourSeat]!,
    drawn: phase === 'turn' && turn === yourSeat ? drawn : null,
    can: choices(state, yourSeat),
    risky: phase === 'turn' && turn === yourSeat ? riskyTiles(state, yourSeat) : [],
    hands: over ? state.hands : null,
    last,
    seq,
  };
}

/** Once the session is over: the place of every seat, 0 for the winner. Of two with the same points, who won more hands comes first. */
export function result(state: MahjongState): { places: number[]; points: number[] } | null {
  if (state.phase !== 'over') return null;
  const { points, won } = state;
  return { places: placesBy(points.length, (a, b) => points[b]! - points[a]! || won[b]! - won[a]!), points };
}
