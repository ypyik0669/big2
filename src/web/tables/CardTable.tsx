import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card } from '../../engine/cards.ts';
import type { GameId } from '../../games/game.ts';
import { BLINK, calm } from '../calm.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { usePrefs } from '../prefs-context.tsx';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { sfx } from '../stage/sfx.ts';
import { CardScene, type CardGame, type CardHud, type Tag } from './card-scene.ts';
import { gone, hold, onButton, useFingers, type Finger } from './finger.ts';
import { EndSheet, Fuse, placeNames, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';

type Translate = (key: string, params?: Record<string, string | number>) => string;
/** What a game's own words and buttons are made from. */
export interface Around<V, M> {
  view: V;
  me: number;
  /** This player is being asked, and nothing moves any more. */
  asked: boolean;
  /** Between two rounds. */
  between: boolean;
  /** Has answered, and waits for the others. */
  answered: boolean;
  /** This player's cards that are held up. */
  picked: Card[];
  /** They have just been told no, and may look again. */
  refused: boolean;
  t: Translate;
  nameOf(seat: number): string;
  send(move: M): void;
  /** Says no, with a shake. */
  refuse(key: string): void;
  pick(cards: Card[]): void;
}
export interface TableDef<V, E, M> {
  scene: CardGame<V, E>;
  where(view: V, t: Translate): string;
  banker?(view: V): number | null;
  /** What the badge on that seat says, where it is not the banker's. */
  bankerWord?: string;
  turn?(view: V): number | null;
  /** The line that tells this player what is going on. */
  say(around: Around<V, M>): string;
  /** What can be pressed. Null if there is nothing. */
  buttons(around: Around<V, M>): ReactNode;
  /** How many of their own cards somebody can hold up. */
  picks?(around: Around<V, M>): number;
  /** A button on somebody's name. */
  onSeat?(around: Around<V, M>, seat: number): ReactNode;
  /** What this round has changed for everybody. */
  changes?(view: V): readonly number[] | null;
  /** Something of the game's own over the table. */
  over?(around: Around<V, M>, hud: CardHud): ReactNode;
}
const place = (element: HTMLElement | null | undefined, { x, y }: { x: number; y: number }) => {
  if (element) element.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
};
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** The table of any game with a few cards each. `def` says what is special about this one. */
export function CardTable<V, E, M>({ def, room, table, result, player, clockSkew, answer }: PlayProps & { def: TableDef<V, E, M> }) {
  const { t } = useLang();
  const { prefs } = usePrefs();
  const latest = table.view as V;
  const me = table.yourSeat;
  const nameOf = useNames(room, result, me);
  const count = def.scene.points(latest).length;
  const [hud, setHud] = useState<CardHud>({ points: def.scene.points(latest), tags: [], call: null, paid: null, peeling: false, pot: 0 });
  const names = useRef<(HTMLDivElement | null)[]>([]);
  const tags = useRef<(HTMLSpanElement | null)[]>([]);
  const pot = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLElement>(null);
  const line = useRef<HTMLParagraphElement>(null);

  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new CardScene<V, E>(stage, { id: table.game as GameId, seats: count, me }, def.scene, (change) => setHud((now) => ({ ...now, ...change })));
    stage.onView.add(() => {
      placeNames(made.plates(), me, names.current, tags.current, stage.canvas.clientWidth);
      place(pot.current, made.potAt());
    });
    return made;
  });
  usePad(stage, panel);
  useEffect(() => {
    if (scene.current) scene.current.peels = prefs.feel;
  }, [prefs.feel]);
  useEffect(() => pressOnLift(panel.current!, 'button'), []);

  const view = (shown?.view as V | undefined) ?? latest;
  const asked = settled && table.ask !== null && !answer && !result;
  const between = settled && table.nextAt !== null && !result;
  const seen = table.ready.includes(me);
  useEffect(() => {
    if (asked) sound.play('turn');
  }, [asked, table.ask]);

  // --- Cards held up ---
  const [picked, setPicked] = useState<Card[]>([]);
  useEffect(() => setPicked([]), [table.ask]);
  useEffect(() => scene.current?.lift(picked), [picked]);

  const [refused, setRefused] = useState<{ id: number; key: string } | null>(null);
  useEffect(() => {
    if (!refused) return;
    sound.play('deny');
    line.current?.animate(calm() ? BLINK : [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-out' });
    const timer = window.setTimeout(() => setRefused(null), 2200);
    return () => window.clearTimeout(timer);
  }, [refused]);
  useEffect(() => setRefused(null), [table.ask]);

  const around: Around<V, M> = {
    view, me, asked, between, picked, t, nameOf, refused: refused !== null,
    answered: answer !== null || (settled && table.ask === null),
    send: (move) => store.answer(move),
    refuse: (key) => setRefused({ id: Date.now(), key }),
    pick: setPicked,
  };
  const most = asked ? (def.picks?.(around) ?? 0) : 0;

  // --- Fingers on the table ---
  const finger = useRef<{ id: number; x: number; y: number; at: number; peel: boolean; moved: boolean } | null>(null);
  const spot = (event: { clientX: number; clientY: number }) => {
    const box = holder.current!.getBoundingClientRect();
    return [event.clientX - box.x, event.clientY - box.y] as const;
  };
  const down = (event: PointerEvent) => {
    // "Open" on somebody's name, for one.
    if (onButton(event)) return;
    if (event.isPrimary && finger.current) up(gone(finger.current.id));
    if (finger.current) return;
    hold(event.currentTarget, event.pointerId);
    const [x, y] = spot(event);
    finger.current = { id: event.pointerId, x, y, at: event.timeStamp, peel: scene.current?.down(x, y) ?? false, moved: false };
  };
  const move = (event: Finger) => {
    const now = finger.current;
    if (event.pointerId !== now?.id) return;
    const [x, y] = spot(event);
    if (Math.hypot(x - now.x, y - now.y) > 9) now.moved = true;
    if (now.peel) scene.current?.move(x, y);
  };
  const up = (event: Finger) => {
    const now = finger.current;
    if (event.pointerId !== now?.id) return;
    finger.current = null;
    const tapped = event.type === 'pointerup' && !now.moved && event.timeStamp - now.at < 400;
    if (now.peel) return scene.current?.up(tapped);
    if (!tapped || most === 0) return;
    // The card on top is the last one that covers this place.
    const hit = scene.current?.own().findLast(({ x, y, w, h }) => now.x > x && now.x < x + w && now.y > y - 14 && now.y < y + h);
    if (hit) toggle(hit.card);
  };
  useFingers(move, up);
  const toggle = (card: Card) => {
    sfx.card(0.3);
    setPicked((now) => (now.includes(card) ? now.filter((other) => other !== card) : [...now, card].slice(-most)));
  };

  // --- Wording ---
  const banker = def.banker?.(view) ?? null;
  const turn = settled ? (def.turn?.(view) ?? null) : null;
  const human = turn !== null && turn !== me && room?.seats[turn]?.kind === 'human';
  const counting = settled && !result && (asked || human);
  const changes = between ? (def.changes?.(view) ?? null) : null;
  const words = refused ? t(refused.key) : hud.peeling ? t('cards.peel') : between && changes ? t('cards.round', { change: signed(changes[me]!) }) : settled ? def.say(around) : '';
  const buttons = asked && !hud.peeling ? def.buttons(around) : null;
  const tagText = (tag: Tag | null | undefined) => (tag ? t(tag.key, tag.params) : '');
  const others = useMemo(() => Array.from({ length: count }, (_, seat) => seat).filter((seat) => seat !== me), [count, me]);
  const { call } = hud;
  const people = room?.seats.flatMap((seat, index) => (seat.kind === 'human' && seat.connected !== false ? [index] : [])) ?? [];

  return (
    <TableFrame game={table.game as GameId} where={def.where(view, t)} chips={player.chips}>
      <div className="play-view" ref={holder} onPointerDown={down}>
        {others.map((seat) => (
          <div key={seat} className="seat-name" ref={(element) => void (names.current[seat] = element)} data-on={turn === seat ? '' : undefined} data-away={room?.seats[seat]?.kind === 'human' && !room.seats[seat]?.connected ? '' : undefined}>
            <span>
              {banker === seat && <b className="banker">{t(def.bankerWord ?? 'cards.banker')}</b>}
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
            {asked && def.onSeat?.(around, seat)}
            {hud.tags[seat] && !(asked && def.onSeat?.(around, seat)) && <span data-tone={hud.tags[seat]!.tone}>{tagText(hud.tags[seat])}</span>}
          </span>
        ))}
        {def.over?.(around, hud)}
        <span className="pot-tag" ref={pot} data-on={hud.pot > 0 ? '' : undefined}>
          <b>{hud.pot || ''}</b>
        </span>
      </div>

      <Shout call={call} title={call ? t(call.key, call.params) : ''} who={call?.seat === undefined ? undefined : nameOf(call.seat)} />

      <section className="play-panel card-panel" ref={panel} data-mine={asked ? '' : undefined}>
        <p className="play-line" ref={line} data-warn={refused ? '' : undefined} aria-live="polite">
          {words}
        </p>
        <Fuse since={counting ? table.since : null} deadline={counting ? table.deadline : null} skew={clockSkew} mine={asked} />
        <div className="card-row">
          <div className="plate plain" data-place="me" data-on={turn === me ? '' : undefined}>
            <span className="plate-name">
              {banker === me && <b className="banker">{t(def.bankerWord ?? 'cards.banker')}</b>}
              {t('room.you')}
            </span>
            <span className="plate-points">{hud.points[me]}</span>
            {hud.tags[me] && (
              <span className="plate-fan" data-tone={hud.tags[me]!.tone}>
                {tagText(hud.tags[me])}
              </span>
            )}
            {hud.paid && hud.paid.changes[me] ? (
              <em key={hud.paid.id} data-up={hud.paid.changes[me]! > 0 ? '' : undefined}>
                {signed(hud.paid.changes[me]!)}
              </em>
            ) : null}
          </div>
          {between ? (
            <button type="button" className="btn btn-primary" disabled={seen} onClick={() => store.ready()}>
              {seen ? t('mj.waitOthers', { n: people.filter((seat) => !table.ready.includes(seat)).length }) : t('cards.next')}
            </button>
          ) : (
            buttons
          )}
        </div>
        {most > 0 && (
          // For keys and screen readers: the cards themselves are in the picture.
          <div className="unseen">
            {scene.current?.own().map(({ card }) => (
              <button key={card} type="button" tabIndex={0} aria-pressed={picked.includes(card)} onClick={() => toggle(card)}>
                {t('card.label', { rank: RANK_LABELS[rankOf(card)]!, suit: t(`suit.${suitOf(card)}`) })}
              </button>
            ))}
          </div>
        )}
      </section>
      {result && settled && <EndSheet result={result} room={room} nameOf={(seat) => nameOf(seat, 30)} />}
    </TableFrame>
  );
}
