import type { CSSProperties } from 'react';
import { FEI, type Kind } from '../../games/mahjong/tiles.ts';

type Translate = (key: string, params?: Record<string, string | number>) => string;
/** What a tile is called, for those who listen instead of looking. */
export function tileName(t: Translate, kind: Kind): string {
  if (kind < 27) return t(`tile.${['dots', 'bamboos', 'characters'][Math.floor(kind / 9)]}`, { n: (kind % 9) + 1 });
  if (kind < 35) return t(`tile.${['east', 'south', 'west', 'north', 'red', 'green', 'white', 'fei'][kind - 27]}`);
  if (kind < 43) return t(`tile.${kind < 39 ? 'flower' : 'season'}`, { n: ((kind - 35) % 4) + 1 });
  return kind < 47 ? t(`tile.${['cat', 'rat', 'rooster', 'centipede'][kind - 43]}`) : t('tile.face');
}
export const isFei = (kind: Kind): boolean => kind === FEI;

/** One tile, flat, from the sheet that the 3D ones use too. `size` is its width in pixels. */
export function TileIcon({ kind, size, lit, label }: { kind: Kind; size: number; lit?: boolean; label?: string }) {
  const style = { '--w': `${size}px`, '--at': `${((kind % 10) / 9) * 100}% ${(Math.floor(kind / 10) / 5) * 100}%` } as CSSProperties;
  return <span className="tile-icon" style={style} data-lit={lit ? '' : undefined} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
