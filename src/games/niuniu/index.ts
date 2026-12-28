import { isCard } from '../../engine/cards.ts';
import { among, fields, showTime, type Game } from '../game.ts';
import { chooseNiuniuMove } from './bot.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor } from './niuniu.ts';
import type { NiuniuEvent, NiuniuMove, NiuniuOptions, NiuniuState, NiuniuView } from './niuniu.ts';

export type { NiuniuView } from './niuniu.ts';

/** To look at all hands, and at who pays whom. */
const ROUND_SECONDS = 7;

/** Niu Niu, 牛牛. */
export const niuniu: Game<NiuniuState, NiuniuMove, NiuniuOptions, NiuniuView, NiuniuEvent> = {
  id: 'niuniu',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  // Bots see their passport at once. They have to take about as long as people do, or nobody else would ever be first.
  pace: 4,
  readOptions(raw) {
    const { swap, specials, seconds } = fields(raw);
    return { swap: among(swap, [true, false], true), specials: among(specials, [true, false], true), seconds: among(seconds, [10, 15, 25], 15) };
  },
  readMove(raw) {
    const { t, cards, late } = fields(raw);
    if (t === 'none') return { t };
    if (t !== 'passport' || !Array.isArray(cards) || cards.length !== 3 || !cards.every(isCard)) return null;
    return late === true ? { t, cards, late } : { t, cards };
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // Everybody looks at the same time. Who is ready is in the view.
  turnOf: () => null,
  apply,
  auto,
  bot: (state, seat) => chooseNiuniuMove(view(state, seat)),
  view,
  seconds: ({ options }) => options.seconds ?? 15,
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  // Only a deal is followed by questions.
  shows: ({ happened }) => showTime(happened, { round: 0.6, deal: 0.3 }),
  result,
};
