/** Nobody is ever short of chips for a seat: whoever is, is filled up to what a new player has, and told so. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ServerMsg } from '../shared/protocol.ts';
import { createApp } from './app.ts';
import { acct, openLedger, type Ledger } from './ledger.ts';
import { Client, FAST, OPTIONS, PATIENT, type Msg } from './test-client.ts';

/** A server on a data file, and a second hand on that file with which a test takes chips away. */
async function withChips(overrides: object, run: (port: number, ledger: Ledger, leave: (client: Client, chips: number) => void, dbPath: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  const app = createApp({ dbPath, ...FAST, ...overrides });
  const port = await app.listen(0, '127.0.0.1');
  const ledger = openLedger(dbPath);
  let drains = 0;
  /** Leaves this player with so many chips, as if the rest had been lost at tables. */
  const leave = (client: Client, chips: number) => {
    const account = acct.player(client.player.id);
    const amount = ledger.balance(account) - chips;
    ledger.post(`test:drain:${++drains}`, 'test', [
      { account, amount: -amount },
      { account: acct.grants, amount },
    ]);
  };
  try {
    await run(port, ledger, leave, dbPath);
  } finally {
    ledger.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const players = (client: Client): Msg<'player'>[] => client.seen.filter((msg): msg is Msg<'player'> => msg.t === 'player');
const refills = (client: Client): number[] => players(client).flatMap(({ player, refilled }) => (refilled ? [player.chips] : []));
const kinds = (client: Client, ...of: ServerMsg['t'][]) => client.seen.map(({ t }) => t).filter((t) => of.includes(t));

test('somebody who is short of chips for a seat is filled up when they open a table, and told so', async () => {
  await withChips({}, async (port, ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    leave(ann, 99);
    assert.equal(await ann.chips(), 99);
    const code = await ann.createRoom();
    assert.match(code, /^[A-Z2-9]{6}$/);
    const { player, refilled } = await ann.next('player');
    assert.deepEqual([player.chips, refilled], [900, true]);
    assert.ok(!ann.seen.some((msg) => msg.t === 'error'));
    // It is written down as what it is, once.
    assert.deepEqual(ledger.keysWithPrefix('refill:'), [`refill:${ann.player.id}:1`]);
    assert.equal(ledger.balance(acct.player(ann.player.id)), 900);
  });
});

test('and when they join one', async () => {
  await withChips({}, async (port, _ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    const code = await ben.createRoom();
    leave(ann, 0);
    await ann.join(code);
    const { player, refilled } = await ann.next('player');
    assert.deepEqual([player.chips, refilled], [900, true]);
    // With enough for a seat, nothing is filled up: Ben was told of his chips without it.
    assert.deepEqual(players(ben).map(({ refilled }) => refilled), [undefined]);
  });
});

test('somebody without a seat who comes back short of chips is filled up before anything else, once', async () => {
  await withChips({}, async (port, ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    leave(ann, 40);
    ann.close();
    const back = await Client.resume(port, ann.token);
    assert.equal(back.player.chips, 40, 'as she left it');
    assert.equal((await back.next('room')).room, null);
    assert.deepEqual(refills(back), [1000]);
    // A page takes the news of its table as the end of the greeting: the chips are there by then.
    assert.deepEqual(kinds(back, 'welcome', 'player', 'room'), ['welcome', 'player', 'room']);
    back.close();
    const again = await Client.resume(port, ann.token);
    await again.next('room');
    assert.deepEqual([again.player.chips, refills(again)], [1000, []]);
    assert.equal(ledger.keysWithPrefix('refill:').length, 1);
  });
});

test('somebody whose fee is held at a table is not filled up for that alone', async () => {
  await withChips({}, async (port, ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    leave(ann, 120);
    await ann.createRoom();
    assert.equal(await ann.chips(), 20);
    ann.close();
    const back = await Client.resume(port, ann.token);
    assert.ok((await back.next('room')).room, 'she still sits there');
    assert.deepEqual([back.player.chips, refills(back)], [20, []]);
    // Leaving brings the fee back, and that is enough for a seat again.
    back.send({ t: 'leaveRoom', waiting: true });
    assert.equal((await back.next('room')).room, null);
    assert.deepEqual([(await back.next('player')).player.chips, refills(back)], [120, []]);
    assert.deepEqual(ledger.keysWithPrefix('refill:'), []);
  });
});

test('somebody who walks away from a game with too little left for another seat is filled up', async () => {
  await withChips(PATIENT, async (port, _ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    leave(ann, 150);
    const code = await ann.createRoom();
    await ben.join(code);
    ann.send({ t: 'start' });
    await ann.next('game');
    // The fee stays in the pool. Fifty are left.
    ann.send({ t: 'leaveRoom' });
    while ((await ann.next('room')).room !== null);
    // The news of her chips comes after the news that she sits nowhere, and before the answer to this.
    assert.equal(await ann.chips(), 1000);
    assert.deepEqual(refills(ann), [1000]);
  });
});

test('when the next game at a table is due, whoever is short for it is filled up and keeps the seat', async () => {
  await withChips({}, async (port, ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    leave(ann, 120);
    leave(ben, 120);
    const code = await ann.createRoom(OPTIONS);
    await ben.join(code);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    const [hers, his] = await Promise.all([ann.next('gameOver', 30_000), ben.next('gameOver', 30_000)]);
    const [winner, loser] = hers.result.yourDelta > 0 ? [ann, ben] : [ben, ann];
    assert.equal(his.result.yourDelta + hers.result.yourDelta, 0);
    // The one who lost had 20 left: filled up to 1,000, and the fee for the next game held out of that.
    for (;;) {
      const { room } = await loser.next('room');
      if (room?.phase !== 'waiting' || room.round !== 2) continue;
      assert.equal(room.seats.filter(({ kind }) => kind === 'human').length, 2);
      break;
    }
    assert.deepEqual([await winner.chips(), await loser.chips()], [120, 900]);
    assert.deepEqual([refills(winner), refills(loser)], [[], [900]]);
    assert.deepEqual(ledger.keysWithPrefix('refill:'), [`refill:${loser.player.id}:1`]);
  });
});

test('every time somebody is filled up is written down by itself', async () => {
  await withChips({}, async (port, ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    for (const [time, chips] of [[1, 10], [2, 99], [3, 0]] as const) {
      leave(ann, chips);
      await ann.createRoom();
      ann.send({ t: 'leaveRoom', waiting: true });
      assert.equal((await ann.next('room')).room, null);
      assert.equal(ledger.keysWithPrefix(`refill:${ann.player.id}:`).length, time);
      assert.equal(await ann.chips(), 1000);
    }
    // The chips came from where sign-up and daily chips come from, and nothing was made or lost on the way.
    assert.equal(ledger.balance(acct.grants) + ledger.balance(acct.player(ann.player.id)), 0);
  });
});

test('the last to leave a game is told once what they have again, after the news that they sit nowhere', async () => {
  await withChips(PATIENT, async (port, _ledger, leave) => {
    const ann = await Client.register(port, 'Ann');
    leave(ann, 150);
    await ann.createRoom();
    ann.send({ t: 'start' });
    await ann.next('game');
    const before = ann.seen.length;
    // Nobody is left to play for: the game is off and the fee comes back. With 150 again, nothing has to be filled up.
    ann.send({ t: 'leaveRoom' });
    while ((await ann.next('room')).room !== null);
    assert.equal(await ann.chips(), 150);
    assert.deepEqual(kinds(ann, 'room', 'player').slice(-2), ['room', 'player']);
    assert.equal(ann.seen.slice(before).filter(({ t }) => t === 'player').length, 1);
    assert.deepEqual(refills(ann), []);
  });
});

test('if chips cannot be written just when somebody comes back short of them, they are let in all the same', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  await withChips({ dbBusyMs: 20 }, async (port, _ledger, leave, dbPath) => {
    const ann = await Client.register(port, 'Ann');
    leave(ann, 40);
    ann.close();
    // Somebody else is writing, and takes longer over it than the server waits.
    const other = new DatabaseSync(dbPath);
    try {
      other.exec('BEGIN IMMEDIATE');
      const back = await Client.resume(port, ann.token);
      assert.equal((await back.next('room')).room, null);
      assert.deepEqual([back.player.chips, refills(back)], [40, []]);
      other.exec('ROLLBACK');
      // At a table they are filled up after all.
      await back.createRoom();
      const { player, refilled } = await back.next('player');
      assert.deepEqual([player.chips, refilled], [900, true]);
    } finally {
      other.close();
    }
  });
  assert.ok(logged.mock.callCount() > 0, 'what went wrong is written down');
});
