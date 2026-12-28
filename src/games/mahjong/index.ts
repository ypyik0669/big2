import { among, fields, showTime, type Game } from '../game.ts';
import { chooseMahjongMove, leastHarm } from './bot.ts';
import { apply, auto, create, deal, needsDeal, result, SEATS, view, waitingFor, type MahjongEvent, type MahjongMove, type MahjongOptions, type MahjongState } from './mahjong.ts';
import type { RuleSet } from './tiles.ts';

export type MahjongView = ReturnType<typeof view>;
type Mahjong = Game<MahjongState, MahjongMove, MahjongOptions, MahjongView, MahjongEvent>;

/** To take somebody else's tile, or let it go. */
const CLAIM_SECONDS = 9;
/** To look at a hand that has been won. Everybody can go on sooner. */
const HAND_SECONDS = 25;

const mahjong = (rules: RuleSet): Mahjong => ({
  id: rules,
  seats: { min: SEATS[rules], max: SEATS[rules], fillTo: SEATS[rules] },
  pace: 0.5,
  readOptions(raw) {
    const { hands, shooter, liability, least, seconds } = fields(raw);
    return {
      rules,
      hands: among(hands, [4, 8], 4),
      shooter: among(shooter, ['double', 'all'], 'double'),
      liability: among(liability, [true, false], true),
      least: rules === 'my3' ? among(least, [3, 5], 5) : among(least, [1, 2, 3], 1),
      seconds: among(seconds, [15, 25, 40], 25),
    };
  },
  readMove(raw) {
    const { t, tile, kind, low, meld } = fields(raw);
    if (t === 'win' || t === 'pong' || t === 'layFei' || t === 'pass') return { t };
    if (t === 'discard' && typeof tile === 'number') return { t, tile };
    if (t === 'kong' && typeof kind === 'number') return { t, kind };
    if (t === 'chow' && typeof low === 'number') return { t, low };
    return t === 'swapFei' && typeof meld === 'number' ? { t, meld } : null;
  },
  create: (options) => create(options),
  needsDeal,
  deal: (state, nextByte) => deal(state, nextByte),
  waitingFor,
  // While others may take a tile, nobody is told who has been asked.
  turnOf: (state) => (state.phase === 'turn' ? state.turn : null),
  apply,
  // Whoever runs out of time throws back what they have just drawn. Where there is no such tile, after a fei or after
  // taking somebody else's, it is the tile that does least harm, and not whatever comes last in the hand.
  auto(state, seat) {
    const move = auto(state, seat);
    if (move.t !== 'discard' || move.tile === state.drawn) return move;
    return { t: 'discard', tile: leastHarm(state, seat) ?? move.tile };
  },
  bot: (state, seat) => chooseMahjongMove(state, seat),
  view,
  seconds: ({ options, phase }) => (phase === 'claim' ? CLAIM_SECONDS : (options.seconds ?? 25)),
  pause: ({ hand }) => (hand === 1 ? 0 : HAND_SECONDS),
  shows: ({ happened }) => showTime(happened, { deal: 1.8, bonus: 0.45, draw: 0.35, discard: 0.4, meld: 0.8, swap: 0.8, pay: 0.4 }),
  result,
});

/** 三人麻将, as played in Malaysia. */
export const my3 = mahjong('my3');
/** 四人麻将, as played in Singapore. */
export const sg4 = mahjong('sg4');
