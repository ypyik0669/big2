import { among, fields, showTime, type Game } from '../game.ts';
import { chooseFishPrawnMove } from './bot.ts';
import {
  apply,
  auto,
  create,
  deal,
  MAX_SEATS,
  MIN_SEATS,
  needsDeal,
  PICTURES,
  result,
  turnOf,
  view,
  waitingFor,
  type FishPrawnEvent,
  type FishPrawnMove,
  type FishPrawnOptions,
  type FishPrawnState,
  type Picture,
} from './fishprawn.ts';

export type FishPrawnView = ReturnType<typeof view>;

const LIFT_SECONDS = 8;
/** To see what the dice have brought. */
const ROUND_SECONDS = 7;
const isPicture = (value: unknown): value is Picture => PICTURES.includes(value as Picture);

/** Fish, prawn and crab, 鱼虾蟹. */
export const fishprawn: Game<FishPrawnState, FishPrawnMove, FishPrawnOptions, FishPrawnView, FishPrawnEvent> = {
  id: 'fishprawn',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  pace: 1.2,
  readOptions(raw) {
    const { misses, seconds } = fields(raw);
    return { misses: among(misses, ['cost', 'free'], 'cost'), seconds: among(seconds, [10, 15, 25], 15) };
  },
  readMove(raw) {
    const { t, on } = fields(raw);
    if (t === 'lift') return { t };
    return t === 'mark' && Array.isArray(on) && on.every(isPicture) ? { t, on: [...on] } : null;
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  turnOf,
  apply,
  auto,
  bot: chooseFishPrawnMove,
  view,
  seconds: ({ options, phase }) => (phase === 'lift' ? LIFT_SECONDS : options.seconds),
  pause: ({ last }) => (last ? ROUND_SECONDS : 0),
  shows: ({ happened }) => showTime(happened, { shake: 1.2, markers: 1.2, lift: 1.5, points: 1 }),
  result,
};
