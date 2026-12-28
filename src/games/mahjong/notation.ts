/** A short way to write tiles, for tests and for looking at a hand: `123d` dots, `55b` bamboos, `9c` characters, `EE S W N`, `R G H` dragons, `**` fei. */
import { FEI, type Kind, type Tile } from './tiles.ts';

const HONOURS = 'ESWNRGH';
const BONUS = ['fl1', 'fl2', 'fl3', 'fl4', 'se1', 'se2', 'se3', 'se4', 'cat', 'rat', 'rooster', 'centipede', 'face', 'face2', 'face3', 'face4'];

export function kinds(text: string): Kind[] {
  return text.split(/\s+/).filter(Boolean).flatMap((word) => {
    const bonus = BONUS.indexOf(word);
    if (bonus >= 0) return [35 + bonus];
    const suited = /^([1-9]+)([dbc])$/.exec(word);
    if (suited) return [...suited[1]!].map((n) => 'dbc'.indexOf(suited[2]!) * 9 + Number(n) - 1);
    return [...word].map((letter) => {
      if (letter === '*') return FEI;
      const honour = HONOURS.indexOf(letter);
      if (honour < 0) throw new Error(`Unknown tile: ${word}`);
      return 27 + honour;
    });
  });
}

/** Pieces of these kinds, a different one each time a kind comes again. `taken` are used up already. */
export function tiles(text: string, taken: Set<Tile> = new Set()): Tile[] {
  return kinds(text).map((kind) => {
    const all = kind >= 35 ? [140 + kind - 35] : [0, 1, 2, 3].map((copy) => kind * 4 + copy);
    const free = all.find((tile) => !taken.has(tile));
    if (free === undefined) throw new Error(`There are not that many ${label(kind)}`);
    taken.add(free);
    return free;
  });
}

export const label = (kind: Kind): string => (kind < 27 ? `${(kind % 9) + 1}${'dbc'[Math.floor(kind / 9)]}` : kind < 34 ? HONOURS[kind - 27]! : kind === FEI ? '*' : BONUS[kind - 35]!);
