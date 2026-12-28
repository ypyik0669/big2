import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { pips } from '../../games/cards.ts';
import { isPair, oddsOf, STEP, type GateMove, type GateState, type Side } from '../../games/gate/gate.ts';
import type { GateView } from '../../games/gate/index.ts';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { pressOnLift } from '../press.ts';
import { sound } from '../sound.ts';
import { RANKS } from '../stage/draw.ts';
import { gone, hold, useFingers, type Finger } from './finger.ts';
import { GateScene, pullFor, stakeBeside, type GateHud } from './gate-scene.ts';
import { EndSheet, Fuse, Shout, TableFrame, useNames, usePad, useScene } from './parts.tsx';
import type { PlayProps } from './PlayTable.tsx';

const EMPTY: GateHud = { lap: 1, pot: 0, points: [], turn: null, aiming: false, flying: false, stake: 0, pulling: false, side: null, shout: null };
const place = (element: HTMLElement | null | undefined, { x, y }: { x: number; y: number }) => {
  if (element) element.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
};

export function GateTable({ room, table, result, player, clockSkew, answer }: PlayProps) {
  const { t } = useLang();
  const view = table.view as GateView;
  const me = table.yourSeat;
  const nameOf = useNames(room, result, me);
  const [hud, setHud] = useState<GateHud>({ ...EMPTY, points: view.points });
  const lamps = useRef<(HTMLDivElement | null)[]>([]);
  const tin = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);

  const { holder, scene, stage, shown, settled } = useScene({ table, room, result }, (stage) => {
    const made = new GateScene(stage, { seats: view.points.length, me }, (change) => setHud((now) => ({ ...now, ...change })));
    // Names and numbers are written on what they belong to, wherever the camera has it.
    stage.onView.add(() => {
      const spots = made.spots();
      spots.lanterns.forEach((spot, seat) => place(lamps.current[seat], spot));
      const apart = Math.min(...spots.lanterns.slice(1).map(({ x }, i) => x - spots.lanterns[i]!.x));
      holder.current?.style.setProperty('--wide', `${Math.min(110, apart).toFixed(1)}px`);
      place(tin.current, spots.tin);
      place(tag.current, spots.sling);
    });
    return made;
  });

  // --- Whose turn it is ---
  const now = shown?.view as GateView | undefined;
  const asked = settled && table.ask !== null && !answer && !result;
  useEffect(() => {
    if (!asked) return;
    scene.current?.ready();
    sound.play('turn');
  }, [asked, table.ask]);
  useEffect(() => store.onGesture((_seat, at) => scene.current?.watch(at)), []);
  // An answer that the server would not have: the card is back in the sling.
  const waiting = useRef<number | null>(null);
  useEffect(() => {
    if (answer) waiting.current = answer.ask;
    else if (waiting.current !== null) {
      if (table.ask === waiting.current) {
        scene.current?.takeBack();
        scene.current?.ready();
      }
      waiting.current = null;
    }
  }, [answer, table.ask]);
  useEffect(() => pressOnLift(area.current!, 'button'), []);
  usePad(stage, area);

  const pair = now?.gate ? isPair(now.gate) : false;
  const cap = now?.cap ?? 0;
  /** What the buttons are set to. Pulling changes it too. */
  const [set, setSet] = useState(STEP);
  useEffect(() => setSet(STEP), [table.ask]);
  useEffect(() => {
    if (hud.pulling && hud.stake) setSet(hud.stake);
  }, [hud.pulling, hud.stake]);
  const stake = Math.min(set, cap);

  const answerWith = (move: GateMove) => store.answer(move);
  const shootWith = (amount: number) => answerWith({ t: 'shoot', stake: amount, ...(pair && hud.side ? { side: hud.side } : {}) });
  /** To the next stop of the sling: every ten while there is little in the tin, round figures when there is a lot. */
  const step = (by: 1 | -1) => {
    const next = stakeBeside(stake, cap, by);
    setSet(next);
    scene.current?.set(next);
    store.gesture(pullFor(next, cap));
  };

  // --- Pulling ---
  const finger = useRef<number | null>(null);
  const spot = (event: { clientX: number; clientY: number }) => {
    const box = holder.current!.getBoundingClientRect();
    return [event.clientX - box.x, event.clientY - box.y] as const;
  };
  const down = (event: PointerEvent) => {
    if (event.isPrimary && finger.current !== null) up(gone(finger.current));
    if (!asked || finger.current !== null) return;
    finger.current = event.pointerId;
    hold(event.currentTarget, event.pointerId);
    scene.current?.down(...spot(event));
  };
  const move = (event: Finger) => {
    if (event.pointerId !== finger.current) return;
    const at = scene.current?.move(...spot(event));
    if (typeof at === 'number') store.gesture(at);
  };
  const up = (event: Finger) => {
    if (event.pointerId !== finger.current) return;
    finger.current = null;
    // Called off by the phone, not by the player: nothing is shot.
    if (event.type === 'pointercancel') {
      scene.current?.move(...([0, -1e4] as const));
      scene.current?.up();
      return store.gesture(0);
    }
    const amount = scene.current?.up() ?? 0;
    if (amount) shootWith(amount);
    else store.gesture(0);
  };
  useFingers(move, up);

  // --- Wording ---
  const { shout } = hud;
  // It fades out with what it said.
  const lastStake = useRef(0);
  if (hud.stake) lastStake.current = hud.stake;
  const turn = hud.turn;
  const lastLap = hud.lap === view.laps;
  const odds = now?.gate ? oddsOf(now as unknown as GateState, hud.side ?? undefined) : null;
  let line = '';
  // Pulled all the way is everything in the tin: said so, where that is more than the last ten or twenty.
  if (asked && hud.pulling && hud.stake) line = t(hud.stake >= cap && cap >= 3 * STEP ? 'gate.letGoAll' : 'gate.letGo', { n: hud.stake });
  else if (asked) line = t('gate.yours');
  else if (hud.flying && turn !== null && !shout?.change) line = t('gate.shot', { name: nameOf(turn), n: hud.stake });
  else if (turn !== null && turn !== me && !hud.flying) line = t('gate.waiting', { name: nameOf(turn) });
  let sub = '';
  if (asked && hud.stake) sub = t(pair ? 'gate.riskPair' : 'gate.risk', { n: hud.stake, twice: hud.stake * (pair ? 3 : 2) });
  else if (asked && odds) sub = t(pair ? 'gate.oddsPair' : 'gate.odds', { n: odds.goal, post: odds.post });
  else if (lastLap && turn !== null) sub = t('gate.lastLapMore');
  // Bots answer when they like: there is no clock to watch.
  const counting = settled && !result && turn !== null && room?.seats[turn]?.kind === 'human';
  const low = now?.gate ? RANKS[pips(now.gate[0]) - 1]! : '';

  return (
    <TableFrame game="gate" where={t('gate.where', { n: hud.lap, all: view.laps })} chips={player.chips}>
      <div
        className="play-view"
        ref={holder}
        data-aim={asked ? '' : undefined}
        onPointerDown={down}
      >
        {view.points.map((_, seat) => (
          <div key={seat} className="lamp" ref={(element) => void (lamps.current[seat] = element)} data-you={seat === me ? '' : undefined} data-on={seat === turn ? '' : undefined}>
            <b>{hud.points[seat]}</b>
            <span>{nameOf(seat, view.points.length > 5 ? 8 : 12)}</span>
          </div>
        ))}
        <div className="tin-tag" ref={tin} data-away={hud.flying ? '' : undefined}>
          {t('gate.tin')} <b>{hud.pot}</b>
        </div>
        <div className="stake" ref={tag} data-on={hud.stake > 0 && !hud.flying ? '' : undefined} aria-hidden="true">
          {lastStake.current}
        </div>
      </div>

      <Shout
        call={shout}
        title={shout ? t(shout.key, { n: shout.n ?? 0 }) : ''}
        who={shout?.seat === undefined ? undefined : `${nameOf(shout.seat)}${shout.change === undefined ? '' : ` ${shout.change > 0 ? '+' : '−'}${Math.abs(shout.change)}`}`}
      />

      <section className="play-panel gate-panel" ref={area} data-mine={asked ? '' : undefined}>
        {asked && pair && !hud.pulling ? (
          <div className="segmented" role="radiogroup" aria-label={t('gate.call')}>
            {(['low', 'high'] as const).map((side: Side) => (
              <button key={side} type="button" role="radio" aria-checked={hud.side === side} onClick={() => scene.current?.call(side)}>
                {t(`gate.${side}`, { card: low })}
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="play-line" aria-live="polite">
              {line}
            </p>
            <p className="play-sub">{sub}</p>
          </>
        )}
        <Fuse since={counting ? table.since : null} deadline={counting ? table.deadline : null} skew={clockSkew} mine={asked} />
        {asked && (
          <div className="gate-row">
              <button type="button" className="btn btn-quiet" onClick={() => answerWith({ t: 'pass' })}>
                {t('gate.noShot')}
              </button>
              <div className="stepper">
                <button type="button" aria-label={t('gate.less')} disabled={stake <= STEP} onClick={() => step(-1)}>
                  −
                </button>
                <output>{stake}</output>
                <button type="button" aria-label={t('gate.more')} disabled={stake >= cap} onClick={() => step(1)}>
                  +
                </button>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  scene.current?.fire(stake);
                  shootWith(stake);
                }}
              >
                {t('gate.shoot')}
              </button>
          </div>
        )}
      </section>

      {result && settled && <EndSheet result={result} room={room} nameOf={(seat) => nameOf(seat, 30)} />}
    </TableFrame>
  );
}
