import { useState, type FormEvent, type ReactNode } from 'react';
import type { GameId } from '../../games/game.ts';
import { DAILY_CHIPS, ROOM_CODE_LENGTH, TABLE_FEE, type PlayerInfo, type WardrobeView } from '../../shared/protocol.ts';
import { GameFacts, HostSheet } from '../components/HostSheet.tsx';
import { LangSwitch } from '../components/LangSwitch.tsx';
import { MoveSheet } from '../components/MoveSheet.tsx';
import { MyTable } from '../components/MyTable.tsx';
import { cardsFrom } from '../game-options.ts';
import { lastGame } from '../last-game.ts';
import { art } from '../art.ts';
import { invitedTo } from '../invite.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { TRIAL } from '../trial.ts';

/** `wardrobe`: null at a server from before there were looks. `present`: something has become theirs. */
export function Lobby({ player, wardrobe, present, onShop }: { player: PlayerInfo; wardrobe: WardrobeView | null; present: ReactNode; onShop(): void }) {
  const { t } = useLang();
  const [hosting, setHosting] = useState<GameId | null>(null);
  const [moving, setMoving] = useState(false);
  // Still in the address: an invite that could not be taken up yet, because a game was going on perhaps.
  const [invited] = useState(() => invitedTo(location.search) ?? '');
  const [code, setCode] = useState(invited);
  // Looked up once: the cards must not change places while somebody is looking at them.
  const [cards] = useState(() => cardsFrom(lastGame()));

  const join = (event: FormEvent) => {
    event.preventDefault();
    store.send({ t: 'joinRoom', code });
  };

  return (
    <div className="page">
      <div className="tiles band" aria-hidden="true" />
      <div className="page-body lobby">
        {present}
        <div className="page-top">
          <h1 className="greeting">{t('lobby.hello', { name: player.name })}</h1>
          <LangSwitch />
        </div>
        <div className="chips-row">
          <p className="chips-line">{t('lobby.chips', { n: player.chips })}</p>
          {player.dailyAvailable ? (
            <button type="button" className="btn btn-quiet" onClick={() => store.send({ t: 'claimDaily' })}>
              {t('lobby.daily', { n: DAILY_CHIPS })}
            </button>
          ) : (
            <span className="fine">{t('lobby.dailyDone')}</span>
          )}
        </div>
        <form className="join-row" onSubmit={join}>
          <label className="field">
            <span className="field-label">{t('lobby.friend')}</span>
            <input
              className="input input-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              maxLength={ROOM_CODE_LENGTH}
              placeholder={t('lobby.codeHint')}
              aria-label={t('lobby.code')}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
            />
          </label>
          <button type="submit" className={`btn ${invited || code ? 'btn-primary' : 'btn-quiet'}`} disabled={code.length !== ROOM_CODE_LENGTH}>
            {t('lobby.joinButton')}
          </button>
        </form>
        {wardrobe && <MyTable wardrobe={wardrobe} onOpen={onShop} />}
        <section className="section stack">
          <h2 className="pick-title">{t('lobby.pick')}</h2>
          <ul className="posters">
            {cards.map(({ id }) => (
              <li key={id}>
                <button type="button" className="poster" data-game={id} onClick={() => setHosting(id)}>
                  <img src={art(`${id}.webp`)} alt="" width="600" height="600" decoding="async" />
                  <span className="poster-text">
                    <strong>{t(`game.${id}.name`)}</strong>
                    <GameFacts game={id} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <p className="fine">{t('lobby.fee', { n: TABLE_FEE })}</p>
        {wardrobe && !TRIAL && (
          <button type="button" className="btn btn-plain move-button" onClick={() => setMoving(true)}>
            {t('move.open')}
          </button>
        )}
      </div>
      {moving && <MoveSheet onClose={() => setMoving(false)} />}
      {hosting && <HostSheet game={hosting} onClose={() => setHosting(null)} />}
    </div>
  );
}
