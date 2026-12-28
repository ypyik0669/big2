import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { Card, ComboType } from '../../engine/index.ts';
import { calm } from '../calm.ts';
import { CARD_GAP_MS, CARD_STEP, FLIGHT_MS, flightFrames, type Pose } from '../flight.ts';
import { CardFace } from './CardView.tsx';

/** One play lying on the table. */
export interface PilePlay {
  id: number;
  seat: number;
  cards: Card[];
  type: ComboType;
  /** Where each card was on the screen when it was let go, or null if it was here before we looked. */
  from: Pose[] | null;
  /** How it came to rest: thrown cards never land square. Degrees, and shares of a card's width. */
  tilt: number;
  shiftX: number;
  shiftY: number;
}

/** Where an element's middle is on the screen, how it is turned and how wide it looks. For things moved about flat. */
export function poseOf(element: HTMLElement): Pose {
  const box = element.getBoundingClientRect();
  const { a, b } = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    rotate: (Math.atan2(b, a) * 180) / Math.PI,
    width: element.offsetWidth * Math.hypot(a, b),
  };
}

/** The cards of one play. They fly in from the hand they came from, then lie where they landed. */
export function PlayedCards({ play, top }: { play: PilePlay; top: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  const along = (i: number) => (i - (play.cards.length - 1) / 2) * CARD_STEP;

  useLayoutEffect(() => {
    const { from } = play;
    if (!from || calm()) return;
    // The row has no size of its own: it is the point the cards lie around.
    const middle = row.current!.getBoundingClientRect();
    [...row.current!.children].forEach((child, i) => {
      const card = child as HTMLElement;
      const width = card.offsetWidth;
      const start = from[i] ?? from[0]!;
      const frames = flightFrames(
        { ...start, x: start.x - middle.x, y: start.y - middle.y },
        { along: along(i) * width, tilt: play.tilt, shiftX: play.shiftX * width, shiftY: play.shiftY * width, width },
      );
      card.animate(frames, { duration: FLIGHT_MS, delay: i * CARD_GAP_MS, fill: 'backwards' });
    });
  }, []);

  return (
    <div
      ref={row}
      className="pile-play"
      data-top={top ? '' : undefined}
      style={{ '--tilt': `${play.tilt}deg`, '--shift-x': play.shiftX, '--shift-y': play.shiftY } as CSSProperties}
    >
      {play.cards.map((card, i) => (
        <span key={card} className="card" style={{ '--along': along(i) } as CSSProperties}>
          <CardFace card={card} />
        </span>
      ))}
    </div>
  );
}
