import type { ServerMsg } from '../shared/protocol.ts';

/**
 * Hands server messages on in order, but holds back the end of a game for a
 * moment. The server sends the winning play and the result together; without
 * the pause the result would replace the table before the last cards had been
 * seen landing or heard.
 */
export function createInbox(
  deliver: (msg: ServerMsg) => void,
  holdMs: number,
  later: (run: () => void, ms: number) => void = (run, ms) => void setTimeout(run, ms),
): (msg: ServerMsg) => void {
  let holding = false;
  let last: ServerMsg['t'] | null = null;
  const held: ServerMsg[] = [];

  return (msg) => {
    // A result that comes on its own is one the player was away for: nothing is on the table to be seen first.
    const justPlayed = last === 'game';
    last = msg.t;
    if (msg.t === 'gameOver' && justPlayed && !holding) {
      holding = true;
      later(() => {
        holding = false;
        for (const waiting of held.splice(0)) deliver(waiting);
      }, holdMs);
    }
    if (holding) held.push(msg);
    else deliver(msg);
  };
}
