import { among, fields, showTime, type Game } from '../game.ts';
import { choosePokdengMove } from './bot.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor, type PokdengEvent, type PokdengMove, type PokdengOptions, type PokdengState, type PokdengView } from './pokdeng.ts';

export type { PokdengView } from './pokdeng.ts';

/** To look at a round that has ended. */
const ROUND_SECONDS = 6;

/** Pok Deng, 89点. */
export const pokdeng: Game<PokdengState, PokdengMove, PokdengOptions, PokdengView, PokdengEvent> = {
  id: 'pokdeng',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  pace: 1,
  readOptions(raw) {
    return { seconds: among(fields(raw).seconds, [10, 15, 25], 15) };
  },
  readMove(raw) {
    const { t, seat } = fields(raw);
    if (t === 'draw' || t === 'stand' || t === 'openAll') return { t };
    return t === 'open' && typeof seat === 'number' ? { t, seat } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // Players take their cards all at once.
  turnOf: (state) => (state.phase === 'bank' ? state.banker : null),
  apply,
  auto,
  bot: (state, seat) => choosePokdengMove(view(state, seat)),
  view,
  seconds: ({ options }) => options.seconds ?? 15,
  pause: ({ seq }) => (seq === 0 ? 0 : ROUND_SECONDS),
  shows: ({ happened }) => showTime(happened, { deal: 1.6, draw: 0.35, stand: 0.2, show: 0.6, pay: 0.35, even: 0.35 }),
  result,
};
