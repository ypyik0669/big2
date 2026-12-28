/** What every 3D table has around it: the bar, the clock, what is called out, and how it ended. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { GameId } from '../../games/game.ts';
import type { RoomView, SeatView, TableResult, TableView } from '../../shared/protocol.ts';
import { catchBack } from '../back.ts';
import { GameHowTo } from '../components/GameHowTo.tsx';
import { ExitIcon, SlidersIcon } from '../components/Icons.tsx';
import { SettingsSheet } from '../components/SettingsSheet.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useDialog } from '../dialog.ts';
import { useLang } from '../lang.tsx';
import { dressOf, partyFor, type Dress } from '../looks.ts';
import { store } from '../net.ts';
import { usePrefs } from '../prefs-context.tsx';
import { sound } from '../sound.ts';
import { mayPutUpAfresh, NoPicture } from '../stage/afresh.ts';
import { playsAlone, shorten } from '../status.ts';
import { Stage } from '../stage/stage.ts';
import { useNoTapTooSoon } from '../too-soon.ts';
import { verifySeed } from '../verify.ts';
import { widthsFor } from './card-layout.ts';
import type { Looks } from './looks.ts';
import { Playback } from './playback.ts';

// --- The 3D table and the updates it shows ---

export interface Scene {
  readonly looks: Looks;
  /** Somebody has put something else on. */
  dress(): void;
  // Each scene knows what its own game sends.
  play(events: never[], view: never): Promise<void>;
  stand(view: never): void;
  dispose(): void;
  /** Something else has happened meanwhile. */
  hurry?(): void;
}
export interface Live<S extends Scene> {
  holder: RefObject<HTMLDivElement | null>;
  scene: RefObject<S | null>;
  stage: RefObject<Stage | null>;
  /** What the table on the screen shows. A moment behind what the server has said, while something moves. */
  shown: TableView | null;
  /** Nothing is on its way: what is shown is how things stand. */
  settled: boolean;
}
/** What everybody wears. When it is over the bots have left the room and the others sit elsewhere: it stays as it was until then. */
function useDress(table: TableView, room: RoomView | null, result: TableResult | null): Dress {
  const last = useRef<{ commit: string; dress: Dress } | null>(null);
  if (!result || last.current?.commit !== table.commit) {
    const seats = result?.seats ?? room?.seats ?? [];
    last.current = { commit: table.commit, dress: dressOf(seats, table.yourSeat, result ? null : (room?.hostSeat ?? null)) };
  }
  return last.current.dress;
}
/** Builds the scene, and lets it show one update after the other. */
export function useScene<S extends Scene>({ table, room, result }: { table: TableView; room: RoomView | null; result: TableResult | null }, make: (stage: Stage) => S): Live<S> {
  const { prefs } = usePrefs();
  const dress = useDress(table, room, result);
  const holder = useRef<HTMLDivElement>(null);
  const scene = useRef<S | null>(null);
  const stage = useRef<Stage | null>(null);
  const [shown, setShown] = useState<TableView | null>(null);
  const [gone, setGone] = useState(false);
  // Caught by `TableBoundary`, which says so and offers to load the page again.
  if (gone) throw new NoPicture('This phone has no picture left to give to the table');
  useEffect(() => {
    // A canvas of its own every time: a phone does not give one that has been let go of back.
    const canvas = document.createElement('canvas');
    canvas.className = 'play-canvas';
    holder.current!.prepend(canvas);
    const here = (stage.current = new Stage(canvas));
    let now: S;
    try {
      now = scene.current = make(here);
    } catch (error) {
      // A phone has only so many pictures like this one to give: none is left behind with nothing to show.
      here.dispose();
      canvas.remove();
      stage.current = null;
      throw error;
    }
    now.looks.others = prefs.effects;
    now.looks.winner = () => {
      const { tableResult } = store.getState();
      return tableResult && partyFor(tableResult.seats, tableResult.places);
    };
    // What is worn is rehearsed just below, where it is also done whenever somebody changes.
    now.looks.wear(dress);
    const playback = new Playback({
      play: async (next) => {
        setShown(null);
        await now.play(next.events as never[], next.view as never);
        setShown(next);
      },
      stand: (next) => {
        now.stand(next.view as never);
        setShown(next);
      },
      clock: setShown,
      report: (error) => console.error('The table could not be drawn', error),
    });
    playback.push(store.getState().table ?? table);
    const stop = store.onTable((next) => {
      if (playback.busy && next.events.length > 0) now.hurry?.();
      playback.push(next);
    });
    // Out of sight nothing moves. Coming back, the table is put as it is now.
    const see = () => {
      if (document.visibilityState === 'visible') {
        playback.catchUp();
        here.wake();
      }
    };
    document.addEventListener('visibilitychange', see);
    // The phone has taken the picture away for good. The whole table, with all that lies over it, is built anew (see
    // `tableKey`), which gets it another. If that has just been tried, the player is told and can load the page again.
    here.onGone = () => (mayPutUpAfresh() ? store.tablePictureLost() : setGone(true));
    here.start();
    const looking = import.meta.env.DEV || new URLSearchParams(location.search).has('look');
    const seen = window as { stage?: Stage; scene?: S };
    if (looking) Object.assign(seen, { stage: here, scene: now });
    return () => {
      document.removeEventListener('visibilitychange', see);
      stop();
      now.dispose();
      here.dispose();
      canvas.remove();
      scene.current = stage.current = null;
      // Whoever was looking at it would keep a closed table, and everything it was drawn with, for good.
      if (seen.stage === here) Object.assign(seen, { stage: undefined, scene: undefined });
    };
  }, []);
  const worn = JSON.stringify(dress);
  useEffect(() => {
    scene.current?.looks.wear(dress);
    void scene.current?.looks.prepare();
    scene.current?.dress();
  }, [worn]);
  useEffect(() => {
    if (scene.current) scene.current.looks.others = prefs.effects;
  }, [prefs.effects]);
  useEffect(() => scene.current?.looks.begin(), [table.commit]);
  return { holder, scene, stage, shown, settled: shown !== null && shown.seq === table.seq && shown.commit === table.commit };
}

/**
 * What matters on the table stays clear of the bar and of the buttons at the foot, however high they are.
 * Names that hang below the bar are marked with `data-head`; with "upright" they are in the way only on a phone held upright.
 */
export function usePad(stage: RefObject<Stage | null>, foot: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const area = foot.current!;
    const all = area.parentElement!;
    const bar = all.querySelector<HTMLElement>('.play-bar')!;
    const names = all.querySelector<HTMLElement>('[data-head]');
    const measure = () => {
      const fade = parseFloat(getComputedStyle(area).paddingTop);
      const over = parseFloat(getComputedStyle(bar).paddingBottom);
      const hang = names && (names.dataset.head !== 'upright' || all.clientHeight > all.clientWidth);
      const head = hang ? names.getBoundingClientRect().bottom - all.getBoundingClientRect().top : bar.offsetHeight - over;
      // At the sides, it leaves the middle of the table free.
      const aside = getComputedStyle(area).getPropertyValue('--aside').trim() === '1';
      stage.current?.setPad(head, aside ? 0 : area.offsetHeight - fade);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    for (const each of [area, bar, names]) if (each) watcher.observe(each);
    return () => watcher.disconnect();
  }, []);
}

// --- Who sits where ---

/** Puts everybody's name and what is said about them where the scene wants them, each as wide as there is room for. */
export function placeNames(at: readonly { name: { x: number; y: number }; tag: { x: number; y: number } }[], me: number, names: readonly (HTMLElement | null)[], tags: readonly (HTMLElement | null)[], width: number) {
  const widths = widthsFor(at.map(({ name }) => name), me, width);
  at.forEach(({ name, tag }, seat) => {
    for (const [element, { x, y }] of [[names[seat], name], [tags[seat], tag]] as const) if (element) element.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    names[seat]?.style.setProperty('--room', `${widths[seat]!.toFixed()}px`);
  });
}

/** Names of all seats. When it is over the bots have left the room, but not the result. */
export function useNames(room: RoomView | null, result: TableResult | null, me: number): (seat: number, room?: number) => string {
  const { t } = useLang();
  const seats: readonly SeatView[] = result?.seats ?? room?.seats ?? [];
  return (seat, space = 14) => {
    if (seat === me) return t('room.you');
    const view = seats[seat];
    if (view?.kind === 'bot') return t('room.bot', { n: view.botNo ?? 1 });
    return shorten(view?.name ?? t('room.seat', { n: seat + 1 }), space);
  };
}

// --- The clock ---

/** A fuse that burns down to the end of somebody's time. */
export function Fuse({ since, deadline, skew, mine }: { since: number | null; deadline: number | null; skew: number; mine: boolean }) {
  const { t } = useLang();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) return setLeft(null);
    const look = () => setLeft(Math.max(0, Math.ceil((deadline + skew - Date.now()) / 1000)));
    look();
    const timer = window.setInterval(look, 200);
    return () => window.clearInterval(timer);
  }, [deadline, skew]);
  useEffect(() => {
    if (mine && left !== null && left > 0 && left <= 5) sound.play('clock');
  }, [mine, left]);
  // The fuse is lit once, already burnt as far as the time that has gone, and from then on the browser's own clock burns
  // it. Worked out anew each time this is drawn, the time gone would count twice and the fuse burn at double speed.
  const lit = useMemo(() => (since === null ? 0 : since + skew - Date.now()), [since, deadline, skew]);
  if (deadline === null || since === null) return <div className="fuse" data-out="" aria-hidden="true" />;
  const total = Math.max(1, deadline - since);
  const style = { '--burn': `${total}ms`, '--from': `${lit}ms` } as CSSProperties;
  return (
    <div className="fuse" key={`${since}.${deadline}.${skew}`} style={style} data-low={mine && left !== null && left <= 5 ? '' : undefined} role="timer" aria-label={t('table.seconds', { n: left ?? 0 })}>
      <i />
      <b />
    </div>
  );
}

// --- What is called out ---

/**
 * A call over the table: "Pong!", and who said it. For those who listen it is said in a place that is always there,
 * because what arrives on the page with its words already in it is not read out.
 */
export function Shout({ call, title, who }: { call: { id: number; tone?: string | undefined } | null; title: string; who?: string | undefined }) {
  return (
    <>
      {call && (
        <div className="shout" key={call.id} data-tone={call.tone} aria-hidden="true">
          <strong>{title}</strong>
          {who && <span>{who}</span>}
        </div>
      )}
      <p className="unseen" role="status">
        {call && <span key={call.id}>{who ? `${title} ${who}` : title}</span>}
      </p>
    </>
  );
}

// --- The frame ---

/** Leaves the table for good, wherever its game stands. Once it is over, the result goes with it: there is nothing to play on. */
export function leaveTable() {
  const { tableResult, room } = store.getState();
  if (!tableResult) return store.send({ t: 'leaveRoom' });
  if (room) store.send({ t: 'leaveRoom', waiting: true });
  store.clearResult();
}

export function TableFrame({ game, where, chips, children }: { game: GameId; where: ReactNode; chips: number; children: ReactNode }) {
  const { t } = useLang();
  const [open, setOpen] = useState<'settings' | 'howto' | 'leave' | null>(null);
  // Going back closes what is open, or asks about leaving.
  // Once it is over there is no bot to play on and nothing left to pay: no warning is due.
  const askLeave = () => (store.getState().tableResult ? leaveTable() : setOpen('leave'));
  const onBack = useRef(() => {});
  // On the result, its own buttons say where to go.
  onBack.current = () => (open ? setOpen(null) : store.getState().tableResult ? undefined : setOpen('leave'));
  useEffect(() => catchBack(() => onBack.current()), []);
  const close = () => setOpen(null);
  return (
    <div className="play" data-game={game}>
      {children}
      <header className="play-bar">
        <div className="play-where">
          <strong>{t(`game.${game}.name`)}</strong>
          <span>{where}</span>
        </div>
        <span className="bar-chips" role="img" aria-label={t('lobby.chips', { n: chips })}>
          {chips}
        </span>
        <button type="button" className="icon-button icon-text" aria-label={t('howto.open')} onClick={() => setOpen('howto')}>
          ?
        </button>
        <button type="button" className="icon-button" aria-label={t('settings.open')} onClick={() => setOpen('settings')}>
          <SlidersIcon />
        </button>
        <button type="button" className="icon-button" aria-label={t('room.leave')} onClick={askLeave}>
          <ExitIcon />
        </button>
      </header>
      {open === 'settings' && <SettingsSheet game={game} onClose={close} />}
      {open === 'howto' && (
        <Sheet label={t('howto.open')} onClose={close}>
          <GameHowTo game={game} onClose={close} />
        </Sheet>
      )}
      {open === 'leave' && (
        <Sheet alert label={t('room.leave')} onClose={close}>
          <p>{t(playsAlone(store.getState().room) ? 'play.leaveAlone' : 'play.leaveWarn')}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-primary" onClick={close}>
              {t('table.leaveNo')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => leaveTable()}>
              {t('room.leave')}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

// --- The end ---

/** Who came where, and what comes next. */
export function EndSheet({ result, room, nameOf }: { result: TableResult; room: RoomView | null; nameOf: (seat: number) => string }) {
  const { t } = useLang();
  const [fair, setFair] = useState<boolean | null>(null);
  const { places, points, paid, pool, yourSeat, yourDelta, seed, commit } = result;
  const sheet = useDialog<HTMLDivElement>();
  useNoTapTooSoon();
  useEffect(() => {
    store.tableResultShown();
    let current = true;
    void verifySeed(seed, commit).then((ok) => current && setFair(ok));
    return () => {
      current = false;
    };
  }, [seed, commit]);

  const order = places.map((_, seat) => seat).sort((a, b) => places[a]! - places[b]! || a - b);
  const winners = order.filter((seat) => places[seat] === 0);
  const paidTo = order.filter((seat) => paid[seat]! > 0);
  // With only bots around there is nobody to wait for, so the next session is one tap away.
  const others = room?.seats.some((seat, index) => seat.kind === 'human' && index !== room.yourSeat) ?? false;
  const again = room !== null && !others && room.hostSeat === room.yourSeat;
  const and = t('play.and');
  // In the middle of a sentence: "goes to you and Mei", not "to You".
  const within = (seat: number) => (seat === yourSeat ? t('play.you') : nameOf(seat));
  return (
    <div className="play-end" ref={sheet} role="dialog" aria-modal="true" aria-label={t('play.over')}>
      <div className="play-end-card">
        <h1>{winners.includes(yourSeat) ? t('result.youWon') : t('result.winner', { name: winners.map((seat) => nameOf(seat)).join(and) })}</h1>
        <ol className="play-places" data-many={order.length > 5 ? '' : undefined} style={{ '--half': Math.ceil(order.length / 2) } as CSSProperties}>
          {order.map((seat) => (
            <li key={seat} data-you={seat === yourSeat ? '' : undefined}>
              <span className="play-place">{places[seat]! + 1}</span>
              <span className="seat-row-name">{nameOf(seat)}</span>
              <span className="play-points">{points[seat]}</span>
            </li>
          ))}
        </ol>
        <p>
          {paidTo.length > 0 && !paidTo.includes(winners[0]!) && `${t('play.botWon')} `}
          {paidTo.length > 0 && (paidTo.length === 1 && paidTo[0] === yourSeat ? t('result.poolYou', { n: pool }) : t('result.pool', { n: pool, name: paidTo.map(within).join(and) }))}
        </p>
        <p className="result-chips" data-up={yourDelta > 0 ? '' : undefined}>
          {yourDelta > 0 ? t('result.up', { n: yourDelta }) : yourDelta < 0 ? t('result.down', { n: -yourDelta }) : t('result.even')}
        </p>
        <p className="fine" data-bad={fair === false ? '' : undefined}>
          {fair === null ? t('result.dealChecking') : fair ? t('play.fair') : t('result.dealBad')}
        </p>
        <div className="play-end-actions">
          {room && (
            <button type="button" className="btn btn-quiet" onClick={() => leaveTable()}>
              {t('room.leave')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={() => (again ? store.send({ t: 'start' }) : store.clearResult())}>
            {t(again ? 'result.again' : room ? 'result.toTable' : 'result.toLobby')}
          </button>
        </div>
      </div>
    </div>
  );
}
