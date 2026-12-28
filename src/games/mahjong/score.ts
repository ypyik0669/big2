/**
 * What a finished hand is worth, and who pays for it.
 *
 * `my3` is the Malaysian game for three, counted in fan: 5 to win, 10 at most, every fan costs the same.
 * `sg4` is the Singapore game for four, counted in tai: 1 to win, 5 at most, and the price doubles with each.
 * Where families differ, the choices made here and their sources are in the rules notes under `docs/research_notes/`.
 */
import { away, readings, type Reading } from './shape.ts';
import { EAST, FEI, groupOf, isDragon, isHonour, isSuited, isTerminal, isWind, kindOf, NORTH, numberOf, rankOf, suitOf, tallyOf, tilesFor, type Kind, type RuleSet, type Tile } from './tiles.ts';

/** A set laid open on the table, or a kong declared from the hand. */
export interface Meld {
  type: 'chow' | 'pong' | 'kong';
  /** What it stands for: the lowest tile of a run. */
  kind: Kind;
  /** The pieces themselves, fei included. */
  tiles: Tile[];
  /** A kong of four tiles of one's own: nobody fed it, and it does not open the hand. */
  concealed: boolean;
  /** The seat whose discard completed it. */
  from: number | null;
}

export type By = 'draw' | 'discard' | 'rob';
/** What the winning tile replaced: a flower, a kong, or the second kong in a row. */
export type After = 'flower' | 'kong' | 'kongs' | null;

export interface Winning {
  rules: RuleSet;
  /** What is still in the hand, the winning tile included. */
  hand: Tile[];
  melds: Meld[];
  /** Laid open: flowers, seasons, animals, faces, and fei given up for a fan. */
  bonus: Tile[];
  /** 1 east, 2 south, 3 west, 4 north. */
  seatWind: number;
  roundWind: number;
  tile: Tile;
  by: By;
  after: After;
  /** It was the last tile of the wall, or thrown after that. */
  last: boolean;
  first: 'heaven' | 'earth' | null;
}

/** Everything a hand can be worth something for. */
export const PART_KEYS = [
  'heaven', 'earth', 'fourFei', 'bigWinds', 'bigDragons', 'allHonours', 'littleWinds', 'allTerminals', 'fourKongs', 'hiddenPongs', 'nineGates', 'twoKongs', 'orphans', 'eightFlowers', 'noBonus', 'lastTile', 'lastDiscard',
  'mixed', 'dots', 'fullFlush', 'halfFlush', 'allPongs', 'allChows', 'pinghu', 'ends', 'pong', 'littleDragons', 'fei', 'flower', 'season', 'animal', 'face', 'all.flower', 'all.season', 'all.animal', 'all.face', 'rob',
  'afterFlower', 'afterKong', 'hiddenDraw',
] as const;
export type PartKey = (typeof PART_KEYS)[number];
export interface Part {
  key: PartKey;
  value: number;
  /** The tile it is about, where there is one. */
  kind?: Kind;
}
export interface Score {
  value: number;
  /** As much as a hand can be worth. */
  limit: boolean;
  parts: Part[];
}

export const LIMIT: Record<RuleSet, number> = { my3: 10, sg4: 5 };
/** What a hand has to be worth to win with it. */
export const LEAST: Record<RuleSet, number> = { my3: 5, sg4: 1 };
const ordinary = (rules: RuleSet) => [...new Set(tilesFor(rules).map(kindOf))].filter((kind) => kind < FEI);
/** The kinds that sets are made of. */
export const IN_PLAY: Record<RuleSet, readonly Kind[]> = { my3: ordinary('my3'), sg4: ordinary('sg4') };

/** What three of these are worth by themselves. North belongs to nobody when three play, so there it counts for anyone. */
export function valueOf(kind: Kind, rules: RuleSet, seatWind: number, roundWind: number): number {
  if (isDragon(kind)) return 1;
  if (!isWind(kind)) return 0;
  const wind = kind - EAST + 1;
  return Number(wind === seatWind) + Number(wind === roundWind) + Number(rules === 'my3' && kind === NORTH);
}

/** What the tiles laid open beside the hand are worth. */
export function bonusParts(rules: RuleSet, bonus: readonly Tile[], seatWind: number): Part[] {
  const parts: Part[] = [];
  const groups = { flower: 0, season: 0, animal: 0, face: 0 };
  for (const kind of bonus.map(kindOf)) {
    if (kind === FEI) {
      parts.push({ key: 'fei', value: 1, kind });
      continue;
    }
    const [group, number] = [groupOf(kind), numberOf(kind)];
    groups[group]++;
    if (number === 0 || number === seatWind || (rules === 'my3' && number === 4)) parts.push({ key: group, value: 1, kind });
  }
  for (const group of ['flower', 'season', 'animal', 'face'] as const) if (groups[group] === 4) parts.push({ key: `all.${group}`, value: 1 });
  return parts;
}

/** Thirteen orphans: every 1, 9 and honour, and one of them twice. */
export const isOrphans = (counts: readonly number[]): boolean =>
  counts.every((held, kind) => (isTerminal(kind) || isHonour(kind) ? held >= 1 : held === 0)) && counts.reduce((a, b) => a + b, 0) === 14;
/** 1112345678999 of one suit and any other tile of it. */
const isNineGates = (counts: readonly number[]): boolean =>
  [0, 9, 18].some((first) => [3, 1, 1, 1, 1, 1, 1, 1, 3].every((held, rank) => counts[first + rank]! >= held));

/** Null if the hand is not complete. Whether it is worth enough to win is for the table to say. */
export function score(win: Winning): Score | null {
  const { rules, hand, melds } = win;
  const { counts, fei } = tallyOf(hand);
  const missing = 4 - melds.length;
  if (rules === 'sg4' && melds.length === 0 && isOrphans(counts)) return most(rules, 'orphans');
  if (away(counts, fei, missing) > 0) return null;

  const shown = new Set(melds.filter((meld) => meld.type !== 'chow').map((meld) => meld.kind));
  let best: { score: Score; sum: number } | null = null;
  for (const reading of readings(counts, fei, missing, IN_PLAY[rules])) {
    if (reading.sets.some((set) => set.type === 'pong' && shown.has(set.kind))) continue;
    const limit = limitOf(win, reading, counts, fei);
    const parts = limit ? [] : partsOf(win, reading, counts);
    const sum = limit ? Infinity : parts.reduce((all, part) => all + part.value, 0);
    if (best && sum <= best.sum) continue;
    best = { sum, score: limit ? most(rules, limit) : { value: Math.min(LIMIT[rules], sum), limit: sum >= LIMIT[rules], parts } };
  }
  return best?.score ?? null;
}
/** A hand worth the most there is, for one reason. */
export const most = (rules: RuleSet, key: PartKey): Score => ({ value: LIMIT[rules], limit: true, parts: [{ key, value: LIMIT[rules] }] });

const isRun = (set: { type: string }) => set.type === 'chow';

/** The reason why a hand is worth the most whatever else is in it, or null. */
function limitOf({ rules, melds, bonus, by, after, last, first }: Winning, { sets, pair }: Reading, counts: readonly number[], fei: number): PartKey | null {
  const all = [...melds, ...sets];
  const threes = all.filter((set) => !isRun(set)).map((set) => set.kind);
  const kinds = [...all.map((set) => set.kind), pair.kind];
  const winds = threes.filter(isWind).length;
  const three = rules === 'my3';

  if (first) return first;
  if (three && fei === 4) return 'fourFei';
  if (winds === 4) return 'bigWinds';
  if (threes.filter(isDragon).length === 3) return 'bigDragons';
  if (kinds.every(isHonour)) return 'allHonours';
  if (three && winds === 3 && isWind(pair.kind)) return 'littleWinds';
  if (!three && threes.length === 4 && kinds.every(isTerminal)) return 'allTerminals';
  if (melds.length === 4 && melds.every((meld) => meld.type === 'kong')) return 'fourKongs';
  if (by === 'draw' && fei === 0 && threes.length === 4 && melds.every((meld) => meld.concealed)) return 'hiddenPongs';
  if (melds.length === 0 && fei === 0 && isNineGates(counts)) return 'nineGates';
  if (by === 'draw' && after === 'kongs') return 'twoKongs';
  if (three && last) return by === 'draw' ? 'lastTile' : 'lastDiscard';
  if (three && bonus.length === 0) return 'noBonus';
  return null;
}

function partsOf(win: Winning, reading: Reading, counts: readonly number[]): Part[] {
  const { rules, melds, bonus, seatWind, roundWind, by, after, last } = win;
  const three = rules === 'my3';
  const all = [...melds, ...reading.sets];
  const threes = all.filter((set) => !isRun(set));
  const kinds = [...all.map((set) => set.kind), reading.pair.kind];
  const suits = new Set(kinds.map(suitOf));
  const worth = (kind: Kind) => valueOf(kind, rules, seatWind, roundWind);
  const parts: Part[] = [];
  const add = (key: PartKey, value: number, kind?: Kind) => void parts.push(kind === undefined ? { key, value } : { key, value, kind });

  if (three) add(suits.has(3) ? 'mixed' : 'dots', suits.has(3) ? 1 : 3);
  else if (suits.size === 1) add('fullFlush', 4);
  else if (suits.size === 2 && suits.has(3)) add('halfFlush', 2);

  if (threes.length === 4) add('allPongs', 2);
  else if (threes.length === 0 && three && !suits.has(3)) add('allChows', 1);
  else if (threes.length === 0 && !three && isPingHu(win, reading, counts)) add('pinghu', bonus.length === 0 ? 4 : 1);
  if (threes.length === 4 && kinds.every((kind) => !isSuited(kind) || isTerminal(kind))) add('ends', three ? 1 : 2);

  for (const { kind } of threes) if (worth(kind) > 0) add('pong', worth(kind), kind);
  if (isDragon(reading.pair.kind) && threes.filter((set) => isDragon(set.kind)).length === 2) add('littleDragons', 1);
  if (!three && isWind(reading.pair.kind) && threes.filter((set) => isWind(set.kind)).length === 3) add('littleWinds', 2);

  parts.push(...bonusParts(rules, bonus, seatWind));
  if (by === 'rob') add('rob', 1);
  if (by === 'draw' && after) add(after === 'flower' ? 'afterFlower' : 'afterKong', 1);
  if (!three && by === 'draw') {
    if (last && !after) add('lastTile', 1);
    if (melds.every((meld) => meld.concealed)) add('hiddenDraw', 1);
  }
  return parts;
}

/**
 * Ping hu, for a hand of runs only: the pair is worth nothing. With a tile of one's own any wait will do, except for
 * the last single tile of a hand that lies open altogether. Somebody else's tile has to be the end of a run that the
 * tile at its other end would have completed as well: not its middle, and not the 3 of 1 2 3 or the 7 of 7 8 9. Or it
 * makes the pair where another tile would have completed a hand of runs too, as with 4 5 6 7. That another tile would
 * have made a hand with three alike in it does not count.
 */
function isPingHu({ rules, melds, seatWind, roundWind, by, tile }: Winning, { sets, pair }: Reading, counts: readonly number[]): boolean {
  const plain = (kind: Kind) => valueOf(kind, rules, seatWind, roundWind) === 0;
  if (!plain(pair.kind)) return false;
  if (by === 'draw') return melds.length < 4;
  const kind = kindOf(tile);
  if (sets.some((run) => (run.kind === kind && rankOf(kind) < 6) || (run.kind + 2 === kind && rankOf(run.kind) > 0))) return true;
  if (pair.kind !== kind) return false;
  const others = IN_PLAY[rules].filter((other) => other !== kind);
  const withOne = (other: Kind) => counts.map((held, at) => held + Number(at === other) - Number(at === kind));
  return others.some((other) => readings(withOne(other), 0, 4 - melds.length, IN_PLAY[rules]).some((way) => way.sets.every(isRun) && plain(way.pair.kind)));
}

export interface Settlement {
  seats: number;
  winner: number;
  by: By;
  /** Whose tile it was. */
  feeder: number | null;
  /** Somebody who has to pay for everyone. */
  payer: number | null;
}

/** What the hand changes for each seat. */
export function payments({ rules, shooter }: { rules: RuleSet; shooter: 'double' | 'all' }, { seats, winner, by, feeder, payer }: Settlement, { value, parts }: Score): number[] {
  const unit = rules === 'my3' ? value : 2 ** (value - 1);
  const asDrawn = by === 'draw' || parts[0]?.key === 'orphans';
  const changes = Array.from({ length: seats }, (_, seat) => (seat === winner ? 0 : -unit * (asDrawn || seat === feeder ? 2 : 1)));
  const total = -changes.reduce((a, b) => a + b, 0);
  const alone = payer ?? (shooter === 'all' && by !== 'draw' ? feeder : null);
  if (alone !== null) for (let seat = 0; seat < seats; seat++) changes[seat] = seat === alone ? -total : 0;
  changes[winner] = total;
  // Not minus nothing.
  return changes.map((change) => change || 0);
}
