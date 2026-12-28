import { useEffect, useRef } from 'react';

/** What a table needs to know of a finger that moves or lifts, wherever on the page that is heard. */
export type Finger = Pick<PointerEvent, 'pointerId' | 'type' | 'clientX' | 'clientY' | 'timeStamp'>;

/**
 * Follows fingers all over the page. A busy iPhone hands the rest of a touch to whatever is under the finger by
 * then, captured or not. A table that listened only to itself would take such a finger for still down, for ever,
 * and let no other on: at mahjong no tile could be thrown again.
 */
export function useFingers(move: (event: Finger) => void, end: (event: Finger) => void): void {
  const now = useRef({ move, end });
  now.current = { move, end };
  useEffect(() => {
    const onMove = (event: PointerEvent) => now.current.move(event);
    const onEnd = (event: PointerEvent) => now.current.end(event);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onEnd, true);
    window.addEventListener('pointercancel', onEnd, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onEnd, true);
      window.removeEventListener('pointercancel', onEnd, true);
    };
  }, []);
}

/**
 * The end of a finger that left without a word. A first finger that comes down while another still seems to be on
 * the table shows that it has: there is only ever one first finger.
 */
export const gone = (pointerId: number): Finger => ({ pointerId, type: 'pointercancel', clientX: 0, clientY: 0, timeStamp: 0 });

/** A press that begins on a button is the button's. Held by the table, its click would never reach it. */
export const onButton = (event: { target: EventTarget | null }): boolean => event.target instanceof Element && event.target.closest('button') !== null;

/** Keeps the rest of this touch coming to where it began, where the browser will. */
export function hold(element: Element, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // The finger is gone already. The page is about to hear of that.
  }
}
