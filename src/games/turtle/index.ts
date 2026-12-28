import { fields, showTime, type Game } from '../game.ts';
import { chooseTurtleMove } from './bot.ts';
import {
  apply,
  auto,
  create,
  deal,
  MAX_SEATS,
  MIN_SEATS,
  needsDeal,
  result,
  turnOf,
  view,
  waitingFor,
  type TurtleEvent,
  type TurtleMove,
  type TurtleOptions,
  type TurtleState,
} from './turtle.ts';

export type TurtleView = ReturnType<typeof view>;

const DRAW_SECONDS = 10;
/** To put one's cards in order before somebody draws from them. */
const HOLD_SECONDS = 5;
/** To see who was left with the turtle. */
const ROUND_SECONDS = 7;

/** Old Maid with a turtle, 抽乌龟. */
export const turtle: Game<TurtleState, TurtleMove, TurtleOptions, TurtleView, TurtleEvent> = {
  id: 'turtle',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  // Every draw takes two answers. With the time to see them, bots need about three seconds for both.
  pace: 0.5,
  readOptions: () => ({}),
  readMove(raw) {
    const { t, at, order = null, up = null } = fields(raw);
    if (t === 'ready') return { t };
    if (t === 'draw') return typeof at === 'number' ? { t, at } : null;
    if (t !== 'hold' || (up !== null && typeof up !== 'number')) return null;
    if (order === null) return { t, order, up };
    return Array.isArray(order) && order.every((card) => typeof card === 'number') ? { t, order: [...order], up } : null;
  },
  create: (_options, seats) => create(seats),
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  turnOf,
  apply,
  auto,
  bot: chooseTurtleMove,
  view,
  seconds: ({ phase }) => (phase === 'hold' ? HOLD_SECONDS : DRAW_SECONDS),
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  shows: ({ happened }) => showTime(happened, { deal: 3, hold: 0.2, draw: 0.7, pair: 0.6, out: 0.8, turtle: 1.5 }),
  result,
};
