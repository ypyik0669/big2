import { DatabaseSync } from 'node:sqlite';

/**
 * How long a write waits for another program that is writing to the same file: a backup, the owner's look at the
 * orders. Without it the write fails at once. The whole server waits with it, so it is not long.
 */
export const BUSY_MS = 2000;

/** Opens the data file the way every part of the server uses it. */
export function openDb(dbPath: string, busyMs = BUSY_MS): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = ${Math.max(0, Math.round(busyMs))};`);
  return db;
}

/** For writes that belong together: all that `run` writes is there afterwards, or none of it. */
export function atOnce<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    undo(db);
    throw error;
  }
}

/**
 * Takes back what has been written since BEGIN. After some errors, a full disk for one, SQLite has done that
 * itself; saying so again must not hide what went wrong in the first place.
 */
export function undo(db: DatabaseSync) {
  try {
    db.exec('ROLLBACK');
  } catch {
    // Nothing was left to take back.
  }
}
