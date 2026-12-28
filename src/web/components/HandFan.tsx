import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { Card } from '../../engine/index.ts';
import { calm } from '../calm.ts';
import { fanLayout, focusFromPointer, focusFromTilt, springStep, type FanCard, type FanMetrics } from '../fan.ts';
import { sound } from '../sound.ts';
import { motion } from '../motion.ts';
import { letGo, touchDown, touchMove, wouldThrow, type Found, type Touch } from '../touch.ts';
import { CardFace } from './CardView.tsx';

interface HandFanProps {
  /** Cards in the order they are held. */
  cards: Card[];
  selected: Card[];
  onToggle(card: Card): void;
  /** Cards were thrown: the picked ones, or one pulled straight out of the hand. They are still where the finger left them. */
  onThrow(cards: Card[]): void;
  /** Whether these cards could be played now. Those that could not are held back when they are pulled. */
  canPlay(cards: readonly Card[]): boolean;
  /** Told when letting go would throw, and when it would not any more. */
  onArmed(armed: boolean): void;
  /** The player swiped up, but no card was picked and none was under the finger. */
  onEmptyPull(): void;
  /** Look through the hand by tilting the device. */
  tilt: boolean;
  /** A card to bring into the open part of the hand, such as the first card of a suggested play. */
  focusCard?: Card | null;
  /** Changes each time a card is asked for, so asking for the same card twice works. */
  focusTick?: number;
  /** Told where the focus is, in cards from the left, as it moves. */
  onFocusMove?(focus: number): void;
  /** Changes when a new hand is dealt, which replays the opening of the fan. */
  dealKey: string;
  labelFor(card: Card): string;
  groupLabel: string;
}

/** Where attention rests on a fresh hand: the first few cards are clear, the rest trail off. */
const RESTING_FOCUS = 2;
/** How far a picked card is pulled up, as a share of its height. */
const SELECTED_LIFT = 0.15;
const CARD_RATIO = 1.42;
/** From this width up, a screen has room to lay the whole hand open. */
const ROOMY_SCREEN = 560;
/** How many card widths a screen is shared into: one card, twelve readable strips, and room to open further at the focus. */
const ROOMY_WIDTH_IN_CARDS = 4.4;
/** Room kept at each side of a hand as wide as the screen, as a share of a card. */
const EDGE_ROOM = 0.03;
/** How much wider than a narrow screen the hand is, as a share of a card: more than a hand can show at once. */
const EDGE_BLEED = 0.5;
/** Cards far from the focus sit a little smaller, as if further back in the hand. */
const FAR_SCALE = 0.9;
/** How far cards that cannot be played give when they are pulled, in pixels: enough to feel that they are stuck. */
const HELD_BACK = 34;
/** Cards pulled together close up around the finger over this distance. */
const GATHER = 110;
/** How long the cards take to glide to a new place. */
const SETTLE_MS = 300;
/** How deep into shadow the furthest cards fall. */
const FAR_SHADE = 0.36;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * The hand, held the way a person holds thirteen cards: too many to see at once.
 * A few around the focus are open enough to read; sliding a finger across the
 * hand, or leaning the device, moves the focus and pushes the others aside.
 *
 * Card positions are written straight to the DOM on every animation frame, so
 * scrubbing stays smooth without re-rendering React.
 */
export function HandFan({ cards, selected, onToggle, onThrow, canPlay, onArmed, onEmptyPull, tilt, focusCard, focusTick, onFocusMove, dealKey, labelFor, groupLabel }: HandFanProps) {
  const root = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<Card, HTMLButtonElement>());
  const live = useRef({
    cards,
    selected,
    metrics: { width: 0, cardWidth: 0, padding: 12 } as FanMetrics,
    focus: RESTING_FOCUS,
    focusVelocity: 0,
    target: RESTING_FOCUS,
    /** 0 = hand closed into a stack, 1 = fanned open. */
    spread: 0,
    spreadVelocity: 0,
    spreadTarget: 1,
    layout: [] as FanCard[],
    frame: 0,
    lastTime: 0,
    lastTick: -1,
    lastTickAt: 0,
    touching: false,
    /** The cards a finger is pulling out of the hand, and how far it has them. */
    pull: null as { by: number; cards: Card[]; x: number; up: number } | null,
    armed: false,
    settleTimer: 0,
  });
  live.current.cards = cards;
  live.current.selected = selected;

  /** Writes the current geometry to the cards. */
  const paint = () => {
    const state = live.current;
    const { metrics, focus, spread } = state;
    if (metrics.width === 0) return;
    const layout = fanLayout(state.cards.length, focus, metrics);
    state.layout = layout;
    const middle = (metrics.width - metrics.cardWidth) / 2;
    const cardHeight = metrics.cardWidth * CARD_RATIO;
    const { pull } = state;
    const pulled = pull ? pull.cards.map((card) => layout[state.cards.indexOf(card)]).filter((place) => place !== undefined) : [];
    const gathered = pull && pulled.length > 1 ? clamp(pull.up / GATHER, 0, 1) : 0;
    const gatherAt = pulled.reduce((sum, place) => sum + place.x, 0) / (pulled.length || 1);

    state.cards.forEach((card, i) => {
      const element = elements.current.get(card);
      const place = layout[i];
      if (!element || !place) return;
      let x = middle + (place.x - middle) * spread;
      let rotate = place.rotate * spread;
      const picked = state.selected.includes(card);
      const k = pull ? pull.cards.indexOf(card) : -1;
      // A picked card is pulled up and forward where it can be seen, wherever the focus is.
      const clarity = picked || k >= 0 ? 1 : place.clarity;
      let lift = picked ? cardHeight * SELECTED_LIFT : 0;
      if (pull && k >= 0) {
        // Cards pulled together close up into a small fan of their own, ready to be thrown as one.
        const fromMiddle = k - (pull.cards.length - 1) / 2;
        x += (gatherAt + fromMiddle * metrics.cardWidth * 0.3 - x) * gathered + pull.x;
        rotate += (fromMiddle * 4 - rotate) * gathered;
        lift += pull.up;
      }
      const sink = (1 - clarity) * cardHeight * 0.07;
      const scale = FAR_SCALE + (1 - FAR_SCALE) * clarity;
      element.style.transform =
        `translate3d(${x.toFixed(2)}px, ${((place.y + sink) * spread - lift).toFixed(2)}px, 0) ` +
        `rotate(${rotate.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      element.style.zIndex = String(i + 1);
      element.style.setProperty('--dim', ((1 - clarity) * FAR_SHADE).toFixed(3));
      element.style.setProperty('--clarity', clarity.toFixed(3));
    });
    onFocusMove?.(focus);
    root.current?.style.setProperty('--sheen', (state.cards.length > 1 ? focus / (state.cards.length - 1) : 0.5).toFixed(3));

    // A soft flick each time the focus crosses onto another card.
    const over = Math.round(focus);
    if (over !== state.lastTick) {
      const now = performance.now();
      if (state.lastTick >= 0 && spread > 0.95 && now - state.lastTickAt > 28) {
        sound.play('tick');
        state.lastTickAt = now;
      }
      state.lastTick = over;
    }
  };

  const tick = (time: number) => {
    const state = live.current;
    const dt = state.lastTime ? Math.min(64, time - state.lastTime) : 16;
    state.lastTime = time;
    // Where less motion is wanted the hand is simply where it is going, without the glide there.
    const still = calm();
    const focus = still ? { value: state.target, velocity: 0 } : springStep(state.focus, state.focusVelocity, state.target, dt);
    const spread = still ? { value: state.spreadTarget, velocity: 0 } : springStep(state.spread, state.spreadVelocity, state.spreadTarget, dt * 0.55);
    state.focus = focus.value;
    state.focusVelocity = focus.velocity;
    state.spread = spread.value;
    state.spreadVelocity = spread.velocity;
    paint();

    const settled =
      Math.abs(state.target - state.focus) < 0.002 &&
      Math.abs(state.focusVelocity) < 0.01 &&
      Math.abs(state.spreadTarget - state.spread) < 0.002 &&
      Math.abs(state.spreadVelocity) < 0.01;
    if (settled) {
      state.focus = state.target;
      state.spread = state.spreadTarget;
      state.frame = 0;
      state.lastTime = 0;
      paint();
    } else {
      state.frame = requestAnimationFrame(tick);
    }
  };
  const wake = () => {
    if (!live.current.frame) live.current.frame = requestAnimationFrame(tick);
  };
  /** Lets the cards glide to where the next paint puts them, instead of jumping. */
  const settle = () => {
    root.current!.classList.add('settling');
    window.clearTimeout(live.current.settleTimer);
    live.current.settleTimer = window.setTimeout(follow, SETTLE_MS);
  };
  /** The cards go exactly where they are put again. Under a finger they must not lag behind it. */
  const follow = () => {
    window.clearTimeout(live.current.settleTimer);
    root.current?.classList.remove('settling');
  };
  const aim = (focus: number) => {
    live.current.target = clamp(focus, 0, Math.max(0, live.current.cards.length - 1));
    wake();
  };

  // Size the hand to the screen. The card size comes from the screen, and the hand is then kept
  // only a few cards wide, so thirteen cards always crowd each other, on a phone or a tablet.
  useLayoutEffect(() => {
    const element = root.current!;
    const space = element.parentElement!;
    const measure = () => {
      // The space around the hand, not the hand itself: the hand's own width is set from it.
      const available = space.clientWidth;
      const tallest = window.innerHeight * 0.25;
      // Where there is room to lay all thirteen open they are: nothing is hidden that could be shown.
      // A phone held upright has none, so there the cards are big, a few are open and the rest are held closed.
      const roomy = available >= ROOMY_SCREEN || tallest <= available / ROOMY_WIDTH_IN_CARDS;
      const cardWidth = Math.round(
        clamp(Math.min(tallest, roomy ? available / ROOMY_WIDTH_IN_CARDS : available * 0.4), 72, 240),
      );
      const width = roomy ? Math.min(available, Math.round(cardWidth * 5.6)) : available;
      element.style.width = `${width}px`;
      live.current.metrics = {
        width,
        cardWidth,
        padding: Math.round(cardWidth * (roomy ? 0.12 : EDGE_ROOM)),
        bleed: roomy ? 0 : Math.round(cardWidth * EDGE_BLEED),
      };
      // The player's side of the table is laid out in shares of the card size, so it needs it too.
      space.parentElement!.style.setProperty('--cw', `${cardWidth}px`);
      paint();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(space);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      cancelAnimationFrame(live.current.frame);
      window.clearTimeout(live.current.settleTimer);
      live.current.frame = 0;
    };
  }, []);

  // A new deal: close the hand, then fan it open.
  useLayoutEffect(() => {
    const state = live.current;
    state.spread = 0;
    state.spreadVelocity = 0;
    state.focus = state.target = Math.min(RESTING_FOCUS, Math.max(0, state.cards.length - 1));
    state.lastTick = -1;
    paint();
    const timer = window.setTimeout(wake, 260);
    return () => window.clearTimeout(timer);
  }, [dealKey]);

  // Cards played, re-sorted, picked or put back: glide to the new places. Keyed on what the cards
  // are, not on the arrays, which are rebuilt on every render: a glide that restarted on each
  // render would never end, and its easing would then drag behind the finger while browsing.
  const held = `${cards.join(',')}|${selected.join(',')}`;
  useLayoutEffect(() => {
    const state = live.current;
    state.target = clamp(state.target, 0, Math.max(0, cards.length - 1));
    state.focus = clamp(state.focus, 0, Math.max(0, cards.length - 1));
    settle();
    paint();
  }, [held]);

  // Bring a suggested card to where it can be seen.
  useEffect(() => {
    if (focusCard == null) return;
    const index = live.current.cards.indexOf(focusCard);
    if (index < 0) return;
    aim(index);
  }, [focusCard, focusTick]);

  // Leaning the device moves the focus on from wherever it is. A finger on the hand has the last word.
  useEffect(() => {
    if (!tilt) return;
    return motion.onLean((changeDeg) => {
      const state = live.current;
      if (changeDeg !== 0 && !state.touching) aim(focusFromTilt(changeDeg, state.target, state.cards.length));
    });
  }, [tilt]);

  // --- Touch and mouse ---

  /** Every finger on the hand, by its pointer id: two thumbs can pick two cards at once. */
  const touches = useRef(new Map<number, Touch>());

  const cardAt = (target: Element | EventTarget | null): Card | null => {
    const holder = (target as Element | null)?.closest<HTMLElement>('[data-card]');
    return holder && root.current!.contains(holder) ? Number(holder.dataset.card) : null;
  };
  const found = (touch: Touch): Found => {
    const { selected } = live.current;
    return { picks: selected.length > 0, onPicked: touch.card !== null && selected.includes(touch.card) };
  };
  /** What a finger pulling upwards has hold of: whatever is picked, or else the card under it. */
  const inHand = (touch: Touch): Card[] => {
    const { cards, selected } = live.current;
    if (selected.length > 0) return cards.filter((card) => selected.includes(card));
    return touch.card === null ? [] : [touch.card];
  };
  const arm = (armed: boolean) => {
    if (live.current.armed === armed) return;
    live.current.armed = armed;
    if (armed) {
      sound.play('pick');
      navigator.vibrate?.(8);
    }
    onArmed(armed);
  };
  const pullCards = (id: number, touch: Touch) => {
    const state = live.current;
    if (state.pull && state.pull.by !== id) return;
    if (!state.pull) follow();
    const up = touch.startY - touch.y;
    const down = up < 0;
    // Pushed down, only the picked card under the finger goes back into the hand.
    const cards = down ? (found(touch).onPicked ? [touch.card!] : []) : inHand(touch);
    const free = !down && cards.length > 0 && canPlay(cards);
    const reach = down ? Math.max(up, -state.metrics.cardWidth * CARD_RATIO * SELECTED_LIFT) : free ? up : HELD_BACK * (1 - Math.exp(-up / HELD_BACK));
    state.pull = { by: id, cards, x: (touch.x - touch.startX) * (free ? 0.8 : 0.15), up: reach };
    arm(free && wouldThrow(touch, found(touch)));
    paint();
  };
  const dropCards = () => {
    if (!live.current.pull) return;
    live.current.pull = null;
    arm(false);
    settle();
    paint();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // The first finger to come down. One that still seems to be on the hand has left without a word.
    if (event.isPrimary) {
      touches.current.clear();
      dropCards();
    }
    touches.current.set(event.pointerId, touchDown(cardAt(event.target), event.clientX, event.clientY, event.timeStamp));
    live.current.touching = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The finger is gone already. The page is about to hear of that.
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    const id = event.pointerId;
    const before = touches.current.get(id);
    if (!before) return;
    const touch = touchMove(before, event.clientX, event.clientY, event.timeStamp);
    // It slid along the hand and then pulled: what it has hold of is the card it stopped at.
    if (touch.turned && !before.turned) touch.card = cardAt(document.elementFromPoint(touch.startX, touch.startY));
    touches.current.set(id, touch);
    if (touch.kind === 'pull') {
      pullCards(id, touch);
    } else if (touch.kind === 'slide') {
      if (before.kind === 'pull' && live.current.pull?.by === id) dropCards();
      else if (before.kind !== 'slide') follow();
      const left = root.current!.getBoundingClientRect().left;
      aim(focusFromPointer(event.clientX - left, live.current.cards.length, live.current.metrics));
    }
  };

  /** A finger lifted, or was taken away: a call came in, or the system used it for something else. */
  const onPointerEnd = (event: PointerEvent) => {
    const id = event.pointerId;
    const last = touches.current.get(id);
    if (!last) return;
    // The way to where it lifted may not have been told.
    if (event.type === 'pointerup' && (event.clientX !== last.x || event.clientY !== last.y)) onPointerMove(event);
    const touch = touches.current.get(id)!;
    touches.current.delete(id);
    const state = live.current;
    state.touching = touches.current.size > 0;
    const pulling = state.pull?.by === id;
    const outcome = event.type === 'pointerup' && (touch.kind !== 'pull' || pulling) ? letGo(touch, found(touch), event.timeStamp) : 'nothing';
    const { card } = touch;

    if (outcome === 'throw') onThrow(inHand(touch));
    else if ((outcome === 'pick' || outcome === 'putBack') && card !== null) onToggle(card);
    else if (outcome === 'tap' && card !== null) {
      const index = state.cards.indexOf(card);
      // A card that is squeezed shut cannot be picked reliably: open the hand there first.
      if (state.layout[index]?.readable || state.selected.includes(card)) onToggle(card);
      else if (index >= 0) aim(index);
    } else if (pulling && inHand(touch).length === 0 && touch.startY - touch.y > HELD_BACK) onEmptyPull();
    if (pulling) dropCards();
  };

  // A busy iPhone hands the rest of a touch to whatever is under the finger by then, captured or not.
  // So a finger that came down on the hand is followed all over the page.
  const follower = useRef({ onPointerMove, onPointerEnd });
  follower.current = { onPointerMove, onPointerEnd };
  useEffect(() => {
    const move = (event: PointerEvent) => follower.current.onPointerMove(event);
    const end = (event: PointerEvent) => follower.current.onPointerEnd(event);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    };
  }, []);

  return (
    <div className="fan-space">
      <div
        ref={root}
        className="fan"
        role="group"
        aria-label={groupLabel}
        onPointerDown={onPointerDown}
      >
        {cards.map((card, index) => (
          <button
            key={card}
            type="button"
            className="card fan-card"
            data-card={card}
            aria-pressed={selected.includes(card)}
            aria-label={labelFor(card)}
            ref={(element) => {
              if (element) elements.current.set(card, element);
              else elements.current.delete(card);
            }}
            // Pointer taps are handled above; this is for the keyboard and switch access.
            onClick={(event) => {
              if (event.detail === 0) onToggle(card);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) aim(index);
            }}
          >
            <CardFace card={card} />
          </button>
        ))}
      </div>
    </div>
  );
}
