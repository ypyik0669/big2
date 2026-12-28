import { art } from '../art.ts';
import { useLang } from '../lang.tsx';

/** Something has become the player's by playing: here it is, and where to see it. */
export function GotCard({ id, onLook, onLater }: { id: string; onLook(): void; onLater(): void }) {
  const { t } = useLang();
  return (
    <div className="got-card" role="status">
      <span className="got-picture">
        <img src={art(`look-${id}.webp`)} alt="" />
      </span>
      <p>
        <strong>{t('got.one', { name: t(`item.${id}`) })}</strong>
        <span>{t(`item.${id}.line`)}</span>
      </p>
      <button type="button" className="btn btn-quiet" onClick={onLater}>
        {t('got.later')}
      </button>
      <button type="button" className="btn btn-primary" onClick={onLook}>
        {t('got.look')}
      </button>
    </div>
  );
}
