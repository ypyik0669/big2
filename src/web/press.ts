/** A finger that has gone further than this was on its way somewhere. In CSS pixels. */
const SLIP_PX = 12;

/**
 * Presses a button in `area` the moment a finger lifts from it. `buttons` says which ones, as a selector.
 *
 * Phones send the click of a tap a little later, and not at all if another finger is on the screen, or on an
 * iPhone if the screen is touched again right after. At a table that happens all the time: one thumb passes
 * while the other looks through the hand.
 */
export function pressOnLift(area: EventTarget, buttons: string): () => void {
  /** Where each finger came down. */
  const downs = new Map<number, { x: number; y: number }>();

  const start = (event: Event) => {
    for (const touch of Array.from((event as TouchEvent).changedTouches)) downs.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
  };
  const cancel = (event: Event) => {
    for (const touch of Array.from((event as TouchEvent).changedTouches)) downs.delete(touch.identifier);
  };
  const end = (event: Event) => {
    for (const touch of Array.from((event as TouchEvent).changedTouches)) {
      const down = downs.get(touch.identifier);
      downs.delete(touch.identifier);
      // What scrolled cannot be prevented any more.
      if (!down || !event.cancelable) continue;
      if (Math.hypot(touch.clientX - down.x, touch.clientY - down.y) > SLIP_PX) continue;
      const button = (touch.target as Element).closest<HTMLElement>(buttons);
      if (!button) continue;
      // Or the browser's own click would press it, or what has taken its place by then, once more.
      event.preventDefault();
      button.click();
    }
  };

  area.addEventListener('touchstart', start, { passive: true });
  area.addEventListener('touchcancel', cancel);
  area.addEventListener('touchend', end);
  return () => {
    area.removeEventListener('touchstart', start);
    area.removeEventListener('touchcancel', cancel);
    area.removeEventListener('touchend', end);
  };
}
