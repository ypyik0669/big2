import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RoomView, WardrobeView } from '../../shared/protocol.ts';
import { GameHowTo, gameHowToSeen } from '../components/GameHowTo.tsx';
import { HowTo, howToSeen } from '../components/HowTo.tsx';
import { LangSwitch } from '../components/LangSwitch.tsx';
import { MyTable } from '../components/MyTable.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { GAME_CARDS, rulesLine } from '../game-options.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';

/** A host who only loads the page again is back before this. After it, the others need not wait for them. */
const HOST_AWAY_MS = 5000;

export function Room({ room, wardrobe, present, onShop }: { room: RoomView; wardrobe: WardrobeView | null; present: ReactNode; onShop(): void }) {
  const { t } = useLang();
  const [copied, setCopied] = useState<'no' | 'yes' | 'by-hand'>('no');
  const linkField = useRef<HTMLInputElement>(null);
  const link = `${location.origin}/?room=${room.code}`;
  const isHost = room.hostSeat === room.yourSeat;
  const host = room.seats[room.hostSeat];
  const hostName = host?.name ?? '';
  const bigTwo = room.game === 'big2';
  const gameName = t(`game.${room.game}.name`);
  // The 3D table is fetched while there is time.
  useEffect(() => {
    if (!bigTwo) void import('../tables/PlayTable.tsx').catch(() => {});
  }, [bigTwo]);

  // Where the number of players is open, eight empty seats would only look like nobody has come.
  const card = GAME_CARDS.find(({ id }) => id === room.game);
  const [few, many] = card?.people ?? [4, 4];
  const fillTo = card?.fillTo ?? 4;
  const seats = room.seats.map((seat, index) => ({ seat, index })).filter(({ seat }) => few === many || seat.kind !== 'empty');
  const free = room.seats.length - seats.length;

  const hostOffline = host?.connected === false;
  const [hostAway, setHostAway] = useState(false);
  useEffect(() => {
    if (!hostOffline) return setHostAway(false);
    const timer = window.setTimeout(() => setHostAway(true), HOST_AWAY_MS);
    return () => window.clearTimeout(timer);
  }, [hostOffline]);

  const copy = async () => {
    let done = false;
    try {
      await navigator.clipboard.writeText(link);
      done = true;
    } catch {
      // The clipboard API only exists on HTTPS pages. Fall back to selecting the link and copying that.
      const field = linkField.current;
      if (field) {
        field.focus();
        field.setSelectionRange(0, link.length);
        try {
          done = document.execCommand('copy');
        } catch {
          done = false;
        }
      }
    }
    setCopied(done ? 'yes' : 'by-hand');
    if (done) window.setTimeout(() => setCopied('no'), 2500);
  };
  // A phone has its own way of sending something to a friend. It exists only on HTTPS pages.
  const canShare = 'share' in navigator;
  const invite = async () => {
    if (canShare) {
      try {
        return await navigator.share({ text: t('room.inviteText', { game: gameName, code: room.code }), url: link });
      } catch (problem) {
        // Closing the sheet is a choice, not a failure.
        if ((problem as DOMException).name === 'AbortError') return;
      }
    }
    await copy();
  };

  // First time at a table: say how the hand works before the clock is running.
  const [howTo, setHowTo] = useState(() => !(bigTwo ? howToSeen() : gameHowToSeen(room.game)));

  return (
    <div className="page">
      <div className="tiles band" aria-hidden="true" />
      <div className="page-body">
        {present}
        <div className="room-top">
          <p className="over-title">
            <strong>{gameName}</strong> {t('room.round', { n: room.round })}
          </p>
          <h1 className="code-title" aria-label={t('room.title', { code: room.code })}>
            {room.code}
          </h1>
          <LangSwitch />
        </div>

        <ol className="seats">
          {seats.map(({ seat, index }) => (
            <li key={index} className="seat-row" data-empty={seat.kind === 'empty' ? '' : undefined}>
              <span className="seat-number">{index + 1}</span>
              <span className="seat-row-name">{seat.kind === 'empty' ? t('room.empty') : seat.name}</span>
              {index === room.yourSeat && <span className="tag">{t('room.you')}</span>}
              {index === room.hostSeat && <span className="tag">{t('room.host')}</span>}
              {seat.kind === 'human' && seat.connected === false && <span className="tag tag-warn">{t('room.offline')}</span>}
            </li>
          ))}
          {free > 0 && (
            <li className="seat-row" data-empty="">
              <span className="seat-row-name">{t('room.more', { n: free })}</span>
            </li>
          )}
        </ol>

        <div>
          {few === many && seats.some(({ seat }) => seat.kind === 'empty') && <p className="fine">{t('room.startHint')}</p>}
          {few !== many && seats.length < fillTo && <p className="fine">{t('room.fillTo', { n: fillTo })}</p>}
          <p className="fine">{rulesLine(t, room.game, room.options)}</p>
        </div>

        {wardrobe && <MyTable wardrobe={wardrobe} onOpen={onShop} />}

        <div className="section stack">
          <label className="field">
            <span className="field-label">{t('room.link')}</span>
            <input ref={linkField} className="input" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
          </label>
          {copied === 'by-hand' && <p className="field-note">{t('room.copyByHand')}</p>}
        </div>

        <div className="section stack">
          <p className="fine">{t('room.feeHeld', { n: room.fee })}</p>
          <button type="button" className="btn btn-plain" onClick={() => store.send({ t: 'leaveRoom', waiting: true })}>
            {t('room.leave')}
          </button>
        </div>
      </div>
      <div className="page-foot">
        <div>
          {!isHost && <p>{t(hostAway ? 'room.hostAway' : 'room.waitingHost', { name: hostName })}</p>}
          <button type="button" className="btn btn-quiet" onClick={() => void invite()}>
            {copied === 'yes' ? t('room.copied') : t(canShare ? 'room.invite' : 'room.share')}
          </button>
          {(isHost || hostAway) && (
            <button type="button" className="btn btn-primary" onClick={() => store.send({ t: 'start' })}>
              {t('room.start')}
            </button>
          )}
        </div>
      </div>
      {howTo && (
        <Sheet label={t('howto.open')} onClose={() => setHowTo(false)} lightDismiss={false}>
          {bigTwo ? <HowTo onClose={() => setHowTo(false)} /> : <GameHowTo game={room.game} onClose={() => setHowTo(false)} />}
        </Sheet>
      )}
    </div>
  );
}
