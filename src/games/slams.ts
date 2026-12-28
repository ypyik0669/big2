/**
 * When somebody slams the table: they have laid out something good, for everybody to see, and have won with it. What it
 * looks like is up to them (`src/shared/shop.ts`). The server only needs to know that it takes a moment, and the pages
 * who it was.
 *
 * It is for now and then. Where a round takes seconds, the bar is set so that somebody slams in about a quarter of them
 * at a table of four, and in fewer than half at a full one.
 */
import type { GameId } from './game.ts';

/** How long the game waits for one, whatever it looks like. */
export const SLAM_SECONDS = 0.8;
/**
 * To take this much with the best hand is worth a slam: as much as everybody starts with. Bots play like a family, so
 * most hands are shown and many pots are shared by several: with less, every other hand at a full table would be one.
 */
const GOOD_POT = 200;
/** So much from three markers in one round, and twice that where everything counts double. */
const GOOD_ROUND = 4;

/** What the games say about it. Each uses some of these. */
interface Seen {
  type: string;
  seat?: number;
  from?: number | null;
  to?: number;
  outcome?: string;
  stake?: number;
  special?: string | null;
  kind?: string;
  digit?: number;
  times?: number;
  /** Cards that are turned up. Where cards are dealt face down, only how many. */
  cards?: readonly number[] | number;
  hand?: { cards?: readonly number[]; rank: { kind: string; value: number; times: number; pictures?: number } };
  result?: { winner: number | null };
  place?: number;
  changes?: readonly number[];
  worth?: readonly (readonly number[])[];
  why?: string;
  points?: number;
  row?: string;
  hands?: readonly { seat: number; hand: { rank: string; cards: readonly number[] } }[];
  won?: readonly { seat: number; over: number; points: number }[];
}
/**
 * Somebody who has reason to slam: over which of the things that have happened, and how good it is. `worth` is compared
 * number by number, what the game itself ranks first, and then how much it has brought.
 */
interface Claim {
  at: number;
  seat: number;
  worth: readonly number[];
}
/** `turn`: a number that favours no seat. Of several claims that are equally good it says whose it is this time. */
type Judge = (events: readonly Seen[]) => { claims: Claim[]; turn?: number };

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
/** What this seat has been paid in all of this, and whether it has paid anybody. A point from nobody is not won from the table. */
function paidTo(events: readonly Seen[], seat: number, counts: (event: Seen) => boolean = () => true): { won: number; lost: boolean } {
  const pays = events.filter((event) => event.type === 'pay' && typeof event.from === 'number' && counts(event));
  return { won: sum(pays.map(({ to, points = 0 }) => (to === seat ? points : 0))), lost: pays.some(({ from }) => from === seat) };
}
/** The hand of every seat as it was shown last: one that takes another card to those that lie open is shown again. */
const shownLast = (events: readonly Seen[]): [number, Seen & { at: number }][] => [
  ...new Map(events.flatMap((event, at): [number, Seen & { at: number }][] => (event.type === 'show' && typeof event.seat === 'number' ? [[event.seat, { ...event, at }]] : []))),
];
/** The cards that lie open say whose turn it is among equals: they are the same on every page, and no seat is closer to them than another. */
const cardsOf = (events: readonly Seen[]): number =>
  sum(events.flatMap(({ cards, hand, hands = [] }) => [...(Array.isArray(cards) ? cards : []), ...(hand?.cards ?? []), ...hands.flatMap((one) => one.hand.cards)]));

/** A hand that is shown, that the game has a name for, and that has been paid without paying anybody. */
function hands(rank: (shown: Seen) => readonly number[] | null, counts?: (pay: Seen) => (shown: Seen) => boolean): Judge {
  return (events) => ({
    turn: cardsOf(events),
    claims: shownLast(events).flatMap(([seat, shown]) => {
      const worth = rank(shown);
      if (!worth) return [];
      const { won } = paidTo(events, seat, (pay) => counts?.(pay)(shown) ?? true);
      return won > 0 && !paidTo(events, seat).lost ? [{ at: shown.at, seat, worth: [...worth, won] }] : [];
    }),
  });
}

/** 21点, from the least to the most that a name is paid: only for what was paid for that name. */
const BANLUCK = ['dragon', 'banluck', 'banban', 'sevens'];
const banluck = hands(
  ({ special }) => (special ? [BANLUCK.indexOf(special)] : null),
  ({ why }) => ({ special }) => why === special,
);
/** 89点, as the game ranks them. Eight or nine on two cards comes up in every other round, so it has to count more than once. */
const POKDENG = ['pictures', 'run', 'suitedRun', 'alike', 'pok'];
const pokdeng = hands(({ kind = 'plain', digit = 0, times = 1 }) => (POKDENG.includes(kind) && times > 1 ? [POKDENG.indexOf(kind), digit] : null));
/** 牛牛: five pictures, the ace of spades with a picture, or a pair from sixes up. Lower pairs and a plain ten are too common. */
const NIUNIU = ['pair', 'tonku', 'pictures'];
const GOOD_PAIR = 6;
const niuniu = hands(({ hand }) => {
  const { kind = '', value = 0 } = hand?.rank ?? {};
  return NIUNIU.includes(kind) && (kind !== 'pair' || value >= GOOD_PAIR) ? [NIUNIU.indexOf(kind), value] : null;
});
/** 三公: three pictures, or a nine with a picture in it. */
const sangong = hands(({ hand }) => {
  const { kind = '', value = 0, pictures = 0 } = hand?.rank ?? {};
  if (kind === 'sangong') return [1, value, pictures];
  return value === 9 && pictures > 0 ? [0, value, pictures] : null;
});

/** What a row has to be worth to whoever wins it: three alike in front, four alike or a straight flush behind it. A full house in the middle, at two, is not rare enough. */
const GOOD_ROW = 3;
/**
 * 十三张: a special hand that is paid, then all three rows against everybody, then a rare hand in a row that it has won.
 * A row is won by whoever beats somebody with it and is beaten by nobody.
 */
const thirteen: Judge = (events) => ({
  turn: cardsOf(events),
  claims: events.flatMap((event, at): Claim[] => {
    const { type, seat, row, points = 0 } = event;
    if (type === 'special' && typeof seat === 'number') {
      const { won, lost } = paidTo(events, seat);
      return won > 0 && !lost ? [{ at, seat, worth: [3, points, won] }] : [];
    }
    if (type === 'sweep' && typeof seat === 'number') return [{ at, seat, worth: [2, 0, paidTo(events, seat).won] }];
    if (type !== 'row' || !row) return [];
    const won = event.won ?? [];
    return (event.hands ?? []).flatMap(({ seat }) => {
      const wins = won.filter((win) => win.seat === seat);
      const best = wins.length > 0 && !won.some(({ over }) => over === seat);
      return best && wins[0]!.points >= GOOD_ROW ? [{ at, seat, worth: [1, wins[0]!.points, sum(wins.map((win) => win.points))] }] : [];
    });
  }),
});

/** 鱼虾蟹: whoever made the most of the round, if that is a lot. Of several, the cup, which goes round, says who. */
const fishprawn: Judge = (events) => {
  const at = events.findIndex(({ type, changes }) => type === 'points' && changes);
  const { changes = [], worth = [] } = events[at] ?? {};
  // What a marker brings is odd, so everything is even only where it counts double.
  const times = worth.flat().some((one) => one !== 0 && one % 2 === 0) ? 2 : 1;
  const most = Math.max(0, ...changes);
  if (most < GOOD_ROUND * times) return { claims: [] };
  return { turn: events.find(({ type }) => type === 'lift')?.seat ?? 0, claims: changes.flatMap((change, seat) => (change === most ? [{ at, seat, worth: [most] }] : [])) };
};

/** Poker: everything that one seat takes with the best hand, if it is much. Several pots may go to the same seat. */
const poker: Judge = (events) => {
  const best = events.flatMap((event, at) => (event.type === 'pay' && event.why === 'best' && typeof event.to === 'number' ? [{ at, seat: event.to, points: event.points ?? 0 }] : []));
  const taken = new Map<number, Claim>();
  // The pot that everybody has waited for is paid last: that is the moment.
  for (const { at, seat, points } of best) taken.set(seat, { at, seat, worth: [(taken.get(seat)?.worth[0] ?? 0) + points] });
  return { claims: [...taken.values()].filter(({ worth }) => worth[0]! >= GOOD_POT) };
};

/** One thing that one seat does: a goal, the winning tile, the first to get rid of their cards. */
const single = (is: (event: Seen) => number | null | undefined): Judge => (events) => ({
  claims: events.flatMap((event, at) => {
    const seat = is(event);
    return typeof seat === 'number' ? [{ at, seat, worth: [1] }] : [];
  }),
});
const mahjong = single(({ type, result }) => (type === 'end' ? result?.winner : null));
/** 射龙门: a goal with this much risked. A small one comes every other turn. */
const GOOD_SHOT = 50;

const JUDGES: Partial<Record<GameId, Judge>> = {
  gate: single(({ type, seat, outcome, stake = 0 }) => (type === 'shot' && outcome === 'goal' && stake >= GOOD_SHOT ? seat : null)),
  my3: mahjong,
  sg4: mahjong,
  banluck,
  pokdeng,
  niuniu,
  sangong,
  thirteen,
  turtle: single(({ type, seat, place }) => (type === 'out' && place === 0 ? seat : null)),
  fishprawn,
  poker,
};

/** Above zero if `a` is worth more. */
const compare = (a: readonly number[], b: readonly number[]): number => a.reduce((ahead, one, i) => ahead || one - (b[i] ?? 0), 0);

export interface Slammed {
  /** With which of the things that have happened. */
  at: number;
  seat: number;
}
/**
 * Who slams the table over what has just happened: nobody, or one of them, the one with the best that was laid out.
 * Everybody is told all of this, so it gives nothing away, and every page finds the same seat.
 */
export function slamsIn(game: GameId, happened: readonly unknown[]): Slammed[] {
  const { claims, turn = 0 } = JUDGES[game]?.(happened as readonly Seen[]) ?? { claims: [] };
  const top = claims.reduce<Claim | null>((best, claim) => (best && compare(best.worth, claim.worth) >= 0 ? best : claim), null);
  if (!top) return [];
  const equals = claims.filter((claim) => compare(claim.worth, top.worth) === 0);
  const { at, seat } = equals[turn % equals.length]!;
  return [{ at, seat }];
}
