/**
 * What players can dress their table with. All of it is looks: none of it changes a deal, a clock, or what anybody may know,
 * and no game needs it. Shared by the server, which knows who has what, and the page, which draws it.
 */
export const KINDS = ['back', 'cloth', 'slam', 'party'] as const;
export type Kind = (typeof KINDS)[number];
/** What somebody uses of each kind. */
export type Look = Record<Kind, string>;

export const CURRENCIES = ['MYR', 'SGD'] as const;
export type Currency = (typeof CURRENCIES)[number];
/** In sen and cents. */
type Price = Record<Currency, number>;
const SMALL: Price = { MYR: 490, SGD: 148 };
const TABLE: Price = { MYR: 990, SGD: 298 };
const LARGE: Price = { MYR: 1290, SGD: 398 };
const GRAND: Price = { MYR: 1490, SGD: 448 };

export interface Item {
  id: string;
  /** For bills and lists: the English name that the shop shows, in plain typewriter letters. What players read is in their own language. */
  title: string;
  kind: Kind;
  /** Everybody's, or somebody's after so many sessions played or won, or for sale. */
  how: { free: true } | { played: number } | { won: number } | { price: Price };
}
const FREE = { free: true } as const;
/** In the order of the shelves. The names are never changed once something has been sold. */
export const ITEMS: readonly Item[] = [
  // Card backs and tile backs together.
  { id: 'nyonya', title: 'Nyonya tiles', kind: 'back', how: FREE },
  { id: 'mat', title: 'Woven mat', kind: 'back', how: FREE },
  { id: 'goat', title: 'Paper-cut goat', kind: 'back', how: { played: 8 } },
  { id: 'rooster', title: 'Rooster bowl', kind: 'back', how: { price: SMALL } },
  { id: 'batik', title: 'Indigo batik', kind: 'back', how: { price: SMALL } },
  { id: 'gems', title: 'Iced gems', kind: 'back', how: { price: SMALL } },
  { id: 'kuih', title: 'Nine-layer kuih', kind: 'back', how: { price: SMALL } },

  { id: 'felt', title: 'Teal cloth', kind: 'cloth', how: FREE },
  { id: 'news', title: 'Old newspapers', kind: 'cloth', how: { played: 20 } },
  { id: 'plastic', title: 'Red plastic tablecloth', kind: 'cloth', how: { price: TABLE } },
  { id: 'tiles', title: "Ah Ma's floor tiles", kind: 'cloth', how: { price: TABLE } },
  { id: 'marble', title: 'Kopitiam marble', kind: 'cloth', how: { price: TABLE } },

  { id: 'hand', title: 'Bare hand', kind: 'slam', how: FREE },
  { id: 'cups', title: 'Jumping cups', kind: 'slam', how: { won: 5 } },
  { id: 'durian', title: 'Falling durian', kind: 'slam', how: { price: LARGE } },
  { id: 'slipper', title: "Ah Ma's slipper", kind: 'slam', how: { price: LARGE } },
  { id: 'crackers', title: 'Firecrackers', kind: 'slam', how: { price: LARGE } },
  { id: 'mend', title: 'Peace in pieces', kind: 'slam', how: { price: GRAND } },

  { id: 'rockets', title: 'Fireworks outside', kind: 'party', how: FREE },
  { id: 'oranges', title: 'Oranges for all', kind: 'party', how: { price: LARGE } },
  { id: 'lohei', title: 'Lo hei', kind: 'party', how: { price: GRAND } },
  { id: 'lion', title: 'A lion looks in', kind: 'party', how: { price: GRAND } },
];
const BY_ID = new Map(ITEMS.map((item) => [item.id, item]));
export const itemOf = (id: unknown): Item | null => (typeof id === 'string' ? (BY_ID.get(id) ?? null) : null);

/** What everybody starts with, and bots always use. */
export const PLAIN: Look = { back: 'nyonya', cloth: 'felt', slam: 'hand', party: 'rockets' };
/** A look from outside. It may be anything: whatever makes no sense is plain. */
export function readLook(raw: unknown): Look {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(KINDS.map((kind) => [kind, itemOf(given[kind])?.kind === kind ? given[kind] : PLAIN[kind]])) as Look;
}

export const priceText = (amount: number, currency: Currency): string => `${currency === 'MYR' ? 'RM ' : 'S$'}${(amount / 100).toFixed(2)}`;
