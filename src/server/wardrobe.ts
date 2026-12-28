/** Who has which looks, which of them they use, and what they have paid for them. */
import { randomUUID } from 'node:crypto';
import { ITEMS, itemOf, KINDS, PLAIN, type Currency, type Look } from '../shared/shop.ts';
import { atOnce, openDb } from './db.ts';

/** How long something unused can be given back. */
export const RETURN_MS = 24 * 3_600_000;
/** Somebody who taps "buy" again this soon means the same purchase. The payment page stays open as long. */
export const ORDER_MS = 30 * 60_000;

export interface Order {
  id: string;
  player: string;
  item: string;
  /** In sen or cents. */
  amount: number;
  currency: Currency;
  /** `open`: not paid yet. `back`: paid, and given back since. */
  status: 'open' | 'paid' | 'back';
  /** The payment company's name for this purchase, and where the buyer pays. */
  request: string | null;
  url: string | null;
  /** Its name for the payment, and how it was made. */
  payment: string | null;
  method: string | null;
  createdAt: number;
  paidAt: number | null;
}
export interface Wardrobe {
  /** `returnable`: what can still be given back. */
  of(player: string, now?: number): { owned: string[]; worn: Look; played: number; won: number; returnable: string[] };
  look(player: string): Look;
  /** Nobody is asking for this player's look any more. It is read again when somebody does. */
  forget(player: string): void;
  wear(player: string, item: unknown): 'ok' | 'unknown_item' | 'not_owned';
  /** A session is over for somebody who was there. Returns what has become theirs by it. */
  finished(player: string, won: boolean): string[];
  /** They sit down to play with what they wear: it has been used. */
  toTheTable(player: string): void;

  order(player: string, item: unknown, currency: Currency, now: number): Order | 'unknown_item' | 'not_for_sale' | 'owned';
  orderAt(id: string): Order | null;
  /** The payment company has opened a page for this order. */
  opened(id: string, page: { request: string; url: string }): void;
  /** Orders of this player, made after `since`, for which a page was opened and nothing has been heard since. */
  waiting(player: string, since: number): Order[];
  /** It has been paid. Being told again changes nothing. `twice`: they had it already, and this money has to go back. */
  paid(id: string, how: { payment: string; method: string }, now: number): 'given' | 'already' | 'twice' | 'unknown';
  /** A thing goes back once. Bought again after that, it stays. */
  giveBack(player: string, item: unknown, now: number): Order | 'not_returnable';
  /** Orders that were given back and whose money has not gone back yet. */
  owing(): Order[];
  refunded(id: string, refund: string): void;
  all(): Order[];
  close(): void;
}

export function openWardrobe(dbPath: string, busyMs?: number): Wardrobe {
  const db = openDb(dbPath, busyMs);
  db.exec(`
    CREATE TABLE IF NOT EXISTS looks (player_id TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, PRIMARY KEY (player_id, kind));
    CREATE TABLE IF NOT EXISTS tallies (player_id TEXT PRIMARY KEY, played INTEGER NOT NULL, won INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      item TEXT NOT NULL,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL,
      request TEXT,
      url TEXT,
      payment TEXT,
      method TEXT,
      created_at INTEGER NOT NULL,
      paid_at INTEGER,
      used_at INTEGER,
      back_at INTEGER,
      refund TEXT,
      given_back INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS orders_player ON orders(player_id);
  `);
  // Data from before a thing could go back only once.
  if (!db.prepare('PRAGMA table_info(orders)').all().some((column) => column.name === 'given_back')) db.exec('ALTER TABLE orders ADD COLUMN given_back INTEGER NOT NULL DEFAULT 0');
  const sql = {
    looks: db.prepare('SELECT kind, item FROM looks WHERE player_id = ?'),
    wear: db.prepare('INSERT INTO looks (player_id, kind, item) VALUES (?, ?, ?) ON CONFLICT (player_id, kind) DO UPDATE SET item = excluded.item'),
    tally: db.prepare('SELECT played, won FROM tallies WHERE player_id = ?'),
    count: db.prepare('INSERT INTO tallies (player_id, played, won) VALUES (?, 1, ?) ON CONFLICT (player_id) DO UPDATE SET played = played + 1, won = won + excluded.won'),
    bought: db.prepare("SELECT * FROM orders WHERE player_id = ? AND status = 'paid'"),
    order: db.prepare('SELECT * FROM orders WHERE id = ?'),
    recent: db.prepare("SELECT * FROM orders WHERE player_id = ? AND item = ? AND currency = ? AND status = 'open' AND created_at > ? ORDER BY created_at DESC LIMIT 1"),
    insert: db.prepare("INSERT INTO orders (id, player_id, item, amount, currency, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)"),
    opened: db.prepare('UPDATE orders SET request = ?, url = ? WHERE id = ?'),
    paid: db.prepare("UPDATE orders SET status = 'paid', payment = ?, method = ?, paid_at = ? WHERE id = ? AND status = 'open'"),
    used: db.prepare("UPDATE orders SET used_at = ? WHERE player_id = ? AND item = ? AND status = 'paid' AND used_at IS NULL"),
    back: db.prepare("UPDATE orders SET status = 'back', back_at = ? WHERE id = ? AND status = 'paid'"),
    giveBack: db.prepare("UPDATE orders SET status = 'back', back_at = ?, given_back = 1 WHERE id = ? AND status = 'paid'"),
    givenBack: db.prepare('SELECT DISTINCT item FROM orders WHERE player_id = ? AND given_back = 1'),
    waiting: db.prepare("SELECT * FROM orders WHERE player_id = ? AND status = 'open' AND request IS NOT NULL AND created_at > ? ORDER BY created_at"),
    owing: db.prepare("SELECT * FROM orders WHERE status = 'back' AND refund IS NULL ORDER BY back_at"),
    refunded: db.prepare('UPDATE orders SET refund = ? WHERE id = ?'),
    all: db.prepare('SELECT * FROM orders ORDER BY created_at DESC'),
  };
  type Row = Record<string, string | number | null>;
  const read = (row: Row): Order => ({
    id: String(row.id), player: String(row.player_id), item: String(row.item), amount: Number(row.amount), currency: row.currency as Currency, status: row.status as Order['status'],
    request: row.request as string | null, url: row.url as string | null, payment: row.payment as string | null, method: row.method as string | null,
    createdAt: Number(row.created_at), paidAt: row.paid_at === null ? null : Number(row.paid_at),
  });
  const one = (row: unknown): Order | null => (row ? read(row as Row) : null);

  const tally = (player: string) => {
    const row = sql.tally.get(player);
    return { played: Number(row?.played ?? 0), won: Number(row?.won ?? 0) };
  };
  /** By how much somebody has played: what is theirs without paying. */
  const without = ({ played, won }: { played: number; won: number }): string[] =>
    ITEMS.filter(({ how }) => 'free' in how || ('played' in how && played >= how.played) || ('won' in how && won >= how.won)).map(({ id }) => id);
  const owned = (player: string): string[] => {
    const bought = sql.bought.all(player).map((row) => String(row.item));
    const has = new Set([...without(tally(player)), ...bought]);
    return ITEMS.filter(({ id }) => has.has(id)).map(({ id }) => id);
  };
  /** Asked for with every message about a room. */
  const looks = new Map<string, Look>();
  const look = (player: string): Look => {
    let known = looks.get(player);
    if (!known) looks.set(player, (known = lookUp(player)));
    return known;
  };
  const lookUp = (player: string): Look => {
    const has = new Set(owned(player));
    const worn = Object.fromEntries(sql.looks.all(player).map((row) => [String(row.kind), String(row.item)]));
    // What has been given back since is not worn any more.
    return Object.fromEntries(KINDS.map((kind) => [kind, has.has(worn[kind]!) ? worn[kind]! : PLAIN[kind]])) as Look;
  };
  const returnable = (player: string, now: number): Row[] => {
    const before = new Set(sql.givenBack.all(player).map((row) => String(row.item)));
    return (sql.bought.all(player) as Row[]).filter((row) => row.used_at === null && now - Number(row.paid_at) <= RETURN_MS && !before.has(String(row.item)));
  };

  return {
    of: (player, now = Date.now()) => ({ owned: owned(player), worn: look(player), ...tally(player), returnable: returnable(player, now).map((row) => String(row.item)) }),
    look,
    forget: (player) => void looks.delete(player),
    wear(player, id) {
      const item = itemOf(id);
      if (!item) return 'unknown_item';
      if (!owned(player).includes(item.id)) return 'not_owned';
      sql.wear.run(player, item.kind, item.id);
      looks.delete(player);
      return 'ok';
    },
    finished(player, won) {
      const before = new Set(without(tally(player)));
      sql.count.run(player, Number(won));
      return without(tally(player)).filter((id) => !before.has(id));
    },
    toTheTable(player) {
      const at = Date.now();
      for (const id of Object.values(look(player))) sql.used.run(at, player, id);
    },

    order(player, id, currency, now) {
      const item = itemOf(id);
      if (!item) return 'unknown_item';
      if (owned(player).includes(item.id)) return 'owned';
      if (!('price' in item.how)) return 'not_for_sale';
      const recent = one(sql.recent.get(player, item.id, currency, now - ORDER_MS));
      if (recent) return recent;
      const order = randomUUID();
      sql.insert.run(order, player, item.id, item.how.price[currency], currency, now);
      return one(sql.order.get(order))!;
    },
    orderAt: (id) => one(sql.order.get(id)),
    opened: (id, { request, url }) => void sql.opened.run(request, url, id),
    waiting: (player, since) => sql.waiting.all(player, since).map((row) => read(row as Row)),
    paid(id, { payment, method }, now) {
      const order = one(sql.order.get(id));
      if (!order) return 'unknown';
      const had = owned(order.player).includes(order.item);
      // Paid, and to go back at once if they had it already: written together, or the second payment would look like a purchase.
      return atOnce(db, () => {
        if (sql.paid.run(payment, method, now, id).changes === 0) return 'already';
        if (!had) return 'given';
        sql.back.run(now, id);
        return 'twice';
      });
    },
    giveBack(player, id, now) {
      const row = returnable(player, now).find(({ item }) => item === id);
      if (!row) return 'not_returnable';
      sql.giveBack.run(now, String(row.id));
      looks.delete(player);
      return one(sql.order.get(String(row.id)))!;
    },
    owing: () => sql.owing.all().map((row) => read(row as Row)),
    refunded: (id, refund) => void sql.refunded.run(refund, id),
    all: () => sql.all.all().map((row) => read(row as Row)),
    close: () => db.close(),
  };
}
