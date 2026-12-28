/** Plays mahjong for a computer-controlled seat. It sees what a player in its place would see, and nothing else. */
import { choices, leftOf, riskyTiles, roundWindOf, windOf, type MahjongMove, type MahjongState } from './mahjong.ts';
import { bonusParts, IN_PLAY, score, valueOf, type Meld } from './score.ts';
import { completing, missingFor } from './shape.ts';
import { FEI, isHonour, isSuited, kindOf, rankOf, suitOf, tallyOf, type Kind, type RuleSet, type Tile } from './tiles.ts';

/** Thirteen tiles, or what is left of them beside the sets on the table. */
interface Holding {
  rules: RuleSet;
  least: number;
  counts: number[];
  fei: number;
  melds: readonly Pick<Meld, 'type' | 'kind' | 'concealed'>[];
  /** What the flowers and the like are worth. */
  bonus: number;
  /** Not one of them so far. For three, a hand that stays like that is worth the most there is. */
  clean: boolean;
  seatWind: number;
  roundWind: number;
  /** Tiles this seat will still draw, if nobody wins. */
  draws: number;
}

/** What flowers add with every tile drawn: 12 of 84 are worth something to a seat when three play, 6 of 148 when four do. */
const PER_DRAW: Record<RuleSet, number> = { my3: 0.143, sg4: 0.04 };
/** About how many tiles are drawn for each one that is missing. Flowers come on the way, and cost no turn. */
const DRAWS_FOR_ONE = 5;
/** How much a fan that will not come by itself weighs, in missing tiles. */
const FAN_WEIGHT: Record<RuleSet, number> = { my3: 1.3, sg4: 2.5 };

/** How far this is from a hand worth winning: missing tiles, and more for missing value. Tries every kind of hand it could become. */
function outlook(h: Holding): number {
  const { rules, counts, melds } = h;
  const three = rules === 'my3';
  const sets = 4 - melds.length;
  const worth = (kind: Kind) => valueOf(kind, rules, h.seatWind, h.roundWind);
  const threes = melds.filter((meld) => meld.type !== 'chow').map((meld) => meld.kind);
  const shown = h.bonus + threes.reduce((sum, kind) => sum + worth(kind), 0);
  const only = (suits: number[]) => melds.every((meld) => suits.includes(suitOf(meld.kind)));

  let best = Infinity;
  const consider = (missing: number, value: number) => {
    const away = Math.max(0, missing - h.fei);
    const fan = h.clean && three && away <= 1 ? Math.max(value, h.least) : value;
    const short = Math.max(0, h.least - fan);
    const hope = PER_DRAW[rules] * Math.min(h.draws, DRAWS_FOR_ONE * away);
    best = Math.min(best, away + Math.max(0, short - hope) * FAN_WEIGHT[rules] + short * 0.1 - fan * 0.03);
  };

  // Every choice of the pairs and threes that would be worth something as sets, with the rest made up of anything.
  const good = counts.flatMap((held, kind) => (held >= 2 && worth(kind) > 0 && !threes.includes(kind) ? [kind] : [])).slice(0, 3);
  const rest = [...counts];
  const closed = melds.every((meld) => meld.concealed);
  const choose = (from: number, left: number, missing: number, value: number) => {
    if (three) consider(missing + missingFor(rest, left, [0, 3]), 1 + value);
    else {
      // Without value of its own a hand can still win by a last tile of its own, or as ping hu.
      const small = (closed ? 0.7 : 0) + (threes.length === 0 && left === sets ? 0.4 : 0);
      consider(missing + missingFor(rest, left), value + small);
      for (const suit of [0, 1, 2]) if (only([suit, 3])) consider(missing + missingFor(rest, left, [suit, 3]), 2 + value);
    }
    if (left === 0) return;
    for (let i = from; i < good.length; i++) {
      const kind = good[i]!;
      const held = rest[kind]!;
      rest[kind] = 0;
      choose(i + 1, left - 1, missing + Math.max(0, 3 - held), value + worth(kind));
      rest[kind] = held;
    }
  };
  choose(0, sets, 0, shown);

  // One suit and nothing else.
  for (const suit of three ? [0] : [0, 1, 2]) if (only([suit])) consider(missingFor(counts, sets, [suit]), (three ? 3 : 4) + h.bonus);
  // All threes.
  if (melds.every((meld) => meld.type !== 'chow')) {
    const pongs = (among: (kind: Kind) => boolean, value: number) => {
      const most = counts.flatMap((held, kind) => (held > 0 && among(kind) && !threes.includes(kind) ? [kind] : [])).sort((a, b) => counts[b]! - counts[a]! || worth(b) - worth(a));
      const used = most.slice(0, sets);
      const missing = 3 * sets - used.reduce((sum, kind) => sum + Math.min(3, counts[kind]!), 0) + 2 - Math.min(2, counts[most[sets] ?? -1] ?? 0);
      consider(missing, value + used.reduce((sum, kind) => sum + worth(kind), 0));
    };
    pongs(() => true, (three ? 3 : 2) + shown);
    if (three && only([0])) pongs(isSuited, 5 + h.bonus);
  }
  return best;
}

/** How well a tile goes with the others in the hand: what is thrown first when nothing else decides. */
function ties(h: Holding, kind: Kind): number {
  const { counts } = h;
  const same = (counts[kind]! - 1) * 3;
  if (isHonour(kind)) return same + valueOf(kind, h.rules, h.seatWind, h.roundWind);
  const at = (step: number) => (rankOf(kind) + step >= 0 && rankOf(kind) + step <= 8 ? counts[kind + step]! : 0);
  return same + 2 * (at(-1) + at(1)) + at(-2) + at(2) + Math.min(rankOf(kind), 8 - rankOf(kind)) * 0.2;
}

function holdingOf(state: MahjongState, seat: number): Holding {
  const { options, melds, bonus, points } = state;
  const { counts, fei } = tallyOf(state.hands[seat]!);
  const seatWind = windOf(state, seat);
  return {
    rules: options.rules,
    least: options.least,
    counts,
    fei,
    melds: melds[seat]!,
    bonus: bonusParts(options.rules, bonus[seat]!, seatWind).reduce((sum, part) => sum + part.value, 0),
    clean: bonus[seat]!.length === 0,
    seatWind,
    roundWind: roundWindOf(state),
    draws: leftOf(state) / points.length,
  };
}
const without = (h: Holding, ...kinds: Kind[]): Holding => {
  const counts = [...h.counts];
  let { fei } = h;
  for (const kind of kinds) kind === FEI ? fei-- : counts[kind]!--;
  return { ...h, counts, fei };
};
const withMeld = (h: Holding, type: Meld['type'], kind: Kind, concealed: boolean): Holding => ({ ...h, melds: [...h.melds, { type, kind, concealed }] });

/** What a hand that waits for a tile worth winning with weighs against one that does not: it is not broken for a guess. */
const READY = 1;
/** And every tile it can still wait for, up to this many. */
const PER_LIVE = 0.03;
const MOST_LIVE = 12;

/**
 * Once this tile is thrown: how many tiles that this seat has not seen would complete the hand for at least what it has
 * to be worth, drawn by itself. Nothing is guessed here. It is counted as the table will count it.
 */
function liveAfter(state: MahjongState, seat: number, thrown: Tile): number {
  const { options, melds, bonus, pool } = state;
  const { rules, least } = options;
  const own = melds[seat]!;
  const hand = state.hands[seat]!.filter((tile) => tile !== thrown);
  const { counts, fei } = tallyOf(hand);
  const waits = completing(counts, fei, 4 - own.length, IN_PLAY[rules]);
  if (waits.length === 0) return 0;
  const seen = new Array<number>(FEI).fill(0);
  for (const tile of [...state.hands[seat]!, ...melds.flat().flatMap((meld) => meld.tiles), ...pool.map((lying) => lying.tile)]) if (kindOf(tile) < FEI) seen[kindOf(tile)]!++;
  const [seatWind, roundWind] = [windOf(state, seat), roundWindOf(state)];
  let live = 0;
  for (const kind of waits) {
    const tile = kind * 4;
    const found = score({ rules, hand: [...hand, tile], melds: own, bonus: bonus[seat]!, seatWind, roundWind, tile, by: 'draw', after: null, last: false, first: null });
    if (found && found.value >= least) live += Math.max(0, 4 - seen[kind]!);
  }
  return live;
}

/** The best tile to throw, and what is left then. */
function bestThrow(state: MahjongState, seat: number, h: Holding, from: readonly Tile[]): { tile: Tile; after: number } | null {
  const risky = new Set(riskyTiles(state, seat));
  const early = leftOf(state) > 20;
  const lying = new Set(state.pool.map(({ tile }) => kindOf(tile)));
  let best: { tile: Tile; after: number; cost: number } | null = null;
  const tried = new Set<Kind>();
  for (const tile of from) {
    const kind = kindOf(tile);
    if (kind === FEI || tried.has(kind)) continue;
    tried.add(kind);
    const after = outlook(without(h, kind));
    const live = liveAfter(state, seat, tile);
    const waiting = live > 0 ? READY + PER_LIVE * Math.min(live, MOST_LIVE) : 0;
    const cost = after - waiting + ties(h, kind) * 0.02 + (risky.has(tile) ? 0.8 : 0) - (!early && lying.has(kind) ? 0.12 : 0);
    if (!best || cost < best.cost) best = { tile, after, cost };
  }
  return best;
}

/** The tile that it costs this seat least to throw now, for somebody whose time is up. Null if there is none to throw. */
export function leastHarm(state: MahjongState, seat: number): Tile | null {
  const can = choices(state, seat);
  return can ? (bestThrow(state, seat, holdingOf(state, seat), can.discard)?.tile ?? null) : null;
}

export function chooseMahjongMove(state: MahjongState, seat: number): MahjongMove {
  const can = choices(state, seat)!;
  if (can.win) return { t: 'win' };
  const h = holdingOf(state, seat);
  return state.phase === 'claim' ? answer(state, seat, h) : turn(state, seat, h);
}

function turn(state: MahjongState, seat: number, h: Holding): MahjongMove {
  const can = choices(state, seat)!;
  if (can.swap.length > 0) return { t: 'swapFei', meld: can.swap[0]! };
  const out = bestThrow(state, seat, h, can.discard);
  const now = out?.after ?? Infinity;
  for (const kind of can.kong) {
    const onTable = h.melds.some((meld) => meld.type === 'pong' && meld.kind === kind);
    const after = onTable ? without(h, kind) : withMeld(without(h, kind, kind, kind, kind), 'kong', kind, true);
    // It is paid, and brings another tile.
    if (outlook(after) <= now + 0.1) return { t: 'kong', kind };
  }
  if (can.lay && outlook({ ...without(h, FEI), bonus: h.bonus + 1, clean: false }) - 0.1 < now) return { t: 'layFei' };
  return out ? { t: 'discard', tile: out.tile } : can.lay ? { t: 'layFei' } : { t: 'pass' };
}

/** Takes somebody else's tile if that brings the hand nearer, counting what it would be worth then. */
function answer(state: MahjongState, seat: number, h: Holding): MahjongMove {
  const can = choices(state, seat)!;
  const kind = kindOf(state.offer!.tile);
  const now = outlook(h);
  /** These tiles, as far as they are there, and fei for the others. */
  const using = (kinds: Kind[]): Holding => {
    let left = h;
    for (const wanted of kinds) left = without(left, left.counts[wanted]! > 0 ? wanted : FEI);
    return left;
  };
  if (can.kong.length > 0 && outlook(withMeld(using([kind, kind, kind]), 'kong', kind, false)) <= now + 0.05) return { t: 'kong', kind };

  let best: { move: MahjongMove; after: number } = { move: { t: 'pass' }, after: now - 0.05 };
  const weigh = (move: MahjongMove, then: Holding) => {
    const held = then.counts.flatMap((n, other) => (n > 0 ? [other] : []));
    const after = held.length > 0 ? Math.min(...held.map((other) => outlook(without(then, other)))) : Infinity;
    if (after < best.after) best = { move, after };
  };
  if (can.pong) weigh({ t: 'pong' }, withMeld(using([kind, kind]), 'pong', kind, false));
  for (const low of can.chow) weigh({ t: 'chow', low }, withMeld(using([low, low + 1, low + 2].filter((other) => other !== kind)), 'chow', low, false));
  return best.move;
}
