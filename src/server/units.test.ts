import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseCards, shuffledDeck } from '../engine/index.ts';
import { commitOf, keystream } from './deal.ts';
import { atOnce, openDb } from './db.ts';
import { cleanName, openPlayers } from './players.ts';
import { DEFAULT_RULES } from '../engine/index.ts';
import { openLedger } from './ledger.ts';
import { payeeSeat } from '../games/big2/index.ts';
import { GameServer, newRoomCode, singaporeDate } from './rooms.ts';
import { openWardrobe } from './wardrobe.ts';

const hands = (texts: string[]) => texts.map((text) => parseCards(text));

test('names are trimmed and inner whitespace collapsed', () => {
  assert.equal(cleanName('  Ah   Beng \n'), 'Ah Beng');
});

test('control and invisible characters are removed from names', () => {
  assert.equal(cleanName('A\u0000h​Beng\u0007'), 'AhBeng');
});

test('names of 1 to 16 characters are accepted, counted by code point', () => {
  assert.equal(cleanName('x'), 'x');
  assert.equal(cleanName('1234567890123456'), '1234567890123456');
  assert.equal(cleanName('牌'.repeat(16)), '牌'.repeat(16));
  assert.equal(cleanName('😀'.repeat(16)), '😀'.repeat(16));
});

test('empty, over-long and non-text names are rejected', () => {
  assert.equal(cleanName(''), null);
  assert.equal(cleanName('   '), null);
  assert.equal(cleanName('12345678901234567'), null);
  assert.equal(cleanName(42), null);
  assert.equal(cleanName(null), null);
});

test('the daily bonus day follows Singapore time', () => {
  assert.equal(singaporeDate(Date.parse('2026-12-18T15:59:59Z')), '2026-12-18');
  assert.equal(singaporeDate(Date.parse('2026-12-18T16:00:00Z')), '2026-12-19');
});

test('room codes are 6 characters from the unambiguous alphabet', () => {
  for (let i = 0; i < 200; i++) assert.match(newRoomCode(() => false), /^[A-HJ-NP-Z2-9]{6}$/);
});

test('a room code already in use is drawn again', () => {
  const candidates: string[] = [];
  const code = newRoomCode((candidate) => {
    candidates.push(candidate);
    return candidates.length === 1;
  });
  assert.equal(candidates.length, 2);
  assert.equal(code, candidates[1]);
});

test('a present human who wins receives the pool', () => {
  assert.equal(payeeSeat(1, hands(['3d', '', '4d', '5d']), [true, true, false, false]), 1);
});

test('when a bot wins, the pool goes to the human with the fewest cards', () => {
  assert.equal(payeeSeat(2, hands(['3d 4d 5d', '6d 7d', '', '8d']), [true, true, false, false]), 1);
});

test('equal card counts are split by who holds fewer 2s', () => {
  assert.equal(payeeSeat(2, hands(['3d 2s', '6d 7d', '', '8d']), [true, true, false, false]), 1);
  assert.equal(payeeSeat(2, hands(['3d 4d', '6d 2d', '', '8d']), [true, true, false, false]), 0);
});

test('a remaining tie goes to the seat closest after the winner in turn order', () => {
  assert.equal(payeeSeat(2, hands(['3d 4d', '6d 7d', '', '8d 9d']), [true, true, false, true]), 3);
  assert.equal(payeeSeat(0, hands(['', '6d 7d', '3d 4d', '8d 9d']), [false, true, true, true]), 1);
});

test('a human who left the game is never paid, even if their seat wins', () => {
  assert.equal(payeeSeat(0, hands(['', '6d 7d', '3d 4d 5d', '8d']), [false, true, true, false]), 1);
  assert.equal(payeeSeat(0, hands(['', '6d', '3d', '8d']), [false, false, false, false]), null);
});

test('the deal commitment is the SHA-256 of the seed in hex', () => {
  const seed = Buffer.alloc(32, 7);
  assert.equal(commitOf(seed), createHash('sha256').update(seed).digest('hex'));
});

test('the keystream is SHA-256(seed ‖ big-endian block counter), block after block', () => {
  const seed = Buffer.alloc(32, 7);
  const block = (counter: number) => {
    const suffix = Buffer.alloc(4);
    suffix.writeUInt32BE(counter);
    return [...createHash('sha256').update(seed).update(suffix).digest()];
  };
  const next = keystream(seed);
  const produced = Array.from({ length: 70 }, () => next());
  assert.deepEqual(produced, [...block(0), ...block(1), ...block(2)].slice(0, 70));
});

test('a seed always deals the same deck', () => {
  const seed = Buffer.alloc(32, 9);
  assert.deepEqual(shuffledDeck(keystream(seed)), shuffledDeck(keystream(seed)));
});

test('an error while a game is being settled is reported instead of taking the server down', async () => {
  const real = openLedger(':memory:');
  const reported: unknown[] = [];
  const flaky = {
    ...real,
    post(key: string, kind: string, entries: Parameters<typeof real.post>[2]) {
      if (key.startsWith('payout:')) throw new Error('disk full');
      return real.post(key, kind, entries);
    },
  };
  const game = new GameServer({
    ledger: flaky,
    wardrobe: openWardrobe(':memory:'),
    tellWardrobe: () => {},
    send: () => {},
    isOnline: () => true,
    now: Date.now,
    botDelayMs: [0, 1],
    turnMsOverride: 2,
    awayTurnMs: 2,
    waitingGraceMs: 60_000,
    moveRateLimitMs: 0,
    reportError: (error) => reported.push(error),
  });
  const ann = { id: 'ann', name: 'Ann' };
  game.grantSignup(ann.id);
  game.connected(ann);
  game.createRoom(ann, 'big2', { timerSec: 20, rules: DEFAULT_RULES });
  game.start(ann);
  for (let i = 0; i < 400 && reported.length === 0; i++) await new Promise((done) => setTimeout(done, 10));
  game.close();
  assert.equal(reported.length, 1);
  assert.match(String(reported[0]), /disk full/);
});

test('a code for another phone is not used up when the move itself cannot be written', () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    const players = openPlayers(dbPath);
    const { player } = players.register('Ann');
    const code = players.moveOut(player.id);
    // Something is wrong with where the new phone would be written down.
    const other = new DatabaseSync(dbPath);
    other.exec('ALTER TABLE devices RENAME TO elsewhere');
    assert.throws(() => players.moveIn(code));
    other.exec('ALTER TABLE elsewhere RENAME TO devices');
    other.close();
    assert.equal(players.moveIn(code)?.player.id, player.id);
    players.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a name that draws nothing is no name', () => {
  // A Hangul filler, braille blanks, a selector with nothing to select, accents on nothing, a space that is not a space.
  for (const blank of ['\u3164', '\u2800\u2800\u2800', '\u115F\u1160', '\uFFA0', '\uFE0F', '\u0301\u0302', '\u200B\u2060', ' \u3000 ', '\u034F', '\u{E0041}\u{E0042}'])
    assert.equal(cleanName(blank), null, [...blank].map((letter) => letter.codePointAt(0)!.toString(16)).join(' '));
  // Next to something that can be seen, they are left out, and leave no gap behind.
  assert.equal(cleanName('\u3164Ann\u2800'), 'Ann');
  assert.equal(cleanName('Ann \u200B\u3164 Lee'), 'Ann Lee');
  assert.equal(cleanName('Ann\tLee\n'), 'Ann Lee');
  // An accent with no letter under it would sit on whatever stands before the name.
  assert.equal(cleanName('\u0301Ann \u0302Lee'), 'Ann Lee');
  // Letters that turn the line around are not part of a name.
  assert.equal(cleanName('\u202Eeel nnA'), 'eel nnA');
});

test('a letter keeps two accents at most, and a sign as wide as a word is left out', () => {
  const stacked = `Z${'\u0301\u0302\u0303\u0304\u0305\u0306\u0307\u0308\u0309\u030A\u030B\u030C\u030D\u030E\u030F'}`;
  // The first is part of the letter itself, as it is written here; two more may stand on it.
  assert.equal(cleanName(stacked), '\u0179\u0302\u0303');
  assert.equal(cleanName('\uFDFD'.repeat(16)), null);
  assert.equal(cleanName('A\uFDFDB\uFDFA'), 'AB');
  // Sixteen letters with all their accents are sixteen letters still, and no longer than that on the plate.
  const loud = 'Z\u0301\u0302\u0303\u0304'.repeat(16);
  assert.equal(cleanName(loud), null, 'three signs a letter are too many for sixteen');
  assert.equal([...cleanName('e\u0301'.repeat(16))!].length, 16);
});

test('names as people here write them come through as they are', () => {
  for (const name of ['阿明', '陳美玲', 'Siti Nurhaliza', 'Nur Aisyah Ali', 'தமிழ்', 'ஸ்ரீதேவி', 'முருகன்', 'Nguyễn', 'น้ำ', 'ที่รัก', 'محمد', '김민준', 'たなか', 'José', "O'Neil", 'Ah Beng 88', '老王_2', '😀👍🏽', '❤️', '🇲🇾🇸🇬', '1️⃣号'])
    assert.equal(cleanName(name), name.normalize('NFC'), name);
  // Typed with the accents as letters of their own, it is the same name.
  assert.equal(cleanName('Nguye\u0302\u0303n'), 'Nguyễn');
});

test('a code for another phone works for a quarter of an hour', () => {
  const players = openPlayers(':memory:');
  const { player } = players.register('Ann');
  const at = Date.UTC(2026, 11, 24, 12);
  const late = players.moveOut(player.id, at);
  assert.equal(players.moveIn(late, at + 15 * 60_000 + 1), null, 'too late');
  assert.equal(players.moveIn(late, at + 60_000), null, 'and gone for good');
  const code = players.moveOut(player.id, at);
  assert.equal(players.moveIn(code, at + 14 * 60_000)?.player.id, player.id);
  // Whatever is not text is no code.
  for (const odd of [null, 12, {}, { toString: 1 }, ['x']]) assert.equal(players.moveIn(odd, at), null);
});

test('data from before codes had an end goes on working', () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    // As the first servers made it.
    const old = new DatabaseSync(dbPath);
    old.exec(`
      CREATE TABLE players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, adult_confirmed_at TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE moves (player_id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE);
      CREATE TABLE devices (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id));
      INSERT INTO players VALUES ('p1', 'hash', 'Ann', 'then', 'then');
      INSERT INTO moves VALUES ('p1', 'a code from then');
    `);
    old.close();
    for (let run = 0; run < 2; run++) {
      const players = openPlayers(dbPath);
      const code = players.moveOut('p1');
      assert.equal(players.moveIn(code)?.player.name, 'Ann');
      players.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an error in the middle of writes that belong together is the error that is heard, and nothing of them stays', () => {
  const db = openDb(':memory:');
  db.exec('CREATE TABLE things (name TEXT PRIMARY KEY)');
  // SQLite ends the writing by itself here, as it does when the disk is full. Taking it back again finds nothing to take back.
  assert.throws(
    () =>
      atOnce(db, () => {
        db.exec("INSERT INTO things VALUES ('one')");
        db.exec('ROLLBACK');
        throw new Error('the disk is full');
      }),
    /the disk is full/,
  );
  assert.throws(
    () =>
      atOnce(db, () => {
        db.exec("INSERT INTO things VALUES ('two')");
        throw new Error('something else');
      }),
    /something else/,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM things').get()!.n, 0);
  // And the next writes go through as if nothing had been.
  atOnce(db, () => db.exec("INSERT INTO things VALUES ('three')"));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM things').get()!.n, 1);
  db.close();
});
