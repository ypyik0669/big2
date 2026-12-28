import { fields, showTime, type Game } from '../game.ts';
import { chooseSangongMove } from './bot.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor } from './sangong.ts';
import type { SangongEvent, SangongMove, SangongOptions, SangongState, SangongView } from './sangong.ts';

export type { SangongView } from './sangong.ts';

const CHOICE_SECONDS = 10;
/** To look at all hands, and at who pays whom. */
const ROUND_SECONDS = 7;

/** San Gong, 三公. */
export const sangong: Game<SangongState, SangongMove, SangongOptions, SangongView, SangongEvent> = {
  id: 'sangong',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  pace: 1.5,
  readOptions: () => ({}),
  readMove(raw) {
    const { t, times } = fields(raw);
    return t === 'choose' && (times === 1 || times === 2) ? { t, times } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // Everybody chooses at the same time. Who is ready is in the view.
  turnOf: () => null,
  apply,
  auto,
  bot: (state, seat) => chooseSangongMove(view(state, seat)),
  view,
  seconds: () => CHOICE_SECONDS,
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  // Only a deal is followed by questions.
  shows: ({ happened }) => showTime(happened, { round: 0.6, deal: 0.3 }),
  result,
};
