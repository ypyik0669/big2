import { lazy, Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { keepAwake } from './awake.ts';
import { GotCard } from './components/GotCard.tsx';
import { renewIfOutdated } from './fresh.ts';
import { useLang } from './lang.tsx';
import { rememberGame } from './last-game.ts';
import { paidFor, store } from './net.ts';
import { tableKey } from './state.ts';
import { usePrefs } from './prefs-context.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Result } from './screens/Result.tsx';
import { Room } from './screens/Room.tsx';
import { Table } from './screens/Table.tsx';
import { Welcome } from './screens/Welcome.tsx';
import { sound } from './sound.ts';
import { TableBoundary } from './tables/TableBoundary.tsx';
import { useNoTapTooSoon } from './too-soon.ts';
import { motion, motionNeverAsks } from './motion.ts';
import { followView } from './view.ts';
import { armUnlock } from './voice.ts';

/** The 3D tables are large, and Big 2 does without them. */
const PlayTable = lazy(() => import('./tables/PlayTable.tsx'));
const Shop = lazy(() => import('./screens/Shop.tsx'));

const ERROR_SHOWN_MS = 4500;
/** Good news may be read at leisure. */
const NEWS_SHOWN_MS = 7000;

export function App() {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const { t } = useLang();
  const { prefs } = usePrefs();

  // A phone may stop the sound while the player is away, and not start it again without another tap.
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      setVisits((count) => count + 1);
      void renewIfOutdated();
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  // Sound, speech and motion sensors may only be switched on from inside a tap, click or key press.
  useEffect(
    () =>
      armUnlock(window, () => {
        // Devices that ask first are asked from the table, where it is clear what for.
        if (prefs.tilt && motionNeverAsks()) void motion.enable();
        return sound.unlock();
      }),
    [prefs.tilt, visits],
  );

  // Kept here and not at the table, which is drawn anew for every game.
  const [motionNoticed, setMotionNoticed] = useState(false);

  /** The player's own table is open, with this on it. Somebody who comes back from paying wants to see what they have. */
  const [shop, setShop] = useState<{ item: string | null } | null>(() => (paidFor ? { item: null } : null));
  const playing = state.room?.phase === 'playing';
  useEffect(() => {
    if (playing) setShop(null);
  }, [playing]);

  const [viewTop, setViewTop] = useState(0);
  useEffect(() => followView(setViewTop), []);

  const seated = state.room !== null && state.status !== 'replaced';
  useEffect(() => (seated ? keepAwake() : undefined), [seated]);
  const sitsAt = state.room?.game;
  useEffect(() => {
    if (sitsAt) rememberGame(sitsAt);
  }, [sitsAt]);

  useEffect(() => {
    if (!state.error) return;
    sound.play('deny');
    const timer = window.setTimeout(() => store.clearError(), ERROR_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [state.error]);

  useEffect(() => {
    if (!state.refilled) return;
    const timer = window.setTimeout(() => store.refilledSeen(), NEWS_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [state.refilled]);

  // Not in the middle of something: a present can wait until the player is back in the lobby or at their table.
  // Several are told one after the other, the first first.
  const gift = state.got[0];
  const present = state.wardrobe && gift && (
    <GotCard
      key={gift}
      id={gift}
      onLook={() => {
        setShop({ item: gift });
        store.gotSeen(gift);
      }}
      onLater={() => store.gotSeen(gift)}
    />
  );

  let screen;
  let place = 'message';
  if (state.status === 'replaced') {
    screen = (
      <div className="page page-centered">
        <p className="lead">{t('conn.replaced')}</p>
        <button type="button" className="btn btn-primary" onClick={() => store.resume()}>
          {t('conn.useHere')}
        </button>
      </div>
    );
  } else if (!state.ready) {
    screen = (
      <div className="page page-centered">
        <p className="lead">{t('conn.connecting')}</p>
      </div>
    );
  } else if (!state.player) {
    place = 'welcome';
    screen = <Welcome invite={state.invite} />;
  } else if (state.result) {
    place = 'result';
    screen = <Result result={state.result} room={state.room} />;
  } else if (state.table && (state.tableResult || state.room?.phase === 'playing')) {
    place = 'play';
    // Built anew for every game: people may sit elsewhere than in the one before, and be more or fewer.
    screen = (
      <TableBoundary key="play">
        <Suspense fallback={<p className="table-loading">{t('play.loading')}</p>}>
          <PlayTable key={tableKey(state)} room={state.room} table={state.table} result={state.tableResult} player={state.player} clockSkew={state.clockSkew} answer={state.answer} />
        </Suspense>
      </TableBoundary>
    );
  } else if (state.room?.phase === 'playing' && state.room.game === 'big2' && state.game) {
    place = 'table';
    screen = (
      <Table
        room={state.room}
        game={state.game}
        player={state.player}
        pending={state.pending}
        clockSkew={state.clockSkew}
        motionNoticed={motionNoticed}
        onMotionNoticed={() => setMotionNoticed(true)}
      />
    );
  } else if (shop && state.wardrobe) {
    place = 'shop';
    // A boundary of its own: one that failed over the shop must not stand in the way of a table.
    screen = (
      <TableBoundary key="shop">
        <Suspense fallback={<p className="table-loading">{t('play.loading')}</p>}>
          <Shop start={shop.item} wardrobe={state.wardrobe} onClose={() => setShop(null)} />
        </Suspense>
      </TableBoundary>
    );
  } else if (state.room) {
    place = 'room';
    screen = <Room room={state.room} wardrobe={state.wardrobe} present={present} onShop={() => setShop({ item: null })} />;
  } else if (state.invite) {
    screen = (
      <div className="page page-centered">
        <p className="lead">{t('room.joining', { code: state.invite })}</p>
      </div>
    );
  } else {
    place = 'lobby';
    screen = <Lobby player={state.player} wardrobe={state.wardrobe} present={present} onShop={() => setShop({ item: null })} />;
  }
  useLayoutEffect(() => {
    // Each screen starts at its top, not where the last one was scrolled to.
    window.scrollTo(0, 0);
  }, [place]);
  useNoTapTooSoon(place);

  return (
    <>
      {screen}
      <div className="toasts" style={{ translate: `0 ${viewTop}px` }} aria-live="assertive">
        {state.status === 'offline' && state.ready && <p className="toast">{t('conn.offline')}</p>}
        {state.refilled && state.player && (
          <p className="toast toast-good" onClick={() => store.refilledSeen()}>
            {t('lobby.refilled', { n: state.player.chips })}
          </p>
        )}
        {state.error && (
          <p className="toast toast-error" onClick={() => store.clearError()}>
            {t(`err.${state.error}`)}
          </p>
        )}
      </div>
    </>
  );
}
