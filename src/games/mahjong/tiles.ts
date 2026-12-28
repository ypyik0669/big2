/**
 * Mahjong tiles.
 *
 * A kind is what is printed on a tile:
 *   0–8 dots, 9–17 bamboos, 18–26 characters, 27–30 east south west north, 31–33 red, green and white dragon,
 *   34 fei (the joker of the Malaysian game), 35–38 flowers 1–4, 39–42 seasons 1–4,
 *   43 cat, 44 rat, 45 rooster, 46 centipede, 47–50 faces.
 *
 * A tile is one piece in the set, 0–155: four of each kind up to the fei, one of each after it.
 */
export type Kind = number;
export type Tile = number;
export type RuleSet = 'my3' | 'sg4';

export const FEI: Kind = 34;
export const EAST: Kind = 27;
export const NORTH: Kind = 30;
export const RED: Kind = 31;
export const WHITE: Kind = 33;
const FIRST_BONUS: Kind = 35;
const SINGLES = 140;

export const kindOf = (tile: Tile): Kind => (tile < SINGLES ? tile >> 2 : tile - SINGLES + FIRST_BONUS);
/** 0 dots, 1 bamboos, 2 characters, 3 honours. */
export const suitOf = (kind: Kind): number => (kind < 27 ? Math.floor(kind / 9) : 3);
/** 0–8 within a suit. */
export const rankOf = (kind: Kind): number => kind % 9;
export const isSuited = (kind: Kind): boolean => kind < 27;
export const isHonour = (kind: Kind): boolean => kind >= 27 && kind < FEI;
export const isWind = (kind: Kind): boolean => kind >= EAST && kind <= NORTH;
export const isDragon = (kind: Kind): boolean => kind >= RED && kind <= WHITE;
/** A 1 or a 9. */
export const isTerminal = (kind: Kind): boolean => isSuited(kind) && (rankOf(kind) === 0 || rankOf(kind) === 8);
/** Laid open at once and replaced: flowers, seasons, animals, faces. */
export const isBonus = (kind: Kind): boolean => kind >= FIRST_BONUS;

export type BonusGroup = 'flower' | 'season' | 'animal' | 'face';
export const groupOf = (kind: Kind): BonusGroup => (kind < 39 ? 'flower' : kind < 43 ? 'season' : kind < 47 ? 'animal' : 'face');
/** The seat a flower or season belongs to, 1 for east. 0 for animals and faces, which belong to whoever has them. */
export const numberOf = (kind: Kind): number => (kind < 43 ? ((kind - FIRST_BONUS) % 4) + 1 : 0);

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
/** Every piece of a set, in order. */
export function tilesFor(rules: RuleSet): Tile[] {
  if (rules === 'my3') return [...range(0, 36), ...range(EAST * 4, (FEI + 1) * 4), ...range(SINGLES, SINGLES + 16)];
  return [...range(0, FEI * 4), ...range(SINGLES, SINGLES + 12)];
}

/** How many of each ordinary kind there are among these, and how many fei. */
export function tallyOf(tiles: readonly Tile[]): { counts: number[]; fei: number } {
  const counts = new Array<number>(FEI).fill(0);
  let fei = 0;
  for (const tile of tiles) {
    const kind = kindOf(tile);
    if (kind === FEI) fei++;
    else if (kind < FEI) counts[kind]!++;
  }
  return { counts, fei };
}
