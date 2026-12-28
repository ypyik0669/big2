import { among, fields, showTime, type Game } from '../game.ts';
import { choosePokerMove } from './bot.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor, type PokerEvent, type PokerMove, type PokerOptions, type PokerState, type PokerView } from './poker.ts';

export type { PokerView } from './poker.ts';

/** To see who had what, and where the points went. */
const ROUND_SECONDS = 6;

/** Poker, 德州扑克, for points that are gone when the session is over. */
export const poker: Game<PokerState, PokerMove, PokerOptions, PokerView, PokerEvent> = {
  id: 'poker',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 5 },
  pace: 1,
  readOptions: (raw) => ({ seconds: among(fields(raw).seconds, [15, 20, 30], 20) }),
  readMove(raw) {
    const { t, to } = fields(raw);
    if (t === 'fold' || t === 'check' || t === 'call') return { t };
    return t === 'raise' && typeof to === 'number' ? { t, to } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  turnOf: (state) => (state.phase === 'play' ? state.turn : null),
  apply,
  auto,
  bot: (state, seat, random) => choosePokerMove(view(state, seat), random),
  view,
  seconds: ({ options }) => options.seconds,
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  shows: ({ happened }) => showTime(happened, { double: 1, deal: 1.2, put: 0.4, check: 0.3, fold: 0.4, back: 0.4, table: 1 }),
  result,
};
