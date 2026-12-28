import { useState, type FormEvent } from 'react';
import type { GameId } from '../../games/game.ts';
import { GAME_CARDS, optionRows, optionsOf, rulesLine, usualOf } from '../game-options.ts';
import { art } from '../art.ts';
import { useDialog } from '../dialog.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { Segmented } from './Segmented.tsx';

/** How many can play, and for about how long. */
export function GameFacts({ game }: { game: GameId }) {
  const { t } = useLang();
  const card = GAME_CARDS.find(({ id }) => id === game);
  if (!card) return null;
  const [min, max] = card.people;
  return (
    <span className="game-facts">
      <span>{min === max ? t('game.peopleOne', { n: min }) : t('game.people', { min, max })}</span>
      <span>{t('game.minutes', { n: card.minutes })}</span>
    </span>
  );
}

/** Opens a table for one game: as it is usually played, or with the host's own rules. */
export function HostSheet({ game, onClose }: { game: GameId; onClose(): void }) {
  const { t } = useLang();
  const [chosen, setChosen] = useState(() => usualOf(game));
  const name = t(`game.${game}.name`);
  const sheet = useDialog<HTMLFormElement>(onClose);
  const host = (event: FormEvent) => {
    event.preventDefault();
    store.send({ t: 'createRoom', game, options: optionsOf(game, chosen) });
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet host-sheet" ref={sheet} role="dialog" aria-modal="true" aria-label={name} onClick={(event) => event.stopPropagation()} onSubmit={host}>
        <div className="host-head">
          <img src={art(`${game}.webp`)} alt="" width="96" height="96" />
          <div>
            <h2 className="host-title">{name}</h2>
            <p>{t(`game.${game}.line`)}</p>
            <p className="fine">
              <GameFacts game={game} />
            </p>
          </div>
        </div>
        {optionRows(game).length > 0 && (
        <details className="rules">
          <summary>
            <span>{rulesLine(t, game, optionsOf(game, chosen))}</span>
            <span className="rules-change">{t('lobby.rules')}</span>
          </summary>
          <div className="stack">
            {optionRows(game).map((row) => (
              <Segmented
                key={row.key}
                label={t(`opt.${row.key}`)}
                value={String(chosen[row.key])}
                options={row.choices.map(({ value, text, n }) => ({ value: String(value), label: t(text, n === undefined ? {} : { n }) }))}
                onChange={(picked) => setChosen({ ...chosen, [row.key]: row.choices.find(({ value }) => String(value) === picked)!.value })}
              />
            ))}
          </div>
        </details>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            {t('lobby.cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {t('lobby.hostButton')}
          </button>
        </div>
      </form>
    </div>
  );
}
