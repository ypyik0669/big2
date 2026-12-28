import { useEffect, useRef, type RefObject } from 'react';

/**
 * Where Tab goes among the things of a sheet that can hold the focus: round and round, and never out to what lies
 * behind it. Null: the browser's own next stop is inside. 'stay': there is nowhere to go.
 */
export function tabStop<T>(stops: readonly T[], at: T | null, back: boolean): T | 'stay' | null {
  if (stops.length === 0) return 'stay';
  const index = at === null ? -1 : stops.indexOf(at);
  // From the sheet itself, or from something behind it.
  if (index === -1) return back ? stops.at(-1)! : stops[0]!;
  if (back && index === 0) return stops.at(-1)!;
  if (!back && index === stops.length - 1) return stops[0]!;
  return null;
}

interface Around<T> {
  /** No other sheet lies over this one. */
  front: boolean;
  /** Missing where a sheet has to be answered with one of its own buttons. */
  close?: (() => void) | undefined;
  stops(): readonly T[];
  /** What holds the focus, if it is one of the sheet's own things. */
  at: T | null;
  focus?(stop: T): void;
}
/** What a key does while a sheet is open. 'taken': the sheet has dealt with it, and nothing behind it gets to. */
export function keyIn<T>({ key, shiftKey }: { key: string; shiftKey: boolean }, { front, close, stops, at, focus }: Around<T>): 'taken' | 'left' {
  if (!front) return 'left';
  if (key === 'Escape') {
    close?.();
    return close ? 'taken' : 'left';
  }
  if (key !== 'Tab') return 'left';
  const to = tabStop(stops(), at, shiftKey);
  if (to === null) return 'left';
  if (to !== 'stay') focus?.(to as T);
  return 'taken';
}

/** How long after a press a sheet that opens is taken to have been opened by it. */
const PRESS_OPENS_MS = 1000;
/**
 * What the focus goes back to when a sheet has gone: what was pressed to open it. On a phone a tap does not move the
 * focus, so what holds the focus may be something else, or nothing. A sheet that came by itself goes back to whatever
 * held the focus.
 */
export const cameFrom = <T>(focused: T | null, pressed: { what: T; at: number } | null, now: number): T | null =>
  pressed && now - pressed.at < PRESS_OPENS_MS ? pressed.what : focused;

const CAN_HOLD_FOCUS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';
/** The sheets that are open, the one in front last. */
const open: Element[] = [];
/** The last thing that was pressed, and when. */
let pressed: { what: HTMLElement; at: number } | null = null;
if (typeof document !== 'undefined')
  document.addEventListener(
    'click',
    ({ target }) => {
      const what = target instanceof Element ? target.closest<HTMLElement>(CAN_HOLD_FOCUS) : null;
      pressed = what ? { what, at: performance.now() } : null;
    },
    true,
  );

/**
 * What every sheet and dialog does for keys and for those who listen: the focus goes into it when it opens and stays
 * in it, Escape closes it where it can be closed, and when it has gone the focus is back where it was.
 */
export function useDialog<T extends HTMLElement>(onClose?: () => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const held = document.activeElement;
    const before = cameFrom(held instanceof HTMLElement && held !== document.body ? held : null, pressed, performance.now());
    open.push(dialog);
    // A field that asks for the focus itself has it already.
    if (!dialog.contains(document.activeElement)) {
      if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    }
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const did = keyIn(event, {
        front: open.at(-1) === dialog,
        close: close.current,
        stops: () => [...dialog.querySelectorAll<HTMLElement>(CAN_HOLD_FOCUS)].filter((one) => one.getClientRects().length > 0),
        at: active instanceof HTMLElement && active !== dialog && dialog.contains(active) ? active : null,
        focus: (stop) => stop.focus(),
      });
      if (did === 'left') return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      open.splice(open.lastIndexOf(dialog), 1);
      // Unless the player has gone somewhere else in the meantime.
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body || dialog.contains(now))) before.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
