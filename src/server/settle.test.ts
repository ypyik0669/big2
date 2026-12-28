/** What a table does when something cannot be written just as chips move: nobody is paid twice, and no table is left that nobody can end. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES } from '../engine/index.ts';
import type { ServerMsg } from '../shared/protocol.ts';
import { acct, openLedger, type Ledger } from './ledger.ts';
import { GameServer, type GameServerDeps } from './rooms.ts';
import { openWardrobe, type Wardrobe } from './wardrobe.ts';

const ANN = { id: 'ann', name: 'Ann' };
const BEN = { id: 'ben', name: 'Ben' };
const BIG2 = { timerSec: 20, rules: DEFAULT_RULES };

/** A server of tables with nothing around it: no network, quick clocks, and whatever part is made to fail. */
function tables(change: { ledger?: (real: Ledger) => Partial<Ledger>; wardrobe?: (real: Wardrobe) => Partial<Wardrobe>; deps?: Partial<GameServerDeps> } = {}) {
  const ledger = openLedger(':memory:');
  const wardrobe = openWardrobe(':memory:');
  const reported: string[] = [];
  const sent: Record<string, ServerMsg[]> = { ann: [], ben: [] };
  const online = new Set(['ann', 'ben']);
  const game = new GameServer({
    ledger: { ...ledger, ...change.ledger?.(ledger) },
    wardrobe: { ...wardrobe, ...change.wardrobe?.(wardrobe) },
    tellWardrobe: () => {},
    send: (player, msg) => void sent[player]?.push(msg),
    isOnline: (player) => online.has(player),
    now: Date.now,
    botDelayMs: [0, 1],
    turnMsOverride: 2,
    awayTurnMs: 2,
    waitingGraceMs: 60_000,
    moveRateLimitMs: 0,
    reportError: (error) => reported.push(String(error)),
    ...change.deps,
  });
  for (const player of [ANN, BEN]) {
    game.grantSignup(player.id);
    game.connected(player);
  }
  const chips = (player: { id: string }) => ledger.balance(acct.player(player.id));
  /** The last table either of them was told they sit at. */
  const code = (): string => {
    const told = [...sent.ann!, ...sent.ben!].findLast((msg) => msg.t === 'room' && msg.room !== null);
    return told?.t === 'room' ? told.room!.code : '';
  };
  /** Where this player sits, as far as they have been told. */
  const seatedAt = (player: { id: string }): string | null => {
    const told = sent[player.id]!.findLast((msg) => msg.t === 'room');
    return told?.t === 'room' && told.room ? told.room.code : null;
  };
  /** Both sit at a table of Big 2, and nobody touches a card: the clocks play the game to its end. */
  const playBig2 = async (until: () => boolean) => {
    game.createRoom(ANN, 'big2', BIG2);
    game.joinRoom(BEN, code(), true);
    game.start(ANN);
    for (let i = 0; i < 800 && !until(); i++) await new Promise((done) => setTimeout(done, 10));
    assert.ok(until(), 'the game should have come to its end');
  };
  const escrow = () => {
    const room = ledger.keysWithPrefix('fee:')[0]!.slice('fee:'.length).split(':')[0]!;
    return ledger.balance(acct.escrow(room));
  };
  return { game, ledger, wardrobe, reported, sent, online, chips, code, seatedAt, playBig2, escrow };
}
const over = (sent: ServerMsg[]) => sent.some((msg) => msg.t === 'gameOver');

test('when the pool cannot be paid, the table ends all the same and the fees come back', async () => {
  const { game, reported, sent, chips, seatedAt, playBig2, escrow } = tables({
    ledger: (real) => ({
      post(key, kind, entries) {
        if (key.startsWith('payout:')) throw new Error('disk full');
        return real.post(key, kind, entries);
      },
    }),
  });
  await playBig2(() => reported.length > 0);
  game.close();
  assert.match(reported[0]!, /disk full/);
  assert.deepEqual([chips(ANN), chips(BEN), escrow()], [1000, 1000, 0]);
  // Neither of them is left at a table that will never go on.
  assert.deepEqual([seatedAt(ANN), seatedAt(BEN)], [null, null]);
  game.createRoom(ANN, 'big2', BIG2);
  assert.ok(seatedAt(ANN), 'she can sit down again');
  assert.ok(!sent.ann!.some((msg) => msg.t === 'error' && msg.code === 'already_in_room'));
});

test('an error after the pool has been paid leaves the game ended, and nobody is paid twice', async () => {
  let failed = false;
  const { game, reported, sent, chips, playBig2, escrow } = tables({
    wardrobe: (real) => ({
      finished(player, won) {
        if (!failed) {
          failed = true;
          throw new Error('disk full');
        }
        return real.finished(player, won);
      },
    }),
  });
  await playBig2(() => over(sent.ann!) && over(sent.ben!));
  assert.match(reported.join(), /disk full/);
  // One of them has the pool of 200, and both have paid in for the next game.
  assert.deepEqual([chips(ANN) + chips(BEN), escrow()], [1800, 200]);
  const room = sent.ben!.findLast((msg) => msg.t === 'room');
  assert.ok(room?.t === 'room' && room.room?.phase === 'waiting' && room.room.round === 2, 'the table waits for its next game');
  game.leaveRoom(ANN, false);
  game.leaveRoom(BEN, false);
  game.close();
  assert.deepEqual([chips(ANN) + chips(BEN), escrow()], [2000, 0]);
});

test('a pool that was written although the writing seemed to fail is not paid again as refunds', async () => {
  const { game, reported, chips, playBig2, escrow } = tables({
    ledger: (real) => ({
      post(key, kind, entries) {
        const posted = real.post(key, kind, entries);
        if (key.startsWith('payout:')) throw new Error('the answer was lost');
        return posted;
      },
    }),
  });
  await playBig2(() => reported.length > 0);
  game.close();
  assert.deepEqual([chips(ANN) + chips(BEN), escrow()], [2000, 0]);
  assert.deepEqual([chips(ANN), chips(BEN)].sort((a, b) => a - b), [900, 1100]);
});

test('somebody whose fee cannot be given back yet keeps the seat, and cannot sit down twice', () => {
  let failed = false;
  const { game, sent, chips, seatedAt } = tables({
    ledger: (real) => ({
      post(key, kind, entries) {
        if (key.startsWith('refund:') && !failed) {
          failed = true;
          throw new Error('database is locked');
        }
        return real.post(key, kind, entries);
      },
    }),
  });
  game.createRoom(ANN, 'gate', {});
  const first = seatedAt(ANN);
  assert.throws(() => game.leaveRoom(ANN, true), /locked/);
  game.createRoom(ANN, 'gate', {});
  assert.deepEqual([sent.ann!.findLast((msg) => msg.t === 'error'), seatedAt(ANN), chips(ANN)], [{ t: 'error', code: 'already_in_room' }, first, 900]);
  // The next try goes through.
  game.leaveRoom(ANN, true);
  assert.deepEqual([seatedAt(ANN), chips(ANN)], [null, 1000]);
  game.close();
});

test('somebody who is away from a waiting table is tried again later, if the fee cannot be given back at first', async () => {
  let failed = false;
  const { game, reported, online, chips } = tables({
    ledger: (real) => ({
      post(key, kind, entries) {
        if (key.startsWith('refund:') && !failed) {
          failed = true;
          throw new Error('database is locked');
        }
        return real.post(key, kind, entries);
      },
    }),
    deps: { waitingGraceMs: 20 },
  });
  game.createRoom(ANN, 'gate', {});
  online.delete('ann');
  game.disconnected('ann');
  for (let i = 0; i < 100 && chips(ANN) !== 1000; i++) await new Promise((done) => setTimeout(done, 10));
  game.close();
  assert.match(reported.join(), /locked/);
  assert.equal(chips(ANN), 1000);
});

test('when everybody leaves a game and one fee cannot be given back, the others are, and the table is gone', async () => {
  const { game, ledger, reported, chips, seatedAt } = tables({
    ledger: (real) => ({
      post(key, kind, entries) {
        if (key.startsWith('refund:') && key.includes(':ann:')) throw new Error('database is locked');
        return real.post(key, kind, entries);
      },
    }),
    deps: { turnMsOverride: 60_000 },
  });
  game.createRoom(ANN, 'gate', {});
  const code = seatedAt(ANN)!;
  game.joinRoom(BEN, code, true);
  game.start(ANN);
  game.leaveRoom(ANN, false);
  game.leaveRoom(BEN, false);
  game.close();
  assert.match(reported.join(), /locked/);
  assert.deepEqual([chips(ANN), chips(BEN)], [900, 1000]);
  game.joinRoom(BEN, code, true);
  assert.equal(seatedAt(BEN), null, 'there is no such table any more');
  // What could not be written comes back when the server starts again. (Here the same ledger, without the fault.)
  const next = new GameServer({ ledger, wardrobe: openWardrobe(':memory:'), tellWardrobe: () => {}, send: () => {}, isOnline: () => false, now: Date.now, botDelayMs: [0, 1], awayTurnMs: 2, waitingGraceMs: 60_000, moveRateLimitMs: 0 });
  assert.equal(next.recoverEscrow(), 1);
  assert.equal(chips(ANN), 1000);
});

// --- What is kept in memory -------------------------------------------------

test('nothing is kept of somebody who has neither a seat nor a connection', async () => {
  const forgotten: string[] = [];
  const { game, online } = tables({ wardrobe: () => ({ forget: (player) => void forgotten.push(player) }), deps: { moveRateLimitMs: 250, turnMsOverride: 60_000, waitingGraceMs: 20 } });
  const kept = () => {
    const { records, moves } = game as unknown as { records: Map<string, unknown>; moves: Map<string, unknown> };
    return [[...records.keys()].sort(), [...moves.keys()].sort()];
  };
  assert.deepEqual(kept(), [['ann', 'ben'], []]);
  // She plays, so that her moves are counted, and walks away from the game. He looks on from the lobby.
  game.createRoom(ANN, 'gate', {});
  game.start(ANN);
  game.answer(ANN, { ask: 99, move: { t: 'pass' } });
  assert.deepEqual(kept(), [['ann', 'ben'], ['ann']]);
  game.leaveRoom(ANN, false);
  assert.deepEqual(kept(), [['ann', 'ben'], ['ann']], 'she is still connected');
  online.delete('ann');
  game.disconnected('ann');
  assert.deepEqual([kept(), forgotten], [[['ben'], []], ['ann']]);

  // He sits at a waiting table and drops off: he is remembered for as long as his seat is kept.
  game.createRoom(BEN, 'gate', {});
  online.delete('ben');
  game.disconnected('ben');
  assert.deepEqual(kept()[0], ['ben']);
  for (let i = 0; i < 100 && kept()[0]!.length > 0; i++) await new Promise((done) => setTimeout(done, 10));
  game.close();
  assert.deepEqual([kept(), forgotten], [[[], []], ['ann', 'ben']]);
});
