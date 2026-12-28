import { openDb, undo } from './db.ts';

/** One line of a posting: chips added to (positive) or taken from (negative) an account. */
export interface LedgerEntry {
  account: string;
  amount: number;
}

export type PostResult = 'ok' | 'duplicate' | 'insufficient';

/**
 * Double-entry, append-only chip ledger. Balances are never stored: they are the
 * sum of an account's entries. Every posting carries an idempotency key, so
 * retrying one can never move chips twice.
 */
export interface Ledger {
  /**
   * Records a posting whose entries sum to zero (throws otherwise).
   * Returns 'duplicate' if the key was already posted and 'insufficient' if a
   * player account would go below zero; in both cases nothing is written.
   */
  post(key: string, kind: string, entries: LedgerEntry[]): PostResult;
  balance(account: string): number;
  hasPosting(key: string): boolean;
  keysWithPrefix(prefix: string): string[];
  close(): void;
}

const PLAYER_PREFIX = 'player:';

export const acct = {
  player: (playerId: string) => `${PLAYER_PREFIX}${playerId}`,
  /** Table fees held for a room until the game pays out or is refunded. */
  escrow: (roomId: string) => `escrow:${roomId}`,
  /** Source of free chips (sign-up and daily bonuses). Runs negative by design. */
  grants: 'system:grants',
};

export function openLedger(dbPath: string, busyMs?: number): Ledger {
  const db = openDb(dbPath, busyMs);
  db.exec(`
    CREATE TABLE IF NOT EXISTS postings (
      id INTEGER PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS entries (
      posting_id INTEGER NOT NULL REFERENCES postings(id),
      account TEXT NOT NULL,
      amount INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS entries_account ON entries(account);
  `);

  const insertPosting = db.prepare('INSERT INTO postings (key, kind, created_at) VALUES (?, ?, ?)');
  const insertEntry = db.prepare('INSERT INTO entries (posting_id, account, amount) VALUES (?, ?, ?)');
  const selectBalance = db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM entries WHERE account = ?');
  const selectPosting = db.prepare('SELECT 1 AS found FROM postings WHERE key = ?');
  // From the prefix up to the first key that no longer begins with it: that is a stretch of the index, not the whole table.
  const selectKeys = db.prepare('SELECT key FROM postings WHERE key >= ? AND key < ? ORDER BY id');

  const balance = (account: string): number => Number(selectBalance.get(account)!.total);
  const hasPosting = (key: string): boolean => selectPosting.get(key) !== undefined;

  return {
    balance,
    hasPosting,
    keysWithPrefix(prefix) {
      if (prefix === '') throw new Error('Every key begins with nothing: name what the keys begin with');
      // What comes right after everything that begins with the prefix: the prefix with its last letter moved on by one.
      const after = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
      return selectKeys.all(prefix, after).map((row) => String(row.key));
    },
    close: () => db.close(),

    post(key, kind, entries) {
      if (entries.length === 0 || !entries.every((entry) => Number.isSafeInteger(entry.amount))) {
        throw new Error(`Posting ${key}: amounts must be whole chips`);
      }
      if (entries.reduce((sum, entry) => sum + entry.amount, 0) !== 0) {
        throw new Error(`Posting ${key}: entries must sum to zero`);
      }
      if (hasPosting(key)) return 'duplicate';

      db.exec('BEGIN IMMEDIATE');
      try {
        const postingId = insertPosting.run(key, kind, new Date().toISOString()).lastInsertRowid;
        for (const entry of entries) insertEntry.run(postingId, entry.account, entry.amount);
        const overdrawn = entries.some(
          (entry) => entry.account.startsWith(PLAYER_PREFIX) && balance(entry.account) < 0,
        );
        db.exec(overdrawn ? 'ROLLBACK' : 'COMMIT');
        return overdrawn ? 'insufficient' : 'ok';
      } catch (error) {
        undo(db);
        throw error;
      }
    },
  };
}
