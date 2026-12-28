/**
 * A phone that is short of memory takes the picture of a table away, and now and then does not give it back
 * (`Stage.onGone`). Then whatever shows the table puts it up afresh, which gets it a new picture. Should that one go
 * too within this time, the phone has none to give, and to ask again every few seconds would only make things worse.
 */
const ONCE_IN_MS = 60_000;
let last = -Infinity;

/** The phone has no picture to give to a table: whoever catches this says so, in place of the table. */
export class NoPicture extends Error {}

/** True: put it up afresh. False: that has just been tried. One count for the whole page, whatever it was that was put up. */
export function mayPutUpAfresh(now: number = performance.now()): boolean {
  if (now - last < ONCE_IN_MS) return false;
  last = now;
  return true;
}
