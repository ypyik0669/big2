import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card } from '../../engine/index.ts';
import { handOf } from '../../games/pokerhands.ts';
import { suggest, type ThirteenView } from '../../games/thirteen/index.ts';
import { faultIn, ROWS, type Row, type Rows, type ThirteenMove } from '../../games/thirteen/thirteen.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { gone, hold, useFingers, type Finger } from './finger.ts';
import { EndSheet, Fuse, placeNames, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';
import { EMPTY_ROWS, rowsOf, swapped, ThirteenScene, type ThirteenHud } from './thirteen-scene.ts';

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** Moved this far, a card is being dragged and not tapped. */
const SLIP_PX = 10;

export function ThirteenTable({ room, table, result, player, clockSkew, answer }: PlayProps) {
  const { t } = useLang();
  const latest = table.view as ThirteenView;
  const me = table.yourSeat;
  const nameOf = useNames(room, result, me);
  const [hud, setHud] = useState<ThirteenHud>({ points: latest.points, tags: [], won: {}, call: null, paid: null, rows: EMPTY_ROWS });
  const names = useRef<(HTMLDivElement | null)[]>([]);
  const tags = useRef<(HTMLSpanElement | null)[]>([]);
  const panel = useRef<HTMLElement>(null);
  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new ThirteenScene(stage, latest, (change) => setHud((now) => ({ ...now, ...change })));
    stage.onView.add(() => {
      placeNames(made.names(), me, names.current, tags.current, stage.canvas.clientWidth);
      placeCards();
    });
    return made;
  });
  usePad(stage, panel);
  useEffect(() => pressOnLift(panel.current!, 'button'), []);

  const view = (shown?.view as ThirteenView | undefined) ?? latest;
  const asked = settled && table.ask !== null && !answer && !result;
  const between = settled && table.nextAt !== null && !result;
  const seen = table.ready.includes(me);
  useEffect(() => {
    if (asked) sound.play('turn');
  }, [asked, table.ask]);

  // --- The rows as this player has put them ---
  const [rows, setRows] = useState<Rows>(EMPTY_ROWS);
  const [picked, setPicked] = useState<Card | null>(null);
  /** As dealt, the rows are hardly ever right. That is no mistake of the player's yet. */
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    setPicked(null);
    setTouched(false);
    if (view.phase === 'arrange' && view.hand.length > 0) setRows(view.laid?.t === 'arrange' ? view.laid : rowsOf(view.hand));
  }, [view.round, view.hand.join()]);
  const arranging = asked && rows.back.length > 0;
  useEffect(() => {
    if (arranging) scene.current?.lay(rows, picked);
  }, [arranging, rows, picked]);
  const laid = arranging ? rows : hud.rows;
  const fault = useMemo(() => (arranging ? faultIn(rows, view.hand) : null), [arranging, rows, view.hand]);

  // --- The cards are buttons, laid over their pictures ---
  const buttons = useRef(new Map<Card, HTMLButtonElement>());
  const labels = useRef<Partial<Record<Row, HTMLSpanElement | null>>>({});
  const placeCards = () => {
    const rects = scene.current?.rects() ?? [];
    for (const { card, x, y, w, h } of rects) {
      const button = buttons.current.get(card);
      if (button) Object.assign(button.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${w.toFixed(1)}px`, height: `${h.toFixed(1)}px` });
    }
    for (const row of ROWS) {
      const mine = rects.filter((rect) => rect.row === row);
      const label = labels.current[row];
      if (mine.length === 0 || !label) continue;
      const [first, last] = [mine[0]!, mine.at(-1)!];
      label.style.translate = `${((first.x + last.x + last.w) / 2).toFixed(1)}px ${(first.y + first.h).toFixed(1)}px`;
    }
  };
  useLayoutEffect(placeCards);

  const drag = useRef<{ id: number; card: Card; x: number; y: number; moved: boolean; was: Card | null } | null>(null);
  const swap = (a: Card, b: Card) => {
    setTouched(true);
    setRows((now) => swapped(now, a, b));
    setPicked(null);
  };
  const down = (event: PointerEvent, card: Card) => {
    if (event.isPrimary && drag.current) up(gone(drag.current.id));
    if (!arranging || drag.current) return;
    hold(event.currentTarget, event.pointerId);
    drag.current = { id: event.pointerId, card, x: event.clientX, y: event.clientY, moved: false, was: picked };
    if (picked === null) setPicked(card);
  };
  const move = (event: Finger) => {
    const now = drag.current;
    if (now?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - now.x, event.clientY - now.y) > SLIP_PX) now.moved = true;
  };
  const up = (event: Finger) => {
    const now = drag.current;
    if (now?.id !== event.pointerId) return;
    drag.current = null;
    if (event.type !== 'pointerup') return setPicked(now.was);
    if (now.moved) {
      // Dropped on another card: the two change places.
      const box = holder.current!.getBoundingClientRect();
      const [x, y] = [event.clientX - box.x, event.clientY - box.y];
      const under = scene.current?.rects().findLast((rect) => x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h);
      if (under && under.card !== now.card) return swap(now.card, under.card);
      return setPicked(null);
    }
    if (now.was === null) return;
    if (now.was === now.card) return setPicked(null);
    swap(now.was, now.card);
  };
  useFingers(move, up);
  const press = (card: Card) => {
    if (picked === null) setPicked(card);
    else if (picked === card) setPicked(null);
    else swap(picked, card);
  };

  const send = (move: ThirteenMove) => {
    setPicked(null);
    store.answer(move);
  };
  const special = view.can?.special ?? null;
  const changes = between ? view.last?.changes : null;
  let line = '';
  const said = touched && picked === null ? fault : null;
  if (arranging) line = said === 'front_over_middle' ? t('th.frontOver') : said === 'middle_over_back' ? t('th.middleOver') : picked === null ? t('th.arrange') : t('th.with');
  else if (changes) line = t('cards.round', { change: signed(changes[me]!) });
  else if (settled && view.phase === 'arrange') line = t('cards.wait');
  const people = room?.seats.flatMap((seat, index) => (seat.kind === 'human' && seat.connected !== false ? [index] : [])) ?? [];
  const { call } = hud;
  const others = view.points.map((_, seat) => seat).filter((seat) => seat !== me);

  return (
    <TableFrame game="thirteen" where={t('cards.where', { n: view.phase === 'arrange' || !view.last ? view.round : view.last.round, all: view.rounds })} chips={player.chips}>
      <div className="play-view" ref={holder}>
        {others.map((seat) => (
          <div key={seat} className="seat-name" ref={(element) => void (names.current[seat] = element)} data-away={room?.seats[seat]?.kind === 'human' && !room.seats[seat]?.connected ? '' : undefined}>
            <span>
              <i>{nameOf(seat, 10)}</i>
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
            {hud.tags[seat] && <span data-tone={hud.tags[seat]!.tone}>{t(hud.tags[seat]!.key)}</span>}
          </span>
        ))}
        {ROWS.flatMap((row) =>
          laid[row].map((card) => (
            <button
              key={card}
              type="button"
              className="rack-tile"
              ref={(element) => {
                if (element) buttons.current.set(card, element);
                else buttons.current.delete(card);
              }}
              data-card={card}
              disabled={!arranging}
              aria-label={`${t(`th.${row}`)}: ${t('card.label', { rank: RANK_LABELS[rankOf(card)]!, suit: t(`suit.${suitOf(card)}`) })}`}
              aria-pressed={picked === card}
              onPointerDown={(event) => down(event, card)}
              onClick={(event) => event.detail === 0 && press(card)}
            />
          )),
        )}
        {ROWS.map((row) => {
          const cards = laid[row];
          const wrong = (fault === 'front_over_middle' && row !== 'back') || (fault === 'middle_over_back' && row !== 'front');
          const won = hud.won[row];
          return (
            <span key={row} className="row-tag" ref={(element) => void (labels.current[row] = element)} data-wrong={wrong ? '' : undefined}>
              {cards.length > 0 && (
                <span>
                  {t(`th.${row}`)} <b>{t(`hand.${handOf(cards).rank}`)}</b>
                  {won !== undefined && <strong data-up={won > 0 ? '' : undefined}>{signed(won)}</strong>}
                </span>
              )}
            </span>
          );
        })}
      </div>

      <Shout call={call} title={call ? t(call.key, call.params) : ''} who={call?.seat === undefined ? undefined : nameOf(call.seat)} />

      <section className="play-panel card-panel" ref={panel} data-mine={asked ? '' : undefined}>
        <p className="play-line" data-warn={said ? '' : undefined} aria-live="polite">
          {line}
        </p>
        <Fuse since={asked ? table.since : null} deadline={asked ? table.deadline : null} skew={clockSkew} mine={asked} />
        <div className="card-row">
          <div className="plate plain" data-place="me">
            <span className="plate-name">{t('room.you')}</span>
            <span className="plate-points">{hud.points[me]}</span>
            {hud.paid && hud.paid.changes[me] ? (
              <em key={hud.paid.id} data-up={hud.paid.changes[me]! > 0 ? '' : undefined}>
                {signed(hud.paid.changes[me]!)}
              </em>
            ) : null}
          </div>
          {arranging && (
            <>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  setPicked(null);
                  setRows(suggest(view.hand));
                }}
              >
                {t('th.help')}
              </button>
              {special && (
                <button type="button" className="btn mj-take" onClick={() => send({ t: 'special' })}>
                  {t(`th.${special}`)}
                </button>
              )}
              <button type="button" className="btn btn-primary" disabled={fault !== null} onClick={() => send({ t: 'arrange', ...rows })}>
                {t('th.done')}
              </button>
            </>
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
