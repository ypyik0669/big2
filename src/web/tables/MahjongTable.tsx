import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { shownFan, waitsOf, type Wait } from '../../games/mahjong/hints.ts';
import type { MahjongView } from '../../games/mahjong/index.ts';
import type { HandResult, MahjongMove } from '../../games/mahjong/mahjong.ts';
import type { Part } from '../../games/mahjong/score.ts';
import { FEI, kindOf, type Kind, type Tile } from '../../games/mahjong/tiles.ts';
import type { TableResult } from '../../shared/protocol.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { usePrefs } from '../prefs-context.tsx';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { sfx } from '../stage/sfx.ts';
import { gone, hold, useFingers, type Finger } from './finger.ts';
import { placeOf } from './mahjong-layout.ts';
import { inOrder, MahjongScene, type MahjongHud } from './mahjong-scene.ts';
import { useNoTapTooSoon } from '../too-soon.ts';
import { useDialog } from '../dialog.ts';
import { EndSheet, Fuse, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';
import { TileIcon, tileName } from './tile-icon.tsx';

/** Pulled up this far, a tile is thrown when the finger lets go. In pixels. */
const THROW_PX = 38;
const TAP_PX = 9;
/** No celebration takes longer. */
const PARTY_MOST_MS = 5000;

export function MahjongTable({ room, table, result, player, clockSkew, answer }: PlayProps) {
  const { t } = useLang();
  const { prefs } = usePrefs();
  const latest = table.view as MahjongView;
  const me = table.yourSeat;
  const { rules } = latest.options;
  const nameOf = useNames(room, result, me);
  const [hud, setHud] = useState<MahjongHud>({
    hand: latest.hand, dealer: latest.dealer, points: latest.points, left: latest.left, tiles: [], drawn: null, feeling: false, lifted: null, melds: latest.melds, bonus: latest.bonus, turn: null, call: null, paid: null, ended: null,
  });
  const panel = useRef<HTMLElement>(null);
  const seats = latest.points.length;

  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new MahjongScene(stage, latest, (change) => setHud((now) => ({ ...now, ...change })));
    stage.onView.add(() => placeTiles());
    return made;
  });
  usePad(stage, panel);
  useEffect(() => {
    if (scene.current) scene.current.feels = prefs.feel;
  }, [prefs.feel]);

  // --- The tiles of the hand are buttons, laid over their pictures ---
  const buttons = useRef(new Map<Tile, HTMLButtonElement>());
  const placeTiles = () => {
    for (const { tile, x, y, w, h } of scene.current?.rects() ?? []) {
      const button = buttons.current.get(tile);
      if (button) Object.assign(button.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px` });
    }
  };
  useLayoutEffect(placeTiles);

  // --- What may be done ---
  const view = (shown?.view as MahjongView | undefined) ?? latest;
  const asked = settled && table.ask !== null && !answer && !result;
  const can = asked ? view.can : null;
  const claiming = view.phase === 'claim';
  const myTurn = asked && !claiming;
  useEffect(() => {
    if (asked) sound.play('turn');
  }, [asked, table.ask]);
  const waiting = useRef<number | null>(null);
  useEffect(() => {
    if (answer) waiting.current = answer.ask;
    else if (waiting.current !== null) {
      if (table.ask === waiting.current) scene.current?.takeBack();
      waiting.current = null;
    }
  }, [answer, table.ask]);
  useEffect(() => pressOnLift(panel.current!, 'button'), []);

  /** Two or more ways to take a tile: the player says which. */
  const [choosing, setChoosing] = useState<'chow' | 'kong' | 'swap' | null>(null);
  useEffect(() => setChoosing(null), [table.ask]);

  // The tiles somebody else's could be taken with are lit.
  const offered = view.offer ? kindOf(view.offer.tile) : null;
  useEffect(() => {
    if (!can || !claiming || offered === null) return;
    const lit = new Set<Tile>();
    const same = view.yourHand.filter((tile) => kindOf(tile) === offered);
    if (can.pong || can.kong.length > 0) same.slice(0, can.kong.length > 0 ? 3 : 2).forEach((tile) => lit.add(tile));
    for (const low of can.chow) for (const kind of [low, low + 1, low + 2]) if (kind !== offered) view.yourHand.filter((tile) => kindOf(tile) === kind).slice(0, 1).forEach((tile) => lit.add(tile));
    if (rules === 'my3' && lit.size < 2) view.yourHand.filter((tile) => kindOf(tile) === FEI).slice(0, 1).forEach((tile) => lit.add(tile));
    scene.current?.light([...lit]);
  }, [can, claiming, offered]);

  const send = (move: MahjongMove) => {
    scene.current?.light([]);
    store.answer(move);
  };
  const throwTile = (tile: Tile) => {
    void scene.current?.throw(tile);
    store.answer({ t: 'discard', tile } satisfies MahjongMove);
  };

  // --- Fingers on tiles ---
  const drag = useRef<{ id: number; tile: Tile; on: Element; x: number; y: number; at: number; was: boolean; moved: boolean } | null>(null);
  // The clock may have thrown the tile while a finger was still on it. Then nobody says that the finger has left.
  useEffect(() => {
    const now = drag.current;
    if (now && !hud.tiles.includes(now.tile) && hud.drawn !== now.tile) drag.current = null;
  }, [hud.tiles, hud.drawn]);
  const down = (event: PointerEvent, tile: Tile) => {
    if (event.isPrimary && drag.current) lift(gone(drag.current.id));
    if (drag.current) return;
    hold(event.currentTarget, event.pointerId);
    drag.current = { id: event.pointerId, tile, on: event.currentTarget, x: event.clientX, y: event.clientY, at: event.timeStamp, was: hud.lifted === tile, moved: false };
    if (hud.feeling && tile === hud.drawn) return feel(event, event.currentTarget);
    // Touching another tile means the new one is not going to be felt.
    if (hud.feeling) void scene.current?.turnOver();
    scene.current?.hold(tile);
  };
  const feel = (event: { clientX: number; clientY: number }, on: Element) => {
    const box = on.getBoundingClientRect();
    scene.current?.rub((event.clientX - box.x) / box.width, (event.clientY - box.y) / box.height);
  };
  const mayThrow = (tile: Tile) => Boolean(myTurn && can?.discard.includes(tile));
  /** A tile that could make its owner pay for everybody is thrown only when they have read that. */
  const warned = useRef<Tile | null>(null);
  const move = (event: Finger) => {
    const now = drag.current;
    if (!now || event.pointerId !== now.id) return;
    const up = now.y - event.clientY;
    if (Math.hypot(event.clientX - now.x, up) > TAP_PX) now.moved = true;
    if (hud.feeling && now.tile === hud.drawn) return feel(event, now.on);
    if (now.moved && mayThrow(now.tile)) scene.current?.hold(now.tile, Math.max(0, up) / 17);
  };
  const lift = (event: Finger) => {
    const now = drag.current;
    if (!now || event.pointerId !== now.id) return;
    drag.current = null;
    // A finger that was called off, or left without a word, has not been pushed anywhere.
    const up = event.type === 'pointerup' ? now.y - event.clientY : 0;
    if (hud.feeling && now.tile === hud.drawn) {
      scene.current?.letGo();
      if (event.type === 'pointerup' && (up > THROW_PX || (!now.moved && event.timeStamp - now.at < 350))) void scene.current?.turnOver();
      return;
    }
    const flicked = up > THROW_PX;
    const again = now.was && !now.moved;
    if (event.type === 'pointerup' && (flicked || again) && mayThrow(now.tile)) {
      const risky = view.risky.includes(now.tile);
      if (!risky || warned.current === now.tile) {
        warned.current = null;
        return throwTile(now.tile);
      }
      warned.current = now.tile;
      sound.play('deny');
    }
    if (!flicked && again && !mayThrow(now.tile)) return scene.current?.hold(null);
    scene.current?.hold(now.tile);
  };
  useFingers(move, lift);

  // --- What this hand waits for ---
  const lifted = hud.lifted;
  const holding = view.yourHand.length % 3 === 2;
  const waits = useMemo((): Wait[] => {
    if (view.phase === 'deal' || view.phase === 'over') return [];
    if (!holding) return waitsOf(view);
    return lifted !== null && view.yourHand.includes(lifted) && kindOf(lifted) !== FEI ? waitsOf(view, lifted) : [];
  }, [view, lifted, holding]);
  const good = waits.filter(({ thrown, drawn }) => thrown !== null || drawn !== null);

  // --- Wording ---
  const unit = rules === 'my3' ? 'mj.fan' : 'mj.tai';
  const open = { ...view, dealer: hud.dealer, melds: hud.melds, bonus: hud.bonus };
  let line = '';
  let warn = false;
  if (hud.feeling) line = t('mj.feel');
  else if (myTurn && lifted !== null && view.risky.includes(lifted)) [line, warn] = [t('mj.risky'), true];
  else if (myTurn) line = lifted === null ? t('mj.yours') : t('mj.again');
  else if (answer && claiming) line = t('mj.others');
  else if (hud.turn !== null && hud.turn !== me) line = t('table.waiting', { name: nameOf(hud.turn) });
  const counting = settled && !result && (asked || (table.turn !== null && room?.seats[table.turn]?.kind === 'human'));
  const winds = ['east', 'south', 'west', 'north'];
  const wind = (seat: number) => t(`mj.wind.${winds[(seat - hud.dealer + seats) % seats]}`);

  const plate = (seat: number) => {
    const shownHere = shownFan(open, seat);
    const change = hud.paid?.changes[seat];
    return (
      <div key={seat} className="plate" data-place={placeOf(seat, me, seats)} data-on={hud.turn === seat ? '' : undefined} data-away={room?.seats[seat]?.kind === 'human' && !room.seats[seat]?.connected ? '' : undefined}>
        <b className="plate-wind">{wind(seat)}</b>
        <span className="plate-name">{nameOf(seat, seats > 3 ? 8 : 12)}</span>
        <span className="plate-points">{hud.points[seat]}</span>
        {(shownHere > 0 || seat === me) && <span className="plate-fan">{t(unit, { n: shownHere })}</span>}
        {change !== undefined && change !== 0 && (
          <em key={hud.paid!.id} data-up={change > 0 ? '' : undefined}>
            {change > 0 ? `+${change}` : `−${-change}`}
          </em>
        )}
      </div>
    );
  };
  const rivals = view.points.map((_, seat) => seat).filter((seat) => seat !== me);
  const order = { left: 0, top: 1, right: 2, me: 3 };
  rivals.sort((a, b) => order[placeOf(a, me, seats)] - order[placeOf(b, me, seats)]);

  /** What a button does, with the tiles it is about. */
  const options: { key: string; tiles: Kind[]; move: MahjongMove }[] =
    choosing === 'chow' && can && offered !== null
      ? can.chow.map((low) => ({ key: `chow${low}`, tiles: [low, low + 1, low + 2], move: { t: 'chow', low } }))
      : choosing === 'kong' && can
        ? can.kong.map((kind) => ({ key: `kong${kind}`, tiles: [kind], move: { t: 'kong', kind } }))
        : choosing === 'swap' && can
          ? can.swap.map((meld) => ({ key: `swap${meld}`, tiles: inOrder(view.melds[me]![meld]!).map(kindOf), move: { t: 'swapFei', meld } }))
          : [];
  const pick = (kind: 'chow' | 'kong' | 'swap', moves: MahjongMove[]) => (moves.length === 1 ? send(moves[0]!) : setChoosing(kind));
  const anything = can && (can.win || can.pong || can.kong.length > 0 || can.chow.length > 0 || can.lay || can.swap.length > 0 || can.pass);

  const { call, ended } = hud;
  const [seenHand, setSeenHand] = useState(-1);
  const last = view.phase === 'over';
  // The last hand is looked at first, and then who has won the table.
  // A result that has come while a hand of the middle is still up is all there is left to show.
  const showHand = ended !== null && settled && !(last && seenHand === ended.hand) && (last || !result);
  // And before that, how whoever it is celebrates.
  const [celebrated, setCelebrated] = useState<string | null>(null);
  const over = result && settled && !showHand ? result.commit : null;
  useEffect(() => {
    if (over === null || !scene.current) return;
    let current = true;
    // Whatever happens to it, the result comes.
    const late = new Promise((done) => window.setTimeout(done, PARTY_MOST_MS));
    void Promise.race([scene.current.over(), late]).then(() => current && setCelebrated(over));
    return () => {
      current = false;
    };
  }, [over]);

  return (
    <TableFrame game={rules} where={t('mj.where', { n: hud.hand, all: view.options.hands, left: hud.left })} chips={player.chips}>
      <div className="play-view" ref={holder}>
        <div className="rack" role="group" aria-label={t('table.hand')}>
          {[...hud.tiles, ...(hud.drawn === null ? [] : [hud.drawn])].map((tile) => (
            <button
              key={tile}
              type="button"
              className="rack-tile"
              ref={(element) => {
                if (element) buttons.current.set(tile, element);
                else buttons.current.delete(tile);
              }}
              data-tile={tile}
              data-feel={hud.feeling && tile === hud.drawn ? '' : undefined}
              aria-label={hud.feeling && tile === hud.drawn ? t('mj.turnOver') : tileName(t, kindOf(tile))}
              aria-pressed={lifted === tile}
              onPointerDown={(event) => down(event, tile)}
              // Fingers are dealt with above. This is for keys and for those who listen.
              onClick={(event) => {
                if (event.detail !== 0) return;
                if (hud.feeling && tile === hud.drawn) void scene.current?.turnOver();
                else if (lifted === tile && mayThrow(tile)) throwTile(tile);
                else scene.current?.hold(tile);
              }}
            />
          ))}
        </div>
      </div>
      <div className="plates" data-head="upright" data-seats={seats}>
        {rivals.map(plate)}
      </div>

      <Shout call={call} title={call ? t(call.key, { n: hud.hand }) : ''} who={call?.seat === undefined ? undefined : nameOf(call.seat)} />

      <section className="play-panel mj-panel" ref={panel} data-mine={asked ? '' : undefined}>
        <Fuse since={counting ? table.since : null} deadline={counting ? table.deadline : null} skew={clockSkew} mine={asked} />
        {options.length > 0 ? (
          <div className="mj-row">
            {options.map(({ key, tiles, move }) => (
              <button key={key} type="button" className="btn mj-option" aria-label={tiles.map((kind) => tileName(t, kind)).join(' ')} onClick={() => send(move)}>
                {tiles.map((kind, i) => (
                  <TileIcon key={i} kind={kind} size={options.length > 2 ? 20 : 25} lit={kind === offered} />
                ))}
              </button>
            ))}
            <button type="button" className="btn btn-quiet" onClick={() => setChoosing(null)}>
              {t('mj.back')}
            </button>
          </div>
        ) : anything ? (
          <div className="mj-row">
            {/* On their own turn nobody has to do any of this: the hand can simply go on. */}
            {!claiming && plate(me)}
            {can.pass && (
              <button type="button" className="btn btn-quiet" onClick={() => send({ t: 'pass' })}>
                {t(claiming ? 'mj.pass' : 'mj.noMore')}
              </button>
            )}
            {can.lay && (
              <button type="button" className="btn btn-quiet" onClick={() => send({ t: 'layFei' })}>
                {t('mj.layFei')}
              </button>
            )}
            {can.swap.length > 0 && (
              <button type="button" className="btn btn-quiet" onClick={() => pick('swap', can.swap.map((meld) => ({ t: 'swapFei', meld })))}>
                {t('mj.swapFei')}
              </button>
            )}
            {can.chow.length > 0 && (
              <button type="button" className="btn mj-take" onClick={() => pick('chow', can.chow.map((low) => ({ t: 'chow', low })))}>
                {t('mj.chow')}
              </button>
            )}
            {can.pong && (
              <button type="button" className="btn mj-take" onClick={() => send({ t: 'pong' })}>
                {t('mj.pong')}
              </button>
            )}
            {can.kong.length > 0 && (
              <button type="button" className="btn mj-take" onClick={() => pick('kong', can.kong.map((kind) => ({ t: 'kong', kind })))}>
                {t('mj.kong')}
              </button>
            )}
            {can.win && (
              <button type="button" className="btn btn-primary mj-win" onClick={() => send({ t: 'win' })}>
                {t(claiming ? 'mj.win' : 'mj.selfDraw')}
              </button>
            )}
          </div>
        ) : (
          <div className="mj-row mj-status">
            {plate(me)}
            <div className="mj-say">
              {line && (
                <p className="play-line" data-warn={warn ? '' : undefined} aria-live="polite">
                  {line}
                </p>
              )}
              {good.length > 0 && !warn && (
                <p className="mj-waits">
                  {t(holding ? 'mj.thenWaits' : 'mj.waits')}
                  {good.slice(0, 6).map(({ kind }) => (
                    <TileIcon key={kind} kind={kind} size={17} label={tileName(t, kind)} />
                  ))}
                  <span>{t('mj.stillOut', { n: good.reduce((sum, { left }) => sum + left, 0) })}</span>
                </p>
              )}
              {good.length === 0 && waits.length > 0 && !warn && <p className="mj-waits">{t(rules === 'my3' ? 'mj.tooLittleFan' : 'mj.tooLittleTai', { n: view.options.least })}</p>}
            </div>
          </div>
        )}
      </section>

      {showHand && (
        <HandSheet
          key={ended.hand}
          view={view}
          ended={ended}
          nameOf={(seat) => nameOf(seat, 20)}
          nextAt={table.nextAt}
          skew={clockSkew}
          ready={table.ready}
          people={room?.seats.flatMap((seat, index) => (seat.kind === 'human' && seat.connected !== false ? [index] : [])) ?? []}
          result={result}
          onSeen={() => {
            setSeenHand(ended.hand);
            if (!last) store.ready();
          }}
        />
      )}
      {result && over !== null && celebrated === over && <EndSheet result={result} room={room} nameOf={(seat) => nameOf(seat, 30)} />}
    </TableFrame>
  );
}

/** One line for all that is alike: three flowers are one line that says 3. */
function together(parts: readonly Part[]): { key: string; value: number; kinds: Kind[] }[] {
  const out: { key: string; value: number; kinds: Kind[] }[] = [];
  for (const { key, value, kind } of parts) {
    const same = out.find((part) => part.key === key && key !== 'pong');
    if (same) same.value += value;
    const at = same ?? { key, value, kinds: [] };
    if (!same) out.push(at);
    if (kind !== undefined) at.kinds.push(kind);
  }
  return out;
}

const PART_MS = 430;
/** How a hand ended: the winner's tiles, and what they are worth, one thing after the other. */
function HandSheet({ view, ended, nameOf, nextAt, skew, ready, people, result, onSeen }: {
  view: MahjongView;
  ended: HandResult;
  nameOf(seat: number): string;
  nextAt: number | null;
  skew: number;
  ready: number[];
  people: number[];
  result: TableResult | null;
  onSeen(): void;
}) {
  const { t } = useLang();
  const me = view.yourSeat;
  const { winner, score, by, feeder, payer, tile, changes } = ended;
  const three = view.options.rules === 'my3';
  const parts = useMemo(() => together(score?.parts ?? []), [score]);
  const sheet = useDialog<HTMLDivElement>();
  useNoTapTooSoon();
  const [lit, setLit] = useState(0);
  useEffect(() => {
    if (lit >= parts.length) return;
    const timer = window.setTimeout(() => {
      sfx.count(lit);
      setLit(lit + 1);
    }, lit === 0 ? 380 : PART_MS);
    return () => window.clearTimeout(timer);
  }, [lit, parts.length]);
  const counted = parts.slice(0, lit).reduce((sum, { value }) => sum + value, 0);
  const done = lit >= parts.length;
  const total = score ? (done ? score.value : Math.min(counted, score.value)) : 0;
  const pressed = ready.includes(me);
  const last = view.phase === 'over';

  const hand = winner === null ? [] : [...(view.hands?.[winner] ?? [])].sort((a, b) => a - b);
  const winning = tile !== null && hand.includes(tile) ? tile : null;
  const rest = hand.filter((other) => other !== winning);
  let how = '';
  if (winner !== null) how = by === 'draw' ? t('mj.byDraw') : t(by === 'rob' ? 'mj.byRob' : 'mj.byDiscard', { name: feeder === null ? '' : nameOf(feeder) });
  return (
    <div className="hand-sheet" ref={sheet} role="dialog" aria-label={t('mj.handOver', { n: ended.hand })}>
      <div className="hand-sheet-head">
        <div>
          <h2>{winner === null ? t('mj.nobody') : winner === me ? t('mj.youWon') : t('mj.somebodyWon', { name: nameOf(winner) })}</h2>
          <p>{winner === null ? t('mj.nobodyMore') : how}</p>
        </div>
        {score && (
          <p className="hand-total" data-limit={done && score.limit ? '' : undefined}>
            <b key={total}>{total}</b>
            <span>{t(three ? 'mj.fanWord' : 'mj.taiWord')}</span>
          </p>
        )}
      </div>
      {winner !== null && (
        <div className="hand-tiles">
          {view.melds[winner]!.map((meld, i) => (
            <span key={i} className="hand-set">
              {inOrder(meld).map((id) => (
                <TileIcon key={id} kind={kindOf(id)} size={21} label={tileName(t, kindOf(id))} />
              ))}
            </span>
          ))}
          <span className="hand-set">
            {rest.map((id) => (
              <TileIcon key={id} kind={kindOf(id)} size={21} label={tileName(t, kindOf(id))} />
            ))}
          </span>
          {winning !== null && (
            <span className="hand-set">
              <TileIcon kind={kindOf(winning)} size={21} lit label={tileName(t, kindOf(winning))} />
            </span>
          )}
        </div>
      )}
      {parts.length > 0 && (
        <ul className="hand-parts">
          {parts.map(({ key, value, kinds }, i) => (
            <li key={`${key}${i}`} data-lit={i < lit ? '' : undefined}>
              <span>{t(`mj.part.${key}`)}</span>
              {kinds.slice(0, 6).map((kind, n) => (
                <TileIcon key={n} kind={kind} size={15} />
              ))}
              <b>{value}</b>
            </li>
          ))}
        </ul>
      )}
      <ul className="hand-pays">
        {view.points.map((points, seat) => (
          <li key={seat} data-you={seat === me ? '' : undefined}>
            <span className="seat-row-name">
              {nameOf(seat)}
              {seat !== winner && (
                <span className="hand-rest" aria-hidden="true">
                  {[...(view.hands?.[seat] ?? [])]
                    .sort((a, b) => a - b)
                    .map((id) => (
                      <TileIcon key={id} kind={kindOf(id)} size={12.5} />
                    ))}
                </span>
              )}
            </span>
            {payer === seat && <span className="tag tag-warn">{t('mj.paysForAll')}</span>}
            {winner !== null && <em data-up={changes[seat]! > 0 ? '' : undefined}>{changes[seat]! > 0 ? `+${changes[seat]}` : changes[seat] === 0 ? '0' : `−${-changes[seat]!}`}</em>}
            <b>{points}</b>
            {ready.includes(seat) && <span className="hand-ready" aria-label={t('mj.isReady')} />}
          </li>
        ))}
      </ul>
      <div className="hand-actions">
        {!last && <Countdown at={nextAt} skew={skew} />}
        <button type="button" className="btn btn-primary" disabled={pressed || (last && !result)} onClick={onSeen}>
          {last ? t('mj.total') : pressed ? t('mj.waitOthers', { n: people.filter((seat) => !ready.includes(seat)).length }) : t('mj.next')}
        </button>
      </div>
    </div>
  );
}

function Countdown({ at, skew }: { at: number | null; skew: number }) {
  const { t } = useLang();
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (at === null) return;
    const look = () => setLeft(Math.max(0, Math.ceil((at + skew - Date.now()) / 1000)));
    look();
    const timer = window.setInterval(look, 250);
    return () => window.clearInterval(timer);
  }, [at, skew]);
  return at === null ? null : (
    <span className="hand-next" style={{ '--left': left } as CSSProperties}>
      {t('table.seconds', { n: left })}
    </span>
  );
}
