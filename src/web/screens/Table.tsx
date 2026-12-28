import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card, type ComboType } from '../../engine/index.ts';
import type { GameView, PlayerInfo, RoomView, SeatView } from '../../shared/protocol.ts';
import { SuitIcon } from '../components/CardView.tsx';
import { useEffectLayer } from '../components/EffectLayer.tsx';
import { HandFan } from '../components/HandFan.tsx';
import { HowTo } from '../components/HowTo.tsx';
import { ExitIcon, SlidersIcon } from '../components/Icons.tsx';
import { PlayedCards, poseOf, type PilePlay } from '../components/PlayedCards.tsx';
import { SettingsSheet } from '../components/SettingsSheet.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { cuesFor } from '../cues.ts';
import { diffGame, type TableEvent } from '../events.ts';
import { CARD_GAP_MS, FLIGHT_MS, type Pose } from '../flight.ts';
import { useLang } from '../lang.tsx';
import { dressOf } from '../looks.ts';
import { usePainted } from '../pictures.ts';
import { PLAIN } from '../../shared/shop.ts';
import { catchBack } from '../back.ts';
import { BLINK, calm } from '../calm.ts';
import { motion } from '../motion.ts';
import { store } from '../net.ts';
import { usePrefs } from '../prefs-context.tsx';
import { pressOnLift } from '../press.ts';
import { judgeSelection, sortBySuit, suggestPlays } from '../selection.ts';
import { sound } from '../sound.ts';
import { seatsAround, type PendingMove } from '../state.ts';
import { playsAlone, shorten, statusLine, type StatusLine } from '../status.ts';

interface TableProps {
  room: Extract<RoomView, { game: 'big2' }>;
  game: GameView;
  player: PlayerInfo;
  /** A move the player has made that the server has not confirmed yet. */
  pending: PendingMove | null;
  clockSkew: number;
  /** The player has read that motion does not work here. */
  motionNoticed: boolean;
  onMotionNoticed: () => void;
}

/** Something said in place of the status line for a moment. */
interface Remark {
  id: number;
  key: string;
  combo?: ComboType;
}
const REMARK_MS = 2400;
/** Hands that hardly ever come up. They are worth a slam, and so are the last cards of a hand. */
const RARE: readonly ComboType[] = ['fourOfAKind', 'straightFlush'];
/** What lies on the table jumps when the table is hit. */
const jump = (power: number): Keyframe[] => [{ translate: '0 0', rotate: '0deg' }, { translate: `0 ${-26 * power}px`, rotate: `${scatter(5 * power)}deg`, offset: 0.4 }, { translate: '0 0', rotate: '0deg' }];

let nextPlayId = 1;
/** "No": the line that says why shakes its head. */
const SHAKE: Keyframe[] = [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }));
const scatter = (range: number) => (Math.random() * 2 - 1) * range;

/** Re-renders on a steady beat so countdowns move. */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function Table({ room, game, player, pending, clockSkew, motionNoticed, onMotionNoticed }: TableProps) {
  const { t } = useLang();
  const { prefs } = usePrefs();
  const motionStatus = useSyncExternalStore(motion.subscribe, motion.status);
  const [selected, setSelected] = useState<Card[]>([]);
  const [bySuit, setBySuit] = useState(false);
  const [pile, setPile] = useState<PilePlay[]>([]);
  const [sweep, setSweep] = useState<{ x: number; y: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [remark, setRemark] = useState<Remark | null>(null);
  /** A finger has pulled the cards far enough: letting go plays them. */
  const [armed, setArmed] = useState(false);
  /** What each seat just called out as it played, shown beside them for a moment. */
  const [said, setSaid] = useState<Record<number, { id: number; combo: ComboType }>>({});
  const [focusCard, setFocusCard] = useState<Card | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const mapElement = useRef<HTMLDivElement>(null);
  const lookAt = (card: Card) => {
    setFocusCard(card);
    setFocusTick((tick) => tick + 1);
  };
  const offered = useRef(-1);

  const previous = useRef<GameView | null>(null);
  const pileElement = useRef<HTMLDivElement>(null);
  const tableElement = useRef<HTMLDivElement>(null);
  /** The move the player has made and already sees on the table, until the server confirms it or takes it back. */
  const shown = useRef<{ seq: number; cards: Card[]; playId: number | null } | null>(null);
  /** Timers of a table being cleared after a trick, if one is under way. */
  const clearing = useRef<{ start: number; end: number } | null>(null);
  const now = useNow(200);

  const me = game.yourSeat;
  const over = game.counts.includes(0);
  const myTurn = game.turn === me && !pending && !over;
  const around = seatsAround(me);

  // --- What everybody has put on ---
  const dress = dressOf(room.seats, me, room.hostSeat);
  const cloth = usePainted(dress.cloth === PLAIN.cloth ? null : (made) => made.clothPicture(dress.cloth, 1000, 660, 46, 46), dress.cloth);
  const backOf = (seat: number) => dress.looks[seat]?.back ?? PLAIN.back;
  const painted = (id: string) => usePainted(id === PLAIN.back ? null : (made) => made.backPicture(id, 200), id);
  const backs = new Map([around.left, around.top, around.right].map((seat) => [seat, painted(backOf(seat))]));
  const slams = dress.looks.some(({ slam }, seat) => slam !== PLAIN.slam && (seat === me || prefs.effects !== 'off'));
  const { holder: layer, overlay } = useEffectLayer(slams, (made) => void made.prepare(dress.looks.flatMap(({ slam }) => (slam === PLAIN.slam ? [] : [slam]))));
  /** Those whose slam has been seen in this round: the next one is short. */
  const slammed = useRef(new Set<number>());
  const slam = (seat: number) => {
    const id = dress.looks[seat]?.slam ?? PLAIN.slam;
    if (id === PLAIN.slam || (seat !== me && prefs.effects === 'off')) return;
    const full = !slammed.current.has(seat) && (seat === me || prefs.effects === 'full');
    slammed.current.add(seat);
    void overlay.current?.slam(id, full, (power) => {
      if (!calm()) for (const card of pileElement.current?.querySelectorAll('.pile-play .card') ?? []) card.animate(jump(power), { duration: 360, easing: 'ease-out' });
    });
  };

  const seatName = (seat: number): string => {
    const view: SeatView | undefined = room.seats[seat];
    if (seat === me) return t('room.you');
    if (view?.kind === 'bot') return t('room.bot', { n: view.botNo ?? 1 });
    return view?.name ?? t('room.empty');
  };
  const cardLabel = (card: Card) => t('card.label', { rank: RANK_LABELS[rankOf(card)]!, suit: t(`suit.${suitOf(card)}`) });

  /** Says something in the status line for a moment, with a shake if it is a no. */
  const say = (key: string, combo?: ComboType) => setRemark({ id: Date.now(), key, combo });
  useEffect(() => {
    if (!remark) return;
    const timer = window.setTimeout(() => setRemark(null), REMARK_MS);
    return () => window.clearTimeout(timer);
  }, [remark]);
  const refuse = (key?: string) => {
    sound.play('deny');
    if (key) return say(key);
    // The status line already gives the reason. It only has to be noticed.
    tableElement.current?.querySelector('.status-text')?.animate(calm() ? BLINK : SHAKE, { duration: 320, easing: 'ease-out' });
  };

  /** The hand of a seat as it is on the screen right now: where cards leave from, and are gathered to. */
  const handOf = (seat: number): Pose => {
    const place = seat === around.top ? 'top' : seat === around.left ? 'left' : seat === around.right ? 'right' : null;
    const element = tableElement.current!.querySelector<HTMLElement>(place ? `[data-place='${place}'] .rival-hand` : '.fan')!;
    const box = element.getBoundingClientRect();
    const card = element.querySelector<HTMLElement>('.rival-card, .fan-card');
    return { x: box.x + box.width / 2, y: box.y + box.height * (place ? 0.4 : 0.6), rotate: 0, width: card?.offsetWidth ?? box.width / 3 };
  };
  /** Where each card of a play is at the moment it is let go. */
  const leavingFrom = (seat: number, cards: readonly Card[]): Pose[] => {
    const hand = handOf(seat);
    return cards.map((card, i) => {
      const own = seat === me ? tableElement.current!.querySelector<HTMLElement>(`.fan-card[data-card='${card}']`) : null;
      if (own) return poseOf(own);
      const fromMiddle = i - (cards.length - 1) / 2;
      return { ...hand, x: hand.x + fromMiddle * hand.width * 0.3, rotate: fromMiddle * 9 + scatter(14) };
    });
  };

  const stopClearing = () => {
    if (!clearing.current) return false;
    window.clearTimeout(clearing.current.start);
    window.clearTimeout(clearing.current.end);
    clearing.current = null;
    return true;
  };

  /** Shows and sounds what happened at the table. Returns the id of the last play it put down. */
  const show = (events: TableEvent[]): number | null => {
    const { cues, callouts } = cuesFor(events, me);
    for (const plan of cues) sound.play(plan.cue, { count: plan.count, delayMs: plan.atMs });
    for (const call of callouts) sound.say(call.key, call.seat, call.atMs);
    let playId: number | null = null;

    for (const event of events) {
      if (event.type === 'deal' || event.type === 'resync') {
        stopClearing();
        setSweep(null);
        setSelected([]);
        slammed.current.clear();
        const { lastPlay } = game;
        setPile(lastPlay ? [{ id: nextPlayId++, seat: lastPlay.seat, cards: lastPlay.cards, type: lastPlay.type, from: null, tilt: 0, shiftX: 0, shiftY: 0 }] : []);
      } else if (event.type === 'play') {
        const landed: PilePlay = {
          id: nextPlayId++,
          seat: event.seat,
          cards: event.cards,
          type: event.combo,
          from: leavingFrom(event.seat, event.cards),
          tilt: scatter(event.cards.length > 3 ? 4 : 7),
          shiftX: scatter(0.09),
          shiftY: scatter(0.07),
        };
        playId = landed.id;
        if (event.left === 0 || RARE.includes(event.combo)) slam(event.seat);
        if (event.seat === me) {
          // The player's own cards fly over their hand, not behind it.
          const table = tableElement.current!;
          table.dataset.flying = String(landed.id);
          window.setTimeout(() => table.dataset.flying === String(landed.id) && delete table.dataset.flying, FLIGHT_MS + event.cards.length * CARD_GAP_MS);
        } else {
          const id = landed.id;
          setSaid((current) => ({ ...current, [event.seat]: { id, combo: event.combo } }));
          window.setTimeout(() => setSaid((current) => (current[event.seat]?.id === id ? { ...current, [event.seat]: undefined! } : current)), 1500);
        }
        // A play on a table that is still being cleared starts the new trick straight away.
        const wasClearing = stopClearing();
        setSweep(null);
        setPile((current) => [...(wasClearing ? [] : current.slice(-2)), landed]);
      } else if (event.type === 'trickEnd') {
        // The cards are gathered towards whoever won the trick, then the table is empty.
        const winner = handOf(event.leader);
        const middle = pileElement.current!.getBoundingClientRect();
        const to = { x: winner.x - middle.x, y: winner.y - middle.y };
        stopClearing();
        clearing.current = {
          start: window.setTimeout(() => setSweep(to), 220),
          end: window.setTimeout(() => {
            clearing.current = null;
            setPile([]);
            setSweep(null);
          }, 640),
        };
      } else if (event.type === 'yourTurn') {
        setRemark((current) => (current?.key === 'table.notYet' ? null : current));
      }
    }
    return playId;
  };

  /** The server did not accept the move the player has already seen: the cards go back into their hand, still picked. */
  const takeBack = (made: { cards: Card[]; playId: number | null }) => {
    if (made.playId !== null) setPile((current) => current.filter((played) => played.id !== made.playId));
    setSelected(made.cards);
  };

  // Work out what changed since the last update, then show it.
  useEffect(() => {
    const events = diffGame(previous.current, game);
    const sameDeal = previous.current?.deckCommit === game.deckCommit;
    previous.current = game;
    if (events.length === 0) return;
    const [first] = events;
    const made = shown.current;
    shown.current = null;
    if (made && first && (first.type === 'play' || first.type === 'pass') && first.seat === me) {
      const same = first.type === 'play' ? first.cards.length === made.cards.length && first.cards.every((card) => made.cards.includes(card)) : made.cards.length === 0;
      // It is what the player has already seen themselves do.
      if (same) return void show(events.slice(1));
    }
    if (made) takeBack(made);
    if (first && (first.type === 'play' || first.type === 'pass') && first.seat === me) {
      // Nobody asked for this move: the clock ran out and the server made it.
      if (first.type === 'play') say('table.timeUpPlay', first.combo);
      else say('table.timeUpPass');
    } else if (sameDeal && made?.cards.some((card) => game.hand.includes(card))) {
      // It never arrived, and by now the game has gone on without it.
      say('table.returned');
    }
    show(events);
  }, [game]);

  // A move that is no longer pending while the game stands where it stood was refused. The reason is shown as an error.
  useEffect(() => {
    const made = shown.current;
    if (!made || pending || made.seq !== game.seq) return;
    shown.current = null;
    if (made.cards.length === 0) return;
    takeBack(made);
    say('table.returned');
  }, [pending]);

  useEffect(() => () => void stopClearing(), []);

  // Cards on their way to the table are no longer in the hand.
  const inHand = pending ? game.hand.filter((card) => !pending.cards.includes(card)) : game.hand;
  // Cards that have left the hand cannot stay selected.
  const held = selected.filter((card) => inHand.includes(card));
  useEffect(() => {
    if (held.length !== selected.length) setSelected(held);
  }, [game.hand]);

  const verdict = judgeSelection(game, room.options.rules, held);
  const hand = bySuit ? sortBySuit(inHand) : inHand;

  // What could be played right now. Pressing Hint walks through these, best offer first.
  const offers = useMemo(() => suggestPlays(game, room.options.rules), [game.seq, game.hand.join(',')]);
  useEffect(() => {
    offered.current = -1;
  }, [game.seq]);
  const suggest = () => {
    if (offers.length === 0) return;
    offered.current = (offered.current + 1) % offers.length;
    const cards = offers[offered.current]!.cards;
    sound.play('pick');
    setSelected(cards);
    lookAt(Math.min(...cards));
  };

  const toggle = (card: Card) => {
    setFocusCard(null);
    setRemark(null);
    sound.play(held.includes(card) ? 'unpick' : 'pick');
    // Two thumbs can pick two cards before the screen is drawn again, so this builds on what is picked by then.
    setSelected((current) => (current.includes(card) ? current.filter((other) => other !== card) : [...current, card]));
  };

  const canPlay = (cards: readonly Card[]) => !pending && judgeSelection(game, room.options.rules, cards).ok;
  const play = (cards: Card[] = held) => {
    if (pending || over) return;
    const wanted = judgeSelection(game, room.options.rules, cards);
    if (!wanted.ok) {
      if (wanted.reason === 'none_selected') return refuse('table.pickFirst');
      // Left picked: they are what the player means to play, and the status line can say what is wrong with them.
      setSelected([...cards]);
      return refuse(wanted.reason === 'not_your_turn' ? 'table.notYet' : undefined);
    }
    const { combo } = wanted;
    // The cards leave the hand now, from where they are. Waiting for the server would leave them hanging there on a slow network.
    const playId = show([{ type: 'play', seat: me, cards: combo.cards, combo: combo.type, left: inHand.length - combo.cards.length }]);
    commit(combo.cards, playId);
    setSelected([]);
  };
  const pass = () => {
    if (pending) return;
    show([{ type: 'pass', seat: me }]);
    commit([], null);
  };
  /** The player has seen themselves make this move. Now the server has to hear of it. */
  const commit = (cards: Card[], playId: number | null) => {
    shown.current = { seq: game.seq, cards, playId };
    setRemark(null);
    store.move(cards);
  };

  // Pushing the device forward throws the chosen cards, the way a hand tosses them onto the table.
  const covered = settingsOpen || howToOpen || confirmLeave;
  const onThrow = useRef(() => {});
  onThrow.current = () => {
    // Nobody means to play a card they cannot see.
    if (held.length > 0 && !covered) play();
  };
  useEffect(() => {
    if (!prefs.tilt) return;
    const stopThrow = motion.onThrow(() => onThrow.current());
    // The table behind the hand shifts a little as the device leans, so the hand feels nearer than the table.
    const stopLean = motion.onLean((_, sway) => tableElement.current?.style.setProperty('--lean', sway.toFixed(3)));
    return () => {
      stopThrow();
      stopLean();
    };
  }, [prefs.tilt]);
  // Browsers hand out motion readings only after asking from inside a tap, so the first tap on the
  // table asks. A slide is not a tap, so this keeps listening until the question has been put.
  useEffect(() => {
    const element = tableElement.current;
    // A device without a touch screen is not one that is held and leaned.
    if (!element || !prefs.tilt || motionStatus !== 'off' || !motion.available() || navigator.maxTouchPoints === 0) return;
    const start = () => void motion.enable();
    element.addEventListener('touchend', start, true);
    element.addEventListener('click', start, true);
    return () => {
      element.removeEventListener('touchend', start, true);
      element.removeEventListener('click', start, true);
    };
  }, [prefs.tilt, motionStatus]);
  const leave = () => store.send({ t: 'leaveRoom' });

  // Going back closes what is open, or asks about leaving.
  const onBack = useRef(() => {});
  onBack.current = () => {
    setConfirmLeave(!covered);
    setSettingsOpen(false);
    setHowToOpen(false);
  };
  useEffect(() => catchBack(() => onBack.current()), []);

  // The cards of the hand are left out: they follow the finger themselves.
  useEffect(() => pressOnLift(tableElement.current!, 'button:not(.fan-card)'), []);

  // --- The clock ---
  const actor = room.seats[game.turn];
  const actorIsHuman = actor?.kind === 'human' && !over;
  const turnMs = room.options.timerSec * 1000;
  const remainingMs = Math.max(0, game.deadline + clockSkew - now);
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const remaining = Math.min(1, remainingMs / turnMs);

  useEffect(() => {
    if (myTurn && secondsLeft > 0 && secondsLeft <= 5) sound.play('clock');
  }, [myTurn, secondsLeft]);

  // --- Wording ---
  const line: StatusLine = remark
    ? { key: remark.key, combo: remark.combo, tone: 'bad' }
    : pending
      ? { key: 'table.sending', tone: 'quiet' }
      : armed
        ? { key: 'table.letGo', tone: 'ready' }
        : statusLine(game, room.options.rules, held, offers.length);
  const status = t(line.key, {
    name: line.seat === undefined ? '' : shorten(seatName(line.seat)),
    combo: line.combo ? t(`combo.${line.combo}`) : '',
    n: line.n ?? 0,
  });

  // Motion is part of how the game is played, so the table says so when it cannot be used.
  const motionTrouble =
    prefs.tilt && !motionNoticed && navigator.maxTouchPoints > 0 && (motionStatus === 'denied' || motionStatus === 'silent') ? motionStatus : null;

  const top = pile.at(-1);
  const caption = top ? t('table.from', { combo: t(`combo.${top.type}`), name: shorten(seatName(top.seat)) }) : '';

  const opponent = (seat: number, place: 'left' | 'top' | 'right') => {
    const view = room.seats[seat];
    const count = game.counts[seat] ?? 0;
    const isTurn = game.turn === seat;
    const counting = isTurn && actorIsHuman;
    return (
      <div
        className="rival"
        data-place={place}
        data-turn={isTurn ? '' : undefined}
        data-away={view?.kind === 'human' && view.connected === false ? '' : undefined}
        style={{ '--n': count, ...(backs.get(seat) ? { '--back': `url(${backs.get(seat)})` } : {}) } as CSSProperties}
      >
        {/* Their hand as it looks from across the table: one back for every card they still hold. */}
        <div className="rival-hand" aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className="rival-card back" data-painted={backs.get(seat) ? '' : undefined} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
        {said[seat] && (
          <span key={said[seat].id} className="rival-says">
            {t('table.says', { combo: t(`combo.${said[seat].combo}`) })}
          </span>
        )}
        {game.passed[seat] && <span className="seat-pass">{t('table.passed')}</span>}
        <div className="rival-tag">
          <span className="rival-face" data-clock={counting ? '' : undefined} aria-hidden="true">
            {counting ? secondsLeft : [...seatName(seat)].at(view?.kind === 'bot' ? -1 : 0)}
          </span>
          <span className="rival-count" data-few={count <= 2 ? '' : undefined} role="img" aria-label={t('table.cardsLeft', { n: count })}>
            {count}
          </span>
          <span className="rival-name">{seatName(seat)}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="table" ref={tableElement} data-cloth={cloth ? dress.cloth : undefined} style={cloth ? ({ '--cloth': `url(${cloth})` } as CSSProperties) : undefined}>
      <header className="bar">
        <div className="bar-where">
          <span className="bar-code">{room.code}</span>
          <span className="bar-round">{t('room.round', { n: room.round })}</span>
        </div>
        <span className="bar-chips" role="img" aria-label={t('lobby.chips', { n: player.chips })}>
          {player.chips}
        </span>
        <button type="button" className="icon-button icon-text" aria-label={t('howto.open')} onClick={() => setHowToOpen(true)}>
          ?
        </button>
        <button type="button" className="icon-button" aria-label={t('settings.open')} onClick={() => setSettingsOpen(true)}>
          <SlidersIcon />
        </button>
        <button type="button" className="icon-button" aria-label={t('room.leave')} onClick={() => setConfirmLeave(true)}>
          <ExitIcon />
        </button>
      </header>
      <div className="tiles table-rim" aria-hidden="true" />

      {motionTrouble && (
        <div className="notice" role="status">
          <p>{t(`motion.${motionTrouble}`)}</p>
          <button type="button" className="chip-button" onClick={onMotionNoticed}>
            {t('howto.ok')}
          </button>
        </div>
      )}

      <main className="felt">
        {/* The table is seen from the player's own seat: it lies away from them, with the others' hands standing around it. */}
        <div className="scene">
          <div className="mat" aria-hidden="true" />
          <div
            className="pile"
            ref={pileElement}
            data-sweep={sweep ? '' : undefined}
            style={sweep ? ({ '--sweep-x': `${sweep.x}px`, '--sweep-y': `${sweep.y}px` } as CSSProperties) : undefined}
          >
            {pile.map((played, index) => (
              <PlayedCards key={played.id} play={played} top={index === pile.length - 1} />
            ))}
          </div>
          {opponent(around.top, 'top')}
          {opponent(around.left, 'left')}
          {opponent(around.right, 'right')}
        </div>
        <p className="trick-caption" aria-live="polite">
          {caption}
        </p>
      </main>

      <section className="me" data-turn={myTurn ? '' : undefined}>
        <div className="status">
          <p key={remark?.id} className="status-text" data-tone={line.tone} data-remark={remark ? '' : undefined} data-late={pending ? '' : undefined} aria-hidden="true">
            {status}
          </p>
          {/* For those who listen, and said to them once: the line above is put there anew whenever it shakes its head, and what arrives with its words in it is not read out. */}
          <span className="unseen" aria-live="polite">
            {status}
          </span>
          {game.passed[me] && <span className="seat-pass">{t('table.passed')}</span>}
          {myTurn && <span className="status-clock">{t('table.seconds', { n: secondsLeft })}</span>}
        </div>
        <div className="clock-bar" aria-hidden="true">
          <span style={{ transform: `scaleX(${actorIsHuman && !pending ? remaining : 0})` }} data-low={myTurn && secondsLeft <= 5 ? '' : undefined} />
        </div>
        <p className="hint">{myTurn && held.length === 0 ? t('table.pick') : ''}</p>

        <HandFan
          cards={hand}
          selected={held}
          onToggle={toggle}
          onThrow={play}
          canPlay={canPlay}
          onArmed={setArmed}
          onEmptyPull={() => refuse('table.pickFirst')}
          tilt={prefs.tilt}
          focusCard={focusCard}
          focusTick={focusTick}
          onFocusMove={(focus) => mapElement.current?.style.setProperty('--focus', focus.toFixed(2))}
          dealKey={game.deckCommit}
          labelFor={cardLabel}
          groupLabel={t('table.hand')}
        />

        <div className="rail">
          {/* The whole hand at a glance, for screens too narrow to lay it open: touch one to turn to it. */}
          <div
            className="hand-map"
            role="group"
            aria-label={t('table.map')}
            ref={mapElement}
            style={{ '--cards': hand.length } as CSSProperties}
            // Sliding along the strip turns through the hand, the same as sliding on the cards.
            onPointerMove={(event) => {
              if (event.buttons === 0 && event.pointerType === 'mouse') return;
              const box = event.currentTarget.getBoundingClientRect();
              const index = Math.floor(((event.clientX - box.left) / box.width) * hand.length);
              const card = hand[Math.min(hand.length - 1, Math.max(0, index))];
              if (card !== undefined && card !== focusCard) lookAt(card);
            }}
          >
            {/* The part of the hand that is open in the fan below. */}
            <span className="map-window" aria-hidden="true" />
            {hand.map((card) => (
              <button
                key={card}
                type="button"
                className="map-chip"
                data-red={suitOf(card) === 0 || suitOf(card) === 2 ? '' : undefined}
                data-on={held.includes(card) ? '' : undefined}
                aria-label={cardLabel(card)}
                aria-pressed={held.includes(card)}
                // The card may be shut away in the hand above: one touch here both picks it and turns to it.
                onClick={() => {
                  toggle(card);
                  lookAt(card);
                }}
              >
                <b>{RANK_LABELS[rankOf(card)]}</b>
                <SuitIcon suit={suitOf(card)} />
              </button>
            ))}
          </div>

          <div className="actions">
            <button
              type="button"
              className={`btn btn-pass ${myTurn && game.lastPlay && offers.length === 0 ? 'btn-primary' : 'btn-quiet'}`}
              onClick={pass}
              disabled={!myTurn || !game.lastPlay || game.hand.length === 0}
            >
              {t('table.pass')}
            </button>
            <button type="button" className="btn btn-plain btn-sort" onClick={() => setBySuit(!bySuit)}>
              {t(bySuit ? 'table.sortRank' : 'table.sortSuit')}
            </button>
            <button type="button" className="btn btn-quiet btn-hint" onClick={suggest} disabled={!myTurn || offers.length === 0}>
              {t('table.hint')}
            </button>
            <button type="button" className="btn btn-primary btn-play" onClick={() => play()} disabled={!verdict.ok || pending !== null}>
              {t('table.play')}
            </button>
          </div>
        </div>
      </section>

      <div className="effect-layer" ref={layer} aria-hidden="true" />
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
      {howToOpen && (
        <Sheet label={t('howto.open')} onClose={() => setHowToOpen(false)}>
          <HowTo onClose={() => setHowToOpen(false)} />
        </Sheet>
      )}
      {confirmLeave && (
        <Sheet alert label={t('room.leave')} onClose={() => setConfirmLeave(false)}>
          <p>{t(playsAlone(room) ? 'play.leaveAlone' : 'table.leaveWarn')}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-primary" onClick={() => setConfirmLeave(false)}>
              {t('table.leaveNo')}
            </button>
            <button type="button" className="btn btn-quiet" onClick={leave}>
              {t('room.leave')}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
