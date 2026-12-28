import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { FishPrawnView } from '../../games/fishprawn/index.ts';
import { PICTURES, type FishPrawnMove, type Picture } from '../../games/fishprawn/fishprawn.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { gone, hold, useFingers, type Finger } from './finger.ts';
import { FishPrawnScene, MARKERS, type FishPrawnHud } from './fishprawn-scene.ts';
import { EndSheet, Fuse, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** The bowl comes off once it has been pulled up this far. In pixels. */
const LIFT_PX = 90;

export function FishPrawnTable({ room, table, result, player, clockSkew, answer }: PlayProps) {
  const { t } = useLang();
  const latest = table.view as FishPrawnView;
  const me = table.yourSeat;
  const nameOf = useNames(room, result, me);
  const [hud, setHud] = useState<FishPrawnHud>({ points: latest.points, ready: latest.ready, paid: null, call: null, open: false, dice: null });
  const panel = useRef<HTMLElement>(null);
  const fields = useRef<Partial<Record<Picture, HTMLButtonElement | null>>>({});
  const bowl = useRef<HTMLButtonElement>(null);
  const place = () => {
    const put = (element: HTMLElement | null | undefined, { x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
      if (element) Object.assign(element.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px` });
    };
    for (const { on, ...rect } of scene.current?.rects() ?? []) put(fields.current[on], rect);
    if (scene.current) put(bowl.current, scene.current.bowlAt());
  };
  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new FishPrawnScene(stage, latest, (change) => setHud((now) => ({ ...now, ...change })));
    stage.onView.add(place);
    return made;
  });
  usePad(stage, panel);
  useLayoutEffect(place);
  useEffect(() => pressOnLift(panel.current!, 'button'), []);
  useEffect(() => store.onGesture((_seat, at) => scene.current?.raise(at)), []);

  const view = (shown?.view as FishPrawnView | undefined) ?? latest;
  const asked = settled && table.ask !== null && !answer && !result;
  const between = settled && table.nextAt !== null && !result;
  const seen = table.ready.includes(me);
  const most = asked ? (view.can?.mark ?? 0) : 0;
  const lifting = asked && (view.can?.lift ?? false);
  useEffect(() => {
    if (asked) sound.play('turn');
  }, [asked, table.ask]);

  // --- This player's markers ---
  const [marks, setMarks] = useState<Picture[]>([]);
  useEffect(() => setMarks([]), [view.round]);
  useEffect(() => {
    if (most > 0) scene.current?.mark(marks);
  }, [most, marks]);
  const mark = (on: Picture) => {
    if (most > 0) setMarks((now) => (now.length < most ? [...now, on] : now));
  };
  const send = (move: FishPrawnMove) => store.answer(move);

  // --- The bowl ---
  const grip = useRef<{ id: number; y: number } | null>(null);
  const down = (event: PointerEvent) => {
    if (event.isPrimary && grip.current) letGo(gone(grip.current.id));
    if (!lifting || grip.current) return;
    hold(event.currentTarget, event.pointerId);
    grip.current = { id: event.pointerId, y: event.clientY };
  };
  const pull = (event: Finger) => {
    if (grip.current?.id !== event.pointerId) return;
    const at = Math.max(0, Math.min(1, (grip.current.y - event.clientY) / LIFT_PX));
    scene.current?.raise(at);
    store.gesture(at);
    if (at < 1 || !lifting) return;
    grip.current = null;
    send({ t: 'lift' });
  };
  const letGo = (event: Finger) => {
    if (grip.current?.id !== event.pointerId) return;
    const tapped = Math.abs(grip.current.y - event.clientY) < 9;
    grip.current = null;
    if (event.type === 'pointerup' && tapped && lifting) return send({ t: 'lift' });
    scene.current?.raise(0);
    store.gesture(0);
  };
  useFingers(pull, letGo);

  const left = most - marks.length;
  const holder_ = view.cup === me ? t('room.you') : nameOf(view.cup);
  let line = '';
  if (most > 0) line = left > 0 ? t('fp.mark', { n: left }) : t('fp.enough');
  else if (lifting) line = t('fp.lift');
  else if (between && view.last) line = t('cards.round', { change: signed(view.last.changes[me]!) });
  else if (settled && view.phase === 'lift') line = t('fp.lifts', { name: holder_ });
  else if (settled && view.phase === 'mark') line = t('cards.wait');
  const human = view.phase === 'lift' && view.cup !== me && room?.seats[view.cup]?.kind === 'human';
  const counting = settled && !result && (asked || human);
  const people = room?.seats.flatMap((seat, index) => (seat.kind === 'human' && seat.connected !== false ? [index] : [])) ?? [];
  const { call } = hud;

  return (
    <TableFrame game="fishprawn" where={t('cards.where', { n: view.round, all: view.rounds })} chips={player.chips}>
      <div className="play-view" ref={holder}>
        {PICTURES.map((on) => (
          <button key={on} type="button" className="field-button" ref={(element) => void (fields.current[on] = element)} disabled={most === 0 || left === 0} aria-label={t('fp.on', { picture: t(`fp.${on}`), n: marks.filter((one) => one === on).length })} onClick={() => mark(on)}>
            <span>{t(`fp.${on}`)}</span>
          </button>
        ))}
        <button type="button" className="field-button bowl" ref={bowl} hidden={!lifting} aria-label={t('fp.liftIt')} onPointerDown={down} onClick={(event) => event.detail === 0 && send({ t: 'lift' })} />
      </div>
      <div className="fp-head">
        <div className="seats-strip" data-head="upright">
          {hud.points.map((points, seat) => {
            const change = hud.paid?.changes[seat];
            return seat === me ? null : (
              <span key={seat} className="strip-seat" style={{ '--marker': MARKERS[seat % MARKERS.length] } as CSSProperties} data-ready={hud.ready[seat] && !hud.open ? '' : undefined}>
                <i />
                <span>{nameOf(seat, hud.points.length > 5 ? 7 : 11)}</span>
                <strong>{points}</strong>
                {change ? (
                  <em key={hud.paid!.id} data-up={change > 0 ? '' : undefined}>
                    {signed(change)}
                  </em>
                ) : null}
              </span>
            );
          })}
        </div>
        {hud.dice && (
          <div className="dice-shown" role="img" aria-label={hud.dice.map((one) => t(`fp.${one}`)).join(', ')}>
            {hud.dice.map((one, i) => (
              <i key={i} style={{ '--at': `${(PICTURES.indexOf(one) % 3) * 50}% ${Math.floor(PICTURES.indexOf(one) / 3) * 100}%` } as CSSProperties} />
            ))}
          </div>
        )}
      </div>
      <Shout call={call} title={call ? t(call.key, call.params) : ''} />
      <section className="play-panel card-panel" ref={panel} data-mine={asked ? '' : undefined}>
        <p className="play-line" aria-live="polite">
          {line}
        </p>
        <Fuse since={counting ? table.since : null} deadline={counting ? table.deadline : null} skew={clockSkew} mine={asked} />
        <div className="card-row">
          <div className="plate plain" data-place="me" style={{ '--marker': MARKERS[me % MARKERS.length] } as CSSProperties}>
            <span className="plate-name">
              <i className="marker-dot" />
              {t('room.you')}
            </span>
            <span className="plate-points">{hud.points[me]}</span>
            {hud.paid && hud.paid.changes[me] ? (
              <em key={hud.paid.id} data-up={hud.paid.changes[me]! > 0 ? '' : undefined}>
                {signed(hud.paid.changes[me]!)}
              </em>
            ) : null}
          </div>
          {most > 0 && (
            <>
              <button type="button" className="btn btn-quiet" disabled={marks.length === 0} onClick={() => setMarks([])}>
                {t('fp.again')}
              </button>
              <button type="button" className="btn btn-primary" disabled={left > 0} onClick={() => send({ t: 'mark', on: marks })}>
                {t('cards.ready')}
              </button>
            </>
          )}
          {lifting && (
            <button type="button" className="btn btn-primary" onClick={() => send({ t: 'lift' })}>
              {t('fp.liftIt')}
            </button>
          )}
          {between && (
            <button type="button" className="btn btn-primary" disabled={seen} onClick={() => store.ready()}>
              {seen ? t('mj.waitOthers', { n: people.filter((seat) => !table.ready.includes(seat)).length }) : t('cards.next')}
            </button>
          )}
        </div>
      </section>
      {result && settled && <EndSheet result={result} room={room} nameOf={(seat) => nameOf(seat, 30)} />}
    </TableFrame>
  );
}
