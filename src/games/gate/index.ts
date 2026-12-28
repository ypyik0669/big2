import { among, fields, showTime, type Game } from '../game.ts';
import { chooseGateMove } from './bot.ts';
import { apply, auto, create, deal, MAX_SEATS, MIN_SEATS, needsDeal, result, view, waitingFor, type GateEvent, type GateMove, type GateOptions, type GateState } from './gate.ts';

export type GateView = ReturnType<typeof view>;

/** In-Between, 射龙门. */
export const gate: Game<GateState, GateMove, GateOptions, GateView, GateEvent> = {
  id: 'gate',
  seats: { min: MIN_SEATS, max: MAX_SEATS, fillTo: 4 },
  pace: 1.2,
  readOptions(raw) {
    const { pairs, seconds } = fields(raw);
    return { pairs: among(pairs, ['call', 'skip'], 'call'), seconds: among(seconds, [10, 15, 25], 15) };
  },
  readMove(raw) {
    const { t, stake, side } = fields(raw);
    if (t === 'pass') return { t };
    if (t !== 'shoot' || typeof stake !== 'number') return null;
    return side === 'high' || side === 'low' ? { t, stake, side } : { t, stake };
  },
  create,
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  turnOf: (state) => (state.phase === 'aim' ? state.turn : null),
  apply,
  auto,
  bot: chooseGateMove,
  view,
  seconds: ({ options }) => options.seconds ?? 15,
  pause: ({ lap }) => (lap === 1 ? 0 : 1.5),
  // A shot lands in slow motion: for those who watch, that takes longer than for whoever has shot.
  shows: ({ happened }) => showTime(happened, { lap: 0.9, fill: 0.8, gate: 0.9, shut: 1.9, pass: 0.7, shot: 4.7 }),
  result,
};
