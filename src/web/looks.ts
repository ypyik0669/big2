/** Who at the table has dressed their things how, as this phone shows it. */
import { readLook, PLAIN, type Look } from '../shared/shop.ts';
import type { SeatView } from '../shared/protocol.ts';

export interface Dress {
  /** By seat. */
  looks: Look[];
  /** On the table of this phone. */
  cloth: string;
}
export function dressOf(seats: readonly SeatView[], me: number, host: number | null): Dress {
  const looks = seats.map(({ look }) => readLook(look));
  const own = looks[me]?.cloth ?? PLAIN.cloth;
  // Somebody who has laid no cloth of their own is a guest at the host's table.
  return { looks, cloth: own !== PLAIN.cloth ? own : ((host !== null && looks[host]?.cloth) || PLAIN.cloth) };
}

/** Whose celebration it is when a session is over. */
export function partyFor(seats: readonly SeatView[], places: readonly number[]): number | null {
  const first = places.flatMap((place, seat) => (place === 0 ? [seat] : []));
  return first.find((seat) => seats[seat]?.kind === 'human') ?? first[0] ?? null;
}
