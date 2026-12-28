import type { Card, ComboType, Rules } from '../engine/index.ts';
import type { GameView, RoomView } from '../shared/protocol.ts';
import { judgeSelection, suggestPlays } from './selection.ts';

/** The one line between the table and the hand: what the player needs to know right now. */
export interface StatusLine {
  /** Name of the wording. */
  key: string;
  /** Who it is about. */
  seat?: number;
  combo?: ComboType;
  n?: number;
  /** quiet: others are playing. act: something is expected. ready: the picked cards can go. bad: they cannot, and why. */
  tone: 'quiet' | 'act' | 'ready' | 'bad';
}

/** `offers` is how many plays the hand has right now, for callers that already know. */
export function statusLine(
  game: GameView,
  rules: Rules,
  picked: readonly Card[],
  offers: number = suggestPlays(game, rules).length,
): StatusLine {
  // The server leaves the turn with whoever played the last card.
  const out = game.counts.indexOf(0);
  if (out >= 0) return out === game.yourSeat ? { key: 'table.youOut', tone: 'act' } : { key: 'table.out', seat: out, tone: 'quiet' };

  if (game.turn !== game.yourSeat) return { key: game.lastPlay ? 'table.waiting' : 'table.leads', seat: game.turn, tone: 'quiet' };

  if (picked.length > 0) {
    const verdict = judgeSelection(game, rules, picked);
    if (verdict.ok) return { key: 'table.ready', combo: verdict.combo.type, tone: 'ready' };
    const line: StatusLine = { key: `table.bad.${verdict.reason}`, tone: 'bad' };
    return verdict.reason === 'wrong_count' ? { ...line, n: game.lastPlay!.cards.length } : line;
  }
  if (game.isOpening) return { key: 'table.opening', tone: 'act' };
  if (!game.lastPlay) return { key: 'table.yourLead', tone: 'act' };
  if (offers === 0) return { key: 'table.noPlay', tone: 'act' };
  return { key: 'table.beat', combo: game.lastPlay.type, tone: 'act' };
}

/** Room for a name in a line that also has to say something, in half-width characters. */
const NAME_ROOM = 14;

/** Cuts a long name so the rest of the line still fits. Chinese characters take twice the width of Latin ones. */
export function shorten(name: string, room = NAME_ROOM): string {
  const wide = (char: string) => (char > '\u2E7F' ? 2 : 1);
  const chars = [...name];
  if (chars.reduce((sum, char) => sum + wide(char), 0) <= room) return name;
  let used = 1;
  let kept = '';
  for (const char of chars) {
    used += wide(char);
    if (used > room) break;
    kept += char;
  }
  return `${kept}…`;
}

/** Nobody but bots sits with this player. If they leave, the table is over and the fee comes back. */
export const playsAlone = (room: RoomView | null): boolean => room !== null && room.seats.every((seat, index) => index === room.yourSeat || seat.kind !== 'human');
