/**
 * Smooth matters more than sharp. A phone that cannot keep up with its own screen while something moves on the table
 * gets a picture with fewer pixels, one step at a time, and never goes back up.
 *
 * Late is late against the screen's own rhythm, not against a number: a phone in Low Power Mode shows thirty pictures a
 * second by its own choice, and is not slow for that. What the rhythm is shows while the table stands still: frames
 * come and nothing is drawn, so nothing of ours can hold them up.
 */

/** Pixels of the screen for one of the page. Sharpest first. */
export const SHARPNESS = [2, 1.5, 1.15, 0.9];
/** Sixty pictures a second on a screen that could show twice as many is not slow: never late under this many ms. */
const NEVER_LATE_MS = 26;
/** Late: this many of the screen's own frames for one picture. */
const LATE = 1.5;
/** Longer than this is a pause of the page, not slow drawing. */
const PAUSE_MS = 200;
/** This many late pictures more than good ones, each good one counting 0.6, and it goes one step down. */
const ENOUGH = 40;
/** The last gaps between frames at a table that stood still. The third shortest of them is taken for the screen's rhythm: one or two odd ones do not change it. */
const QUIET_KEPT = 12;
const QUIET_NEEDED = 8;
/** For so many frames at most the ladder listens to the screen by itself. */
const LISTENS = 40;

export class Ladder {
  /** How far down it has come: the place in `SHARPNESS`. */
  step = 0;
  private slow = 0;
  private readonly quiet: number[] = [];
  private rhythm: number | null = null;
  private listening = false;
  /** A picture has been drawn in one of the last two frames: what the screen does then says nothing about the screen. */
  private drawn = 0;

  /**
   * A frame has come, `gap` ms after the one before.
   * `worked`: a picture was drawn in the one before, so that the gap may be of our own making.
   * `busy`: something moves on the table, and this one is drawn.
   * True: one step less sharp from now on.
   */
  frame(gap: number, worked: boolean, busy: boolean): boolean {
    if (gap > PAUSE_MS) return false;
    if (!worked) {
      this.quiet.push(gap);
      if (this.quiet.length > QUIET_KEPT) this.quiet.shift();
      if (this.quiet.length >= QUIET_NEEDED) this.rhythm = [...this.quiet].sort((a, b) => a - b)[2]!;
    }
    // Before the table has stood still for a moment nobody knows what the screen can do.
    if (!busy || !worked || this.rhythm === null) return false;
    const late = gap > Math.max(NEVER_LATE_MS, this.rhythm * LATE);
    this.slow = Math.min(ENOUGH, Math.max(0, this.slow + (late ? 1 : -0.6)));
    if (this.slow < ENOUGH || this.step === SHARPNESS.length - 1) return false;
    this.slow = 0;
    this.step++;
    return true;
  }

  /**
   * Listens to the screen for a moment, while nothing is drawn. A table tells the ladder about every frame by itself,
   * but what lies over the flat table of Big 2 only runs while something comes down on it, and would never find out
   * what the screen can do.
   */
  listen() {
    if (this.listening || this.rhythm !== null) return;
    this.listening = true;
    let before: number | null = null;
    let left = LISTENS;
    const frame = (now: number) => {
      // The first one comes whenever it comes: it says when listening began, nothing more.
      if (before !== null && this.drawn-- <= 0) this.frame(now - before, false, false);
      before = now;
      if (--left > 0 && this.rhythm === null) requestAnimationFrame(frame);
      else this.listening = false;
    };
    requestAnimationFrame(frame);
  }
  /** A table has drawn a picture in this frame. */
  drew() {
    this.drawn = 2;
  }
}

/** One for the whole page: what one table has learnt is where the next one begins. */
export const ladder = new Ladder();
