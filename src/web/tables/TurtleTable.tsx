import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card } from '../../engine/index.ts';
import type { TurtleView } from '../../games/turtle/index.ts';
import { TURTLE, type TurtleMove } from '../../games/turtle/turtle.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { gone, hold, useFingers, type Finger } from './finger.ts';
import { EndSheet, Fuse, placeNames, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';
import { TurtleScene, type TurtleHud } from './turtle-scene.ts';

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export function TurtleTable({ room, table, result, player, clockSkew, answer }: PlayProps) {
  const { t } = useLang();
  const latest = table.view as TurtleView;
  const me = table.yourSeat;
  const count = latest.points.length;
  const nameOf = useNames(room, result, me);
  const [hud, setHud] = useState<TurtleHud>({ points: latest.points, counts: latest.counts, tags: [], call: null, paid: null, hand: [] });
  const names = useRef<(HTMLDivElement | null)[]>([]);
  const tags = useRef<(HTMLSpanElement | null)[]>([]);
  const panel = useRef<HTMLElement>(null);
  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new TurtleScene(stage, latest, (change) => setHud((now) => ({ ...now, ...change })));
    stage.onView.add(() =>
      placeNames(made.names(), me, names.current, tags.current, stage.canvas.clientWidth),
    );
    return made;
  });
  usePad(stage, panel);
  useEffect(() => pressOnLift(panel.current!, 'button'), []);

  const view = (shown?.view as TurtleView | undefined) ?? latest;
  const asked = settled && table.ask !== null && !answer && !result;
  const between = settled && table.nextAt !== null && !result;
  const seen = table.ready.includes(me);
  const holding = asked && view.phase === 'hold';
  const drawing = asked && view.phase === 'draw';
  useEffect(() => {
    if (asked) sound.play('turn');
  }, [asked, table.ask]);
  // Whoever is about to draw from this player lets a finger wander over their cards.
  useEffect(() => store.onGesture((_seat, at) => scene.current?.feel(at)), []);

  // --- The hand as it is held out ---
  const [order, setOrder] = useState<Card[]>([]);
  const [up, setUp] = useState<number | null>(null);
  useEffect(() => {
    setOrder([...view.yourHand]);
    setUp(null);
  }, [table.ask, view.yourHand.join()]);
  useEffect(() => {
    if (holding && order.length === view.yourHand.length) scene.current?.hold(order, up);
  }, [holding, order, up]);

  const send = (move: TurtleMove) => store.answer(move);
  const mix = () => {
    const mixed = [...order];
    for (let i = mixed.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!];
    }
    setOrder(mixed);
    setUp(null);
  };

  // --- Fingers ---
  const finger = useRef<{ id: number; at: number | null } | null>(null);
  const spot = (event: { clientX: number; clientY: number }) => {
    const box = holder.current!.getBoundingClientRect();
    return scene.current?.at(event.clientX - box.x, event.clientY - box.y) ?? null;
  };
  const reach = (event: { clientX: number; clientY: number }) => {
    const hit = spot(event);
    const at = hit && hit.seat !== me ? hit.at : null;
    if (finger.current) finger.current.at = at;
    scene.current?.reach(at);
    if (at !== null) store.gesture((at + 0.5) / view.can!.draw);
  };
  const down = (event: PointerEvent) => {
    if (event.isPrimary && finger.current) lift(gone(finger.current.id));
    if (finger.current) return;
    if (holding) {
      const hit = spot(event);
      if (hit?.seat === me) setUp((now) => (now === hit.at ? null : hit.at));
      return;
    }
    if (!drawing) return;
    hold(event.currentTarget, event.pointerId);
    finger.current = { id: event.pointerId, at: null };
    reach(event);
  };
  const move = (event: Finger) => {
    if (finger.current?.id === event.pointerId && drawing) reach(event);
  };
  const lift = (event: Finger) => {
    const now = finger.current;
    if (now?.id !== event.pointerId) return;
    finger.current = null;
    if (event.type === 'pointerup' && now.at !== null && drawing) return send({ t: 'draw', at: now.at });
    scene.current?.reach(null);
  };
  useFingers(move, lift);

  // --- Wording ---
  const { turn, from, last } = view;
  let line = '';
  if (holding) line = t('tt.hold', { name: nameOf(turn!) });
  else if (drawing) line = t('tt.draw', { name: nameOf(from!) });
  else if (between && last) line = last.turtle === me ? t('tt.youLost') : t('tt.lost', { name: nameOf(last.turtle) });
  else if (settled && turn !== null && from !== null) line = from === me ? t('tt.fromYou', { name: nameOf(turn) }) : view.phase === 'hold' && from !== null ? t('tt.arranging', { name: nameOf(from) }) : t('tt.others', { name: nameOf(turn), from: nameOf(from) });
  const on = settled ? (view.phase === 'hold' ? from : turn) : null;
  const human = on !== null && on !== me && room?.seats[on]?.kind === 'human';
  const counting = settled && !result && (asked || human);
  const people = room?.seats.flatMap((seat, index) => (seat.kind === 'human' && seat.connected !== false ? [index] : [])) ?? [];
  const { call } = hud;
  const others = hud.points.map((_, seat) => seat).filter((seat) => seat !== me);
  const label = (card: Card) => (card === TURTLE ? t('tt.turtle') : t('card.label', { rank: RANK_LABELS[rankOf(card)]!, suit: t(`suit.${suitOf(card)}`) }));

  return (
    <TableFrame game="turtle" where={t('cards.where', { n: view.round, all: view.rounds })} chips={player.chips}>
      <div className="play-view" ref={holder} onPointerDown={down}>
        {others.map((seat) => (
          <div key={seat} className="seat-name" ref={(element) => void (names.current[seat] = element)} data-on={on === seat ? '' : undefined} data-away={room?.seats[seat]?.kind === 'human' && !room.seats[seat]?.connected ? '' : undefined}>
            <span>
              <i>{nameOf(seat, count > 5 ? 8 : 12)}</i>
              <strong>{hud.points[seat]}</strong>
              {hud.paid && hud.paid.changes[seat] ? (
                <em key={hud.paid.id} data-up={hud.paid.changes[seat]! > 0 ? '' : undefined}>
                  {signed(hud.paid.changes[seat]!)}
                </em>
              ) : null}
            </span>
          </div>
        ))}
        {others.map((seat) => (
          <span key={seat} className="seat-tag" ref={(element) => void (tags.current[seat] = element)}>
            {hud.tags[seat] ? <span data-tone={hud.tags[seat]!.tone}>{t(hud.tags[seat]!.key, hud.tags[seat]!.params)}</span> : hud.counts[seat]! > 0 && <span>{hud.counts[seat] === 1 ? t('tt.oneCard') : t('table.cardsLeft', { n: hud.counts[seat]! })}</span>}
          </span>
        ))}
      </div>
      <Shout call={call} title={call ? t(call.key, call.params) : ''} who={call?.seat === undefined || call.seat === me ? undefined : nameOf(call.seat)} />
      <section className="play-panel card-panel" ref={panel} data-mine={asked ? '' : undefined}>
        <p className="play-line" aria-live="polite">
          {line}
        </p>
        <Fuse since={counting ? table.since : null} deadline={counting ? table.deadline : null} skew={clockSkew} mine={asked} />
        <div className="card-row">
          <div className="plate plain" data-place="me" data-on={on === me ? '' : undefined}>
            <span className="plate-name">{t('room.you')}</span>
            <span className="plate-points">{hud.points[me]}</span>
            {hud.tags[me] && (
              <span className="plate-fan" data-tone={hud.tags[me]!.tone}>
                {t(hud.tags[me]!.key, hud.tags[me]!.params)}
              </span>
            )}
            {hud.paid && hud.paid.changes[me] ? (
              <em key={hud.paid.id} data-up={hud.paid.changes[me]! > 0 ? '' : undefined}>
                {signed(hud.paid.changes[me]!)}
              </em>
            ) : null}
          </div>
          {holding && (
            <>
              <button type="button" className="btn btn-quiet narrow" onClick={() => send({ t: 'ready' })}>
                {t('tt.always')}
              </button>
              <button type="button" className="btn mj-take" onClick={mix}>
                {t('tt.mix')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => send({ t: 'hold', order, up })}>
                {t('cards.ready')}
              </button>
            </>
          )}
          {between && (
            <button type="button" className="btn btn-primary" disabled={seen} onClick={() => store.ready()}>
              {seen ? t('mj.waitOthers', { n: people.filter((seat) => !table.ready.includes(seat)).length }) : t('cards.next')}
            </button>
          )}
        </div>
        {/* For keys and those who listen: what fingers do in the picture. */}
        <div className="unseen">
          {drawing &&
            Array.from({ length: view.can!.draw }, (_, at) => (
              <button key={at} type="button" onClick={() => send({ t: 'draw', at })}>
                {t('tt.take', { n: at + 1 })}
              </button>
            ))}
          <ul>
            {hud.hand.map((card) => (
              <li key={card}>{label(card)}</li>
            ))}
          </ul>
        </div>
      </section>
      {result && settled && <EndSheet result={result} room={room} nameOf={(seat) => nameOf(seat, 30)} />}
    </TableFrame>
  );
}
