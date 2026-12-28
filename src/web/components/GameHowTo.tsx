import type { GameId } from '../../games/game.ts';
import { useLang } from '../lang.tsx';

const keyOf = (game: GameId) => `big2.howToSeen.${game}`;
export function gameHowToSeen(game: GameId): boolean {
  try {
    return localStorage.getItem(keyOf(game)) === '1';
  } catch {
    return false;
  }
}

/** Three things to know before the first game of its kind. */
export function GameHowTo({ game, onClose }: { game: GameId; onClose(): void }) {
  const { t } = useLang();
  const close = () => {
    try {
      localStorage.setItem(keyOf(game), '1');
    } catch {
      // Shown again next visit.
    }
    onClose();
  };
  return (
    <div className="howto">
      <h2 className="howto-title">{t(`howto.${game}.title`)}</h2>
      <ol className="howto-list">
        {[1, 2, 3].map((n) => (
          <li key={n}>
            <strong>{t(`howto.${game}.${n}`)}</strong>
            <span className="howto-more">{t(`howto.${game}.${n}More`)}</span>
          </li>
        ))}
      </ol>
      <div className="sheet-actions">
        <button type="button" className="btn btn-primary" onClick={close}>
          {t('howto.ok')}
        </button>
      </div>
    </div>
  );
}
