import { useEffect, useSyncExternalStore } from 'react';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { Sheet } from './Sheet.tsx';

/** A code with which another phone takes this player over. Every look at it makes a new one, and only the last counts. */
export function MoveSheet({ onClose }: { onClose(): void }) {
  const { t } = useLang();
  const { moveCode } = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => store.send({ t: 'moveOut' }), []);
  return (
    <Sheet label={t('move.open')} onClose={onClose}>
        <h2>{t('move.open')}</h2>
        <p className="move-code" aria-live="polite">
          {moveCode ?? ' '}
        </p>
        <p>{t('move.how')}</p>
        <p className="fine">{t('move.secret')}</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('move.close')}
          </button>
        </div>
    </Sheet>
  );
}
