import { among, fields, showTime, type Game } from '../game.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor, type BanluckEvent, type BanluckMove, type BanluckOptions, type BanluckState, type BanluckView } from './banluck.ts';
import { chooseBanluckMove } from './bot.ts';

export type { BanluckView } from './banluck.ts';

/** To look at two cards and say whether to run. */
const RUN_SECONDS = 6;
/** To look at a round that has ended. */
const ROUND_SECONDS = 6;

/** Ban Luck, 21点. */
export const banluck: Game<BanluckState, BanluckMove, BanluckOptions, BanluckView, BanluckEvent> = {
  id: 'banluck',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  pace: 1,
  readOptions(raw) {
    return { seconds: among(fields(raw).seconds, [10, 15, 25], 15) };
  },
  readMove(raw) {
    const { t, seat } = fields(raw);
    if (t === 'run' || t === 'stay' || t === 'draw' || t === 'stand' || t === 'openAll') return { t };
    return t === 'open' && typeof seat === 'number' ? { t, seat } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // Players take cards all at once, and nobody is told who has answered about running.
  turnOf: (state) => (state.phase === 'bank' ? state.banker : null),
  apply,
  auto,
  bot: (state, seat, random) => chooseBanluckMove(view(state, seat), random),
  view,
  // Never anything that depends on the cards: a clock that runs out early would give a hand away.
  seconds: ({ phase, options }) => (phase === 'run' ? RUN_SECONDS : (options.seconds ?? 15)),
  pause: ({ seq }) => (seq === 0 ? 0 : ROUND_SECONDS),
  // The deal ends with one's own last card, which is peeled up: left alone it turns over by itself, after about three seconds in all.
  shows: ({ happened }) => showTime(happened, { deal: 3, run: 0.6, void: 1.2, draw: 0.35, stand: 0.2, show: 0.6, pay: 0.35, even: 0.35 }),
  result,
};
