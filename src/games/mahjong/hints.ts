/** What a player could work out from their own tiles and the table, for the page to say. Nothing here knows more than they do. */
import type { MahjongView } from './index.ts';
import { bonusParts, IN_PLAY, isOrphans, score, valueOf, type By } from './score.ts';
import { completing } from './shape.ts';
import { kindOf, tallyOf, type Kind, type Tile } from './tiles.ts';

const seatWind = ({ dealer, points }: MahjongView, seat: number): number => ((seat - dealer + points.length) % points.length) + 1;

/** What this seat has for certain, as everybody can see. */
export function shownFan(view: MahjongView, seat: number): number {
  const { rules } = view.options;
  const wind = seatWind(view, seat);
  const open = bonusParts(rules, view.bonus[seat]!, wind).reduce((sum, { value }) => sum + value, 0);
  return view.melds[seat]!.filter(({ type }) => type !== 'chow').reduce((sum, { kind }) => sum + valueOf(kind, rules, wind, view.roundWind), open);
}

export interface Wait {
  kind: Kind;
  /** How many of them this player has not seen. */
  left: number;
  /** What the hand would be worth with one that somebody throws, and with one of their own. Null: not enough to win. */
  thrown: number | null;
  drawn: number | null;
}
/** The tiles that would complete this player's hand. `without`: once this one has been thrown. */
export function waitsOf(view: MahjongView, without: Tile | null = null): Wait[] {
  const { options, yourSeat, melds, bonus, pool, roundWind } = view;
  const { rules, least } = options;
  const hand = view.yourHand.filter((tile) => tile !== without);
  const own = melds[yourSeat]!;
  const { counts, fei } = tallyOf(hand);
  const seen = new Map<Kind, number>();
  for (const tile of [...view.yourHand, ...melds.flat().flatMap((meld) => meld.tiles), ...pool.map((thrown) => thrown.tile)]) seen.set(kindOf(tile), (seen.get(kindOf(tile)) ?? 0) + 1);
  // For four, thirteen orphans are a hand of their own: they wait for the one that is missing, or for any of them.
  const orphans = rules === 'sg4' && own.length === 0 ? IN_PLAY[rules].filter((kind) => isOrphans(counts.map((held, at) => held + Number(at === kind)))) : [];
  const kinds = [...new Set([...completing(counts, fei, 4 - own.length, IN_PLAY[rules]), ...orphans])].sort((a, b) => a - b);
  return kinds.map((kind) => {
    const tile = kind * 4;
    const worth = (by: By) => {
      const found = score({ rules, hand: [...hand, tile], melds: own, bonus: bonus[yourSeat]!, seatWind: seatWind(view, yourSeat), roundWind, tile, by, after: null, last: false, first: null });
      return found && found.value >= least ? found.value : null;
    };
    return { kind, left: Math.max(0, 4 - (seen.get(kind) ?? 0)), thrown: worth('discard'), drawn: worth('draw') };
  });
}
