import { isCard, type Card } from '../../engine/cards.ts';
import { among, fields, showTime, type Game } from '../game.ts';
import { chooseThirteenMove } from './bot.ts';
import { apply, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, SIZES, view, waitingFor } from './thirteen.ts';
import type { Row, ThirteenEvent, ThirteenMove, ThirteenOptions, ThirteenState } from './thirteen.ts';

export { suggest } from './bot.ts';
export type ThirteenView = ReturnType<typeof view>;

/** To see the rows turned up one after the other, and what everybody gets for them. */
const ROUND_SECONDS = 12;

const isRow = (row: Row, cards: unknown): cards is Card[] => Array.isArray(cards) && cards.length === SIZES[row] && cards.every(isCard);

/** Thirteen Cards, 十三张 or 罗宋. */
export const thirteen: Game<ThirteenState, ThirteenMove, ThirteenOptions, ThirteenView, ThirteenEvent> = {
  id: 'thirteen',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  // People take a minute. Bots that were ready at once would make them feel slow.
  pace: 5,
  readOptions: (raw) => ({ seconds: among(fields(raw).seconds, [45, 75, 120], 75) }),
  readMove(raw) {
    const { t, front, middle, back } = fields(raw);
    if (t === 'special') return { t };
    return t === 'arrange' && isRow('front', front) && isRow('middle', middle) && isRow('back', back) ? { t, front, middle, back } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // Everybody arranges at the same time.
  turnOf: () => null,
  apply,
  // A hand that is not arranged would lose everything, so it is arranged as well as a bot can.
  auto: ({ hands }, seat) => chooseThirteenMove(hands[seat]!),
  bot: ({ hands }, seat) => chooseThirteenMove(hands[seat]!),
  view,
  seconds: ({ options }) => options.seconds,
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  shows: ({ happened }) => showTime(happened, { deal: 1.8 }),
  result,
};
