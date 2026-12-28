import type { WardrobeView } from '../../shared/protocol.ts';
import { art } from '../art.ts';
import { useLang } from '../lang.tsx';

/** The way to the player's own table, with a corner of it to be seen already: their cloth, and on it two of their cards. */
export function MyTable({ wardrobe: { worn }, onOpen }: { wardrobe: WardrobeView; onOpen(): void }) {
  const { t } = useLang();
  return (
    <button type="button" className="my-table" onClick={onOpen}>
      <span className="look-picture" style={{ backgroundImage: `url(${art(`look-${worn.cloth}.webp`)})` }} aria-hidden="true">
        <img src={art(`look-${worn.back}.webp`)} alt="" />
        <img src={art(`look-${worn.back}.webp`)} alt="" />
      </span>
      <span className="my-table-text">
        <strong>{t('shop.open')}</strong>
        <span>{t('shop.openMore')}</span>
      </span>
    </button>
  );
}
