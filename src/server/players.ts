import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { NAME_MAX, ROOM_CODE_ALPHABET } from '../shared/protocol.ts';
import { atOnce, openDb } from './db.ts';

export interface PlayerRecord {
  id: string;
  name: string;
}

export interface PlayerStore {
  /** Creates a player and the secret token their device keeps. Only a hash of the token is stored. */
  register(name: string): { token: string; player: PlayerRecord };
  findByToken(token: string): PlayerRecord | null;
  /** A code with which another device can take this player over. Only the last one counts, and not for long. */
  moveOut(playerId: string, now?: number): string;
  /** Uses such a code up, and gives the device a token of its own. Null if there is no such code, or no longer. */
  moveIn(code: unknown, now?: number): { token: string; player: PlayerRecord } | null;
  close(): void;
}

/**
 * What draws nothing: control and format characters, what Unicode says may be left undrawn (fillers, joiners, tags),
 * and a few blanks that pass for letters or signs. The selectors that say whether a sign is drawn as an emoji stay.
 */
const UNSEEN = /(?![\uFE0E\uFE0F])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800\uFFFC\u{1D159}]/gu;
/** Signs as wide as a word or a line. On a name plate they would push everything else off it. */
const WIDE = /[\uFDFA-\uFDFD\u2E3A\u2E3B\uA9C5\u{12219}\u{1242B}]/gu;
/** More accents on one letter than any language here writes. They pile up over the lines above. */
const PILED = /(\p{M}{2})\p{M}+/gu;
/** Something that can be seen: a letter, a number, a sign. Accents and selectors alone are not. */
const SEEN = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** Returns a display-safe name of 1–16 characters, or null if the input cannot be one. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw
    // Letters with their accents as one sign where there is one: the same name, however it was typed.
    .normalize('NFC')
    .replace(/\s/g, ' ')
    .replace(UNSEEN, '')
    .replace(WIDE, '')
    .replace(PILED, '$1')
    // An accent with no letter under it would sit on whatever stands before the name.
    .replace(/(^| )\p{M}+/gu, '$1')
    .replace(/ +/g, ' ')
    .trim();
  const length = [...name].length;
  return length >= 1 && length <= NAME_MAX && SEEN.test(name) ? name : null;
}

/** Written down by hand and typed in again, and still far too many to guess. */
const MOVE_CODE_LENGTH = 12;
/** Long enough to walk over to the other phone. A code on a slip of paper that is found next week opens nothing. */
export const MOVE_CODE_MS = 15 * 60_000;
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export function openPlayers(dbPath: string, busyMs?: number): PlayerStore {
  const db = openDb(dbPath, busyMs);
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      adult_confirmed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS moves (player_id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, made_at INTEGER);
    CREATE TABLE IF NOT EXISTS devices (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id));
  `);
  // Data from before codes had an end. What it holds of them has no time, and counts as too old.
  if (!db.prepare('PRAGMA table_info(moves)').all().some((column) => column.name === 'made_at')) db.exec('ALTER TABLE moves ADD COLUMN made_at INTEGER');
  const insert = db.prepare(
    'INSERT INTO players (id, token_hash, name, adult_confirmed_at, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  // The device somebody signed up on, and those they have moved to since.
  const select = db.prepare('SELECT id, name FROM players WHERE token_hash = ?1 OR id = (SELECT player_id FROM devices WHERE token_hash = ?1)');
  const putMove = db.prepare(
    'INSERT INTO moves (player_id, code_hash, made_at) VALUES (?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET code_hash = excluded.code_hash, made_at = excluded.made_at',
  );
  const takeMove = db.prepare('DELETE FROM moves WHERE code_hash = ? RETURNING player_id, made_at');
  const addDevice = db.prepare('INSERT INTO devices (token_hash, player_id) VALUES (?, ?)');
  const byId = db.prepare('SELECT id, name FROM players WHERE id = ?');

  return {
    register(name) {
      const player = { id: randomUUID(), name };
      const token = randomBytes(32).toString('base64url');
      const now = new Date().toISOString();
      insert.run(player.id, hashToken(token), name, now, now);
      return { token, player };
    },
    findByToken(token) {
      if (token.length === 0 || token.length > 200) return null;
      const row = select.get(hashToken(token));
      return row ? { id: String(row.id), name: String(row.name) } : null;
    },
    moveOut(playerId, now = Date.now()) {
      let code = '';
      while (code.length < MOVE_CODE_LENGTH) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      putMove.run(playerId, hashToken(code), now);
      return code.match(/.{4}/g)!.join('-');
    },
    moveIn(raw, now = Date.now()) {
      if (typeof raw !== 'string') return null;
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== MOVE_CODE_LENGTH) return null;
      const token = randomBytes(32).toString('base64url');
      // The code is used up and the new phone written down together: a code that is gone with no phone to show for it helps nobody.
      const moved = atOnce(db, () => {
        const taken = takeMove.get(hashToken(code));
        // Too old: it is gone all the same, and opens nothing.
        if (!taken || taken.made_at === null || now - Number(taken.made_at) > MOVE_CODE_MS) return null;
        addDevice.run(hashToken(token), String(taken.player_id));
        return String(taken.player_id);
      });
      if (!moved) return null;
      const row = byId.get(moved)!;
      return { token, player: { id: String(row.id), name: String(row.name) } };
    },
    close: () => db.close(),
  };
}
