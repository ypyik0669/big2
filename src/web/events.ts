import type { Card, ComboType } from '../engine/index.ts';
import type { GameView } from '../shared/protocol.ts';

/**
 * What just happened at the table. The server sends whole snapshots; animation
 * and sound need the change between two of them.
 */
export type TableEvent =
  | { type: 'deal' }
  /** More than one move went by unseen (a reconnect): redraw without animating. */
  | { type: 'resync' }
  | { type: 'play'; seat: number; cards: Card[]; combo: ComboType; left: number }
  /** They have no cards left: the game is over. */
  | { type: 'out'; seat: number }
  | { type: 'pass'; seat: number }
  | { type: 'trickEnd'; leader: number }
  | { type: 'yourTurn' };

export function diffGame(prev: GameView | null, next: GameView): TableEvent[] {
  const gameOver = next.counts.some((count) => count === 0);
  const turnPrompt: TableEvent[] = next.turn === next.yourSeat && !gameOver ? [{ type: 'yourTurn' }] : [];

  if (!prev || prev.deckCommit !== next.deckCommit) {
    // Arriving in the middle of a game (a reload, a reconnect) is not a deal: nothing should be dealt or sounded.
    return [{ type: next.seq === 0 ? 'deal' : 'resync' }, ...turnPrompt];
  }
  if (next.seq === prev.seq) return [];
  if (next.seq !== prev.seq + 1) return [{ type: 'resync' }, ...turnPrompt];

  const events: TableEvent[] = [];
  const actor = prev.turn;
  if (next.lastPlay && next.counts[actor]! < prev.counts[actor]!) {
    const { cards, type } = next.lastPlay;
    events.push({ type: 'play', seat: actor, cards, combo: type, left: next.counts[actor]! });
    if (next.counts[actor] === 0) events.push({ type: 'out', seat: actor });
  } else {
    events.push({ type: 'pass', seat: actor });
    if (prev.lastPlay && !next.lastPlay) events.push({ type: 'trickEnd', leader: next.turn });
  }
  if (prev.turn !== next.yourSeat) events.push(...turnPrompt);
  return events;
}
