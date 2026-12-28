import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { shuffledDeck, sortCards, DEFAULT_RULES } from '../engine/index.ts';
import type { ClientMsg, ErrorCode, RoomOptions, ServerMsg } from '../shared/protocol.ts';
import { WebSocket as RawSocket } from 'ws';
import { createApp, DEFAULTS } from './app.ts';
import { acct, openLedger } from './ledger.ts';
import { Client, FAST, OPTIONS, PATIENT, withApp, type Msg } from './test-client.ts';

/** Two registered humans seated at one table: Ann hosts in seat 0, Ben sits in seat 1. */
async function twoAtTable(port: number) {
  const ann = await Client.register(port, 'Ann');
  const ben = await Client.register(port, 'Ben');
  const code = await ann.createRoom();
  await ben.join(code);
  return { ann, ben, code };
}

const sha256Hex = (hex: string) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

/** Re-deals from a revealed seed, independently of the server's own code. */
function dealFromSeed(seedHex: string): number[][] {
  const seed = Buffer.from(seedHex, 'hex');
  let block = Buffer.alloc(0);
  let offset = 0;
  let counter = 0;
  const deck = shuffledDeck(() => {
    if (offset >= block.length) {
      const suffix = Buffer.alloc(4);
      suffix.writeUInt32BE(counter++);
      block = createHash('sha256').update(seed).update(suffix).digest();
      offset = 0;
    }
    return block[offset++]!;
  });
  const hands: number[][] = [[], [], [], []];
  deck.forEach((card, k) => hands[k % 4]!.push(card));
  return hands.map(sortCards);
}

/** Paths of every array of numbers inside a message, e.g. "game.hand". */
function numberArrayPaths(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    if (value.length > 0 && value.every((item) => typeof item === 'number')) return [path];
    return value.flatMap((item) => numberArrayPaths(item, path));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => numberArrayPaths(inner, path ? `${path}.${key}` : key));
  }
  return [];
}

// --- Accounts ---------------------------------------------------------------

test('registration needs the 18+ confirmation', async () => {
  await withApp({}, async (port) => {
    const client = await Client.open(port);
    client.send({ t: 'hello' });
    await client.next('welcome');
    assert.equal(await client.errorFor({ t: 'register', name: 'Ann', adult: false }), 'adult_required');
  });
});

test('registration rejects empty and over-long names', async () => {
  await withApp({}, async (port) => {
    const client = await Client.open(port);
    assert.equal(await client.errorFor({ t: 'register', name: '   ', adult: true }), 'name_invalid');
    assert.equal(await client.errorFor({ t: 'register', name: '12345678901234567', adult: true }), 'name_invalid');
  });
});

test('a new player starts with 1,000 chips', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    assert.equal(ann.player.name, 'Ann');
    assert.equal(ann.player.chips, 1000);
    assert.equal(ann.player.dailyAvailable, true);
  });
});

test('a registered connection cannot register again', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    assert.equal(await ann.errorFor({ t: 'register', name: 'Ann2', adult: true }), 'already_registered');
  });
});

test('the device token brings back the same player', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const again = await Client.resume(port, ann.token);
    assert.equal(again.player.id, ann.player.id);
    assert.equal(again.player.chips, 1000);
  });
});

test('an unknown token is treated as a new visitor', async () => {
  await withApp({}, async (port) => {
    const client = await Client.open(port);
    client.send({ t: 'hello', token: 'not-a-real-token' });
    assert.equal((await client.next('welcome')).player, null);
  });
});

test('requests before registering are refused', async () => {
  await withApp({}, async (port) => {
    const client = await Client.open(port);
    assert.equal(await client.errorFor({ t: 'createRoom', options: OPTIONS }), 'not_registered');
    assert.equal(await client.errorFor({ t: 'claimDaily' }), 'not_registered');
  });
});

test('a second connection with the same token replaces the first', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const code = await ann.createRoom();
    const phone = await Client.resume(port, ann.token);
    const room = (await phone.next('room')).room!;
    assert.equal(room.code, code);
    assert.equal(room.seats.filter((seat) => seat.kind === 'human').length, 1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(ann.closed, true);
    assert.equal(await phone.chips(), 900);
  });
});

test('the daily bonus adds 100 chips once per Singapore day', async () => {
  let now = Date.parse('2026-12-18T03:00:00Z');
  await withApp({ now: () => now }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'claimDaily' });
    const first = (await ann.next('player')).player;
    assert.equal(first.chips, 1100);
    assert.equal(first.dailyAvailable, false);
    assert.equal(await ann.errorFor({ t: 'claimDaily' }), 'daily_already_claimed');
    assert.equal(await ann.chips(), 1100);

    now = Date.parse('2026-12-18T16:00:01Z');
    ann.send({ t: 'claimDaily' });
    assert.equal((await ann.next('player')).player.chips, 1200);
  });
});

// --- Rooms ------------------------------------------------------------------

test('hosting a table holds a 100-chip fee and leaving before the game refunds it', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'createRoom', options: OPTIONS });
    const room = (await ann.next('room')).room!;
    assert.match(room.code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(room.phase, 'waiting');
    assert.equal(room.fee, 100);
    assert.equal(room.hostSeat, 0);
    assert.equal(room.yourSeat, 0);
    assert.deepEqual(room.options, OPTIONS);
    assert.equal(await ann.chips(), 900);

    ann.send({ t: 'leaveRoom' });
    assert.equal((await ann.next('room')).room, null);
    assert.equal(await ann.chips(), 1000);
  });
});

test('room options outside the allowed choices are refused', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const bad = (options: unknown) => ann.errorFor({ t: 'createRoom', options } as ClientMsg);
    assert.equal(await bad({ timerSec: 10, rules: DEFAULT_RULES }), 'bad_message');
    assert.equal(await bad({ timerSec: 20, rules: { flushCompare: 'x', passRule: 'reenter' } }), 'bad_message');
    assert.equal(await bad(null), 'bad_message');
    assert.equal(await ann.chips(), 1000);
  });
});

test('joining takes the next seat, tells everyone, and holds the fee', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    const code = await ann.createRoom();
    const seenByBen = await ben.join(code.toLowerCase());
    assert.equal(seenByBen.yourSeat, 1);
    assert.deepEqual(seenByBen.seats.map((seat) => seat.kind), ['human', 'human', 'empty', 'empty']);
    assert.deepEqual(seenByBen.seats.slice(0, 2).map((seat) => seat.name), ['Ann', 'Ben']);
    const seenByAnn = (await ann.next('room')).room!;
    assert.equal(seenByAnn.yourSeat, 0);
    assert.equal(seenByAnn.seats[1]!.name, 'Ben');
    assert.equal(await ben.chips(), 900);
  });
});

test('joining fails for unknown codes, full tables and players already seated', async () => {
  await withApp({}, async (port) => {
    const players = await Promise.all(['A', 'B', 'C', 'D', 'E'].map((name) => Client.register(port, name)));
    const [host, b, c, d, late] = players as [Client, Client, Client, Client, Client];
    assert.equal(await late.errorFor({ t: 'joinRoom', code: 'ZZZZZZ' }), 'room_not_found');
    assert.equal(await late.errorFor({ t: 'joinRoom', code: 42 } as unknown as ClientMsg), 'bad_message');
    const code = await host.createRoom();
    for (const guest of [b, c, d]) await guest.join(code);
    assert.equal(await late.errorFor({ t: 'joinRoom', code }), 'room_full');
    assert.equal(await late.chips(), 1000);
    assert.equal(await b.errorFor({ t: 'createRoom', options: OPTIONS }), 'already_in_room');
    assert.equal(await b.errorFor({ t: 'joinRoom', code }), 'already_in_room');
    assert.equal(await b.chips(), 900);
  });
});

test('leaving and rejoining in the same round charges the fee again', async () => {
  await withApp({}, async (port) => {
    const { ben, code } = await twoAtTable(port);
    ben.send({ t: 'leaveRoom' });
    assert.equal((await ben.next('room')).room, null);
    assert.equal(await ben.chips(), 1000);
    await ben.join(code);
    assert.equal(await ben.chips(), 900);
  });
});

test('only the host can start the game', async () => {
  await withApp({}, async (port) => {
    const { ben } = await twoAtTable(port);
    assert.equal(await ben.errorFor({ t: 'start' }), 'not_host');
  });
});

test('an impatient second tap on Start is not answered with an error', async () => {
  await withApp(PATIENT, async (port) => {
    const host = await Client.register(port, 'Mei');
    await host.createRoom();
    host.send({ t: 'start' });
    host.send({ t: 'start' });
    const dealt = (await host.next('game')).game;
    // Something else it answers, so that everything before it has been dealt with.
    host.send({ t: 'hello', token: host.token });
    await host.next('welcome');
    assert.deepEqual(host.seen.filter((msg) => msg.t === 'error'), []);
    // A bot may have moved in the meantime, which is one more message about the same game.
    const deals = new Set(host.seen.filter((msg) => msg.t === 'game').map((msg) => msg.game.deckCommit));
    assert.deepEqual([...deals], [dealt.deckCommit], 'and the game that has begun goes on');
    host.close();
  });
});

test('when the host leaves a waiting room the next player becomes host', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.send({ t: 'leaveRoom' });
    let room = (await ben.next('room')).room!;
    while (room.seats[0]!.kind !== 'empty') room = (await ben.next('room')).room!;
    assert.equal(room.hostSeat, 1);
    assert.equal(room.yourSeat, 1);
  });
});

test('when the host leaves, the role goes to someone who is there', async () => {
  await withApp({}, async (port) => {
    const { ann, ben, code } = await twoAtTable(port);
    const cat = await Client.register(port, 'Cat');
    let room = await cat.join(code);
    ben.close();
    while (room.seats[1]!.connected !== false) room = (await cat.next('room')).room!;
    ann.send({ t: 'leaveRoom' });
    while (room.seats[0]!.kind !== 'empty') room = (await cat.next('room')).room!;
    assert.equal(room.hostSeat, 2);
  });
});

test('while the host is away, anyone at the table can start the game', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    assert.equal(await ben.errorFor({ t: 'start' }), 'not_host');
    ann.close();
    let room = (await ben.next('room')).room!;
    while (room.seats[0]!.connected !== false) room = (await ben.next('room')).room!;
    assert.equal(room.hostSeat, 0, 'the host is still the host when they come back');
    ben.send({ t: 'start' });
    assert.equal((await ben.next('game')).game.seq, 0);
  });
});

test('a player who drops out of a waiting room loses the seat after the grace period and is refunded', async () => {
  await withApp({ waitingGraceMs: 40 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ben.close();
    let room = (await ann.next('room')).room!;
    while (room.seats[1]!.kind !== 'empty') room = (await ann.next('room', 2000)).room!;
    const back = await Client.resume(port, ben.token);
    assert.equal(back.player.chips, 1000);
    assert.equal((await back.next('room')).room, null);
  });
});

test('a player who reconnects within the grace period keeps the seat', async () => {
  await withApp({ waitingGraceMs: 150 }, async (port) => {
    const { ben, code } = await twoAtTable(port);
    ben.close();
    const back = await Client.resume(port, ben.token);
    assert.equal((await back.next('room')).room!.code, code);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(await back.chips(), 900);
    assert.equal(await back.errorFor({ t: 'createRoom', options: OPTIONS }), 'already_in_room');
  });
});

// --- Playing ----------------------------------------------------------------

test('starting fills empty seats with bots and deals 13 cards to each seat', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.send({ t: 'start' });
    let room = (await ben.next('room')).room!;
    while (room.phase !== 'playing') room = (await ben.next('room')).room!;
    assert.deepEqual(room.seats.map((seat) => seat.kind), ['human', 'human', 'bot', 'bot']);
    assert.deepEqual(room.seats.slice(2).map((seat) => seat.botNo), [1, 2]);
    const game = (await ben.next('game')).game;
    assert.equal(game.yourSeat, 1);
    assert.equal(game.hand.length, 13);
    assert.deepEqual(game.counts, [13, 13, 13, 13]);
    assert.deepEqual(game.hand, sortCards(game.hand));
    assert.equal(game.isOpening, true);
    assert.match(game.deckCommit, /^[0-9a-f]{64}$/);
  });
});

test('a human to act is given the full turn time', async () => {
  await withApp({ ...FAST, turnMsOverride: undefined }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.createRoom({ timerSec: 45, rules: DEFAULT_RULES });
    ann.send({ t: 'start' });
    const game = await ann.gameAtTurnOf([0]);
    const remaining = game.deadline - game.serverNow;
    assert.ok(remaining > 44_000 && remaining <= 45_000, `expected about 45 s, got ${remaining} ms`);
    assert.ok(Number.isInteger(game.deadline));
  });
});

test('two humans and two bots play a whole game: the pool is paid out and no chips appear or vanish', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    const resultAnn = (await ann.next('gameOver', 20_000)).result;
    const resultBen = (await ben.next('gameOver', 20_000)).result;

    assert.equal(resultAnn.pool, 200);
    assert.equal(resultAnn.winnerSeat, resultBen.winnerSeat);
    assert.equal(resultAnn.hands[resultAnn.winnerSeat]!.length, 0);
    assert.ok(resultAnn.paidToSeat === 0 || resultAnn.paidToSeat === 1, 'the pool goes to a human');
    assert.deepEqual([resultAnn.yourDelta, resultBen.yourDelta].sort((a, b) => a - b), [-100, 100]);

    for (const client of [ann, ben]) {
      client.send({ t: 'leaveRoom' });
      while ((await client.next('room')).room !== null);
    }
    const chips = [await ann.chips(), await ben.chips()];
    assert.equal(chips[0]! + chips[1]!, 2000);
    assert.deepEqual([...chips].sort((a, b) => a - b), [900, 1100]);
    assert.equal(chips[resultAnn.paidToSeat]!, 1100);
  });
});

test('before the game ends a player is only ever sent their own hand and cards already played', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    const { result } = await ann.next('gameOver', 20_000);

    const beforeEnd = ann.seen.slice(0, ann.seen.findIndex((msg) => msg.t === 'gameOver'));
    const games = beforeEnd.filter((msg) => msg.t === 'game');
    assert.ok(games.length > 10);
    const allowed = new Set(['game.hand', 'game.counts', 'game.lastPlay.cards']);
    for (const msg of beforeEnd) {
      for (const path of numberArrayPaths(msg)) assert.ok(allowed.has(path), `unexpected numbers at ${path}`);
      assert.ok(!JSON.stringify(msg).includes('deckSeed'));
    }
    // Every card in her hand views was dealt to her.
    for (const msg of games) {
      for (const card of msg.game.hand) assert.ok(result.startingHand.includes(card));
    }
  });
});

test('the deal can be checked afterwards: the seed matches the commitment and reproduces the hand', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    const commit = (await ann.next('game')).game.deckCommit;
    const resultAnn = (await ann.next('gameOver', 20_000)).result;
    const resultBen = (await ben.next('gameOver', 20_000)).result;
    assert.equal(resultAnn.deckCommit, commit);
    assert.equal(sha256Hex(resultAnn.deckSeed), commit);
    const dealt = dealFromSeed(resultAnn.deckSeed);
    assert.deepEqual(dealt[0], resultAnn.startingHand);
    assert.deepEqual(dealt[1], resultBen.startingHand);
  });
});

test('one human against three bots always gets the pool back, and the next round fee is held', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.createRoom();
    ann.autoplay();
    ann.send({ t: 'start' });
    const { result } = await ann.next('gameOver', 20_000);
    assert.equal(result.pool, 100);
    assert.equal(result.paidToSeat, 0);
    assert.equal(result.yourDelta, 0);
    let room = (await ann.next('room')).room!;
    while (room.phase !== 'waiting') room = (await ann.next('room')).room!;
    assert.equal(room.round, 2);
    assert.deepEqual(room.seats.map((seat) => seat.kind), ['human', 'empty', 'empty', 'empty']);
    assert.equal(await ann.chips(), 900);
    ann.send({ t: 'leaveRoom' });
    while ((await ann.next('room')).room !== null);
    assert.equal(await ann.chips(), 1000);
  });
});

test('a second round can be played at the same table', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.createRoom();
    ann.autoplay();
    ann.send({ t: 'start' });
    await ann.next('gameOver', 20_000);
    let room = (await ann.next('room')).room!;
    while (room.phase !== 'waiting') room = (await ann.next('room')).room!;
    ann.send({ t: 'start' });
    await ann.next('gameOver', 20_000);
    ann.send({ t: 'leaveRoom' });
    while ((await ann.next('room')).room !== null);
    assert.equal(await ann.chips(), 1000);
  });
});

test('the server refuses out-of-turn, stale and malformed moves and stays usable', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    assert.equal(await ann.errorFor({ t: 'play', seq: 0, cards: [0] }), 'no_game');
    ann.send({ t: 'start' });
    const game = await ann.gameAtTurnOf([0, 1]);
    await ben.gameAtTurnOf([0, 1]);
    const [active, waiting] = game.turn === 0 ? [ann, ben] : [ben, ann];
    const hand = (active.seen.findLast((msg) => msg.t === 'game') as Msg<'game'>).game.hand;
    const seq = game.seq;

    assert.equal(await waiting.errorFor({ t: 'pass', seq }), 'not_your_turn');
    assert.equal(await active.errorFor({ t: 'play', seq: seq + 1, cards: [hand[0]!] }), 'stale_seq');
    assert.equal(await active.errorFor({ t: 'play', seq: seq - 1, cards: [hand[0]!] }), 'stale_seq');
    const bad = (cards: unknown) => active.errorFor({ t: 'play', seq, cards } as ClientMsg);
    assert.equal(await bad([99]), 'bad_message');
    assert.equal(await bad([-1]), 'bad_message');
    assert.equal(await bad([1, 1.5]), 'bad_message');
    assert.equal(await bad('x'), 'bad_message');
    assert.equal(await bad([0, 1, 2, 3, 4, 5]), 'bad_message');
    assert.equal(await active.errorFor({ t: 'pass', seq: 'soon' } as unknown as ClientMsg), 'bad_message');
    assert.equal(await active.errorFor({ t: 'dance' } as unknown as ClientMsg), 'bad_message');

    active.sendRaw('not json');
    assert.equal((await active.next('error')).code, 'bad_message');
    active.sendRaw('[]');
    assert.equal((await active.next('error')).code, 'bad_message');

    // None of that moved the game on.
    const legal: ClientMsg = game.lastPlay ? { t: 'pass', seq } : { t: 'play', seq, cards: [hand[0]!] };
    active.send(legal);
    assert.equal((await waiting.next('game')).game.seq, seq + 1);

    // An oversized message costs the sender their connection, nobody else's.
    waiting.sendRaw(JSON.stringify({ t: 'hello', token: 'x'.repeat(5000) }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(waiting.closed, true);
    assert.equal(await active.chips(), 900);
  });
});

test('a dozen moves in a row are listened to, and more than a person makes are refused', async () => {
  await withApp({ ...PATIENT, moveRateLimitMs: 60_000 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.createRoom();
    ann.send({ t: 'start' });
    const game = await ann.gameAtTurnOf([0]);
    // Taps that came too late, say: each is looked at, and none of them moves the game.
    for (let i = 0; i < 12; i++) assert.equal(await ann.errorFor({ t: 'pass', seq: game.seq - 1 }), 'stale_seq');
    assert.equal(await ann.errorFor({ t: 'pass', seq: game.seq - 1 }), 'too_fast');
  });
});

test('a player who does nothing is played for by the server when their time runs out', async () => {
  await withApp({ turnMsOverride: 30 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.createRoom();
    ann.send({ t: 'start' });
    const { result } = await ann.next('gameOver', 30_000);
    assert.equal(result.pool, 100);
  });
});

test('a player who leaves mid-game forfeits the fee to the pool and a bot finishes their hand', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ben.autoplay();
    ann.send({ t: 'start' });
    await ann.next('game');
    ann.send({ t: 'leaveRoom' });
    while ((await ann.next('room')).room !== null);
    const { result } = await ben.next('gameOver', 20_000);
    assert.equal(result.pool, 200);
    assert.equal(result.paidToSeat, 1);
    ben.send({ t: 'leaveRoom' });
    while ((await ben.next('room')).room !== null);
    assert.equal(await ann.chips(), 900);
    assert.equal(await ben.chips(), 1100);
  });
});

test('leaving the waiting room at the moment the game starts does not give up the fee unasked', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.send({ t: 'start' });
    await ben.next('game');
    ben.seen.length = 0;
    ben.send({ t: 'leaveRoom', waiting: true });
    assert.equal(await ben.chips(), 900);
    assert.ok(!ben.seen.some((msg) => msg.t === 'room' && msg.room === null), 'he is still at the table');
    ben.send({ t: 'leaveRoom' });
    while ((await ben.next('room')).room !== null);
  });
});

// --- Review focus -----------------------------------------------------------

test('a disconnected player does not stall the game', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 20 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ann.send({ t: 'start' });
    await ben.next('game');
    ben.close();
    const { result } = await ann.next('gameOver', 30_000);
    assert.equal(result.pool, 200);
  });
});

test('a player who reconnects mid-game gets their seat, the table and their own hand back', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben, code } = await twoAtTable(port);
    ann.send({ t: 'start' });
    const before = await ben.gameAtTurnOf([0, 1]);
    ben.close();
    const back = await Client.resume(port, ben.token);
    const room = (await back.next('room')).room!;
    assert.equal(room.code, code);
    assert.equal(room.phase, 'playing');
    assert.equal(room.yourSeat, 1);
    const game = (await back.next('game')).game;
    assert.equal(game.yourSeat, 1);
    assert.ok(game.hand.length > 0);
    assert.equal(game.hand.length, game.counts[1]);
    for (const card of game.hand) assert.ok(before.hand.includes(card));
    assert.equal(game.deckCommit, before.deckCommit);
  });
});

test('a player who drops off in their own turn and comes back has the time they had left', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 2000 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ann.send({ t: 'start' });
    const before = await ben.gameAtTurnOf([1]);
    const ends = before.deadline;
    ben.close();
    while ((await ann.next('room')).room!.seats[1]!.connected !== false);
    const cut = ann.seen.findLast((msg) => msg.t === 'game');
    assert.ok(cut?.t === 'game' && cut.game.deadline <= Date.now() + 2000, 'nobody waits a full turn for someone who is not there');

    const back = await Client.resume(port, ben.token);
    const { game } = await back.next('game');
    assert.equal(game.seq, before.seq);
    assert.equal(game.deadline, ends);
    await ann.chips();
    const seen = ann.seen.findLast((msg) => msg.t === 'game');
    assert.ok(seen?.t === 'game' && seen.game.deadline === ends, 'and the others see that');
  });
});

test('a player whose turn began while they were away has the rest of a full turn when they come back', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 2000 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.send({ t: 'start' });
    // Ben drops off while someone else is to move. Then the turn comes round to him.
    const first = await ann.gameAtTurnOf([0, 1]);
    if (first.turn === 1) {
      ben.send({ t: 'play', seq: first.seq, cards: [(await ben.gameAtTurnOf([1])).hand[0]!] });
      await ann.gameAtTurnOf([0]);
    }
    ben.close();
    while ((await ann.next('room')).room!.seats[1]!.connected !== false);
    ann.autoplay();
    const his = await ann.gameAtTurnOf([1]);
    assert.ok(his.deadline - his.serverNow <= 2000);
    const back = await Client.resume(port, ben.token);
    const { game } = await back.next('game');
    assert.equal(game.turn, 1);
    assert.ok(game.deadline - game.serverNow > 50_000, `${game.deadline - game.serverNow} ms left`);
  });
});

test('a player who is away when the game ends finds the result and their seat when they come back', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 5 }, async (port) => {
    const { ann, ben, code } = await twoAtTable(port);
    ann.autoplay();
    ann.send({ t: 'start' });
    await ben.next('game');
    ben.close();
    const { result } = await ann.next('gameOver', 30_000);

    const back = await Client.resume(port, ben.token);
    const missed = (await back.next('gameOver')).result;
    assert.equal(missed.deckCommit, result.deckCommit);
    const room = (await back.next('room')).room!;
    assert.equal(room.code, code);
    assert.equal(room.phase, 'waiting');
    assert.equal(room.yourSeat, 1);
    assert.equal(back.player.chips, 1000 + missed.yourDelta - 100);
    // The result before the room: otherwise the waiting room shows for a moment and is then replaced. And what he has before both.
    assert.deepEqual(back.seen.map((msg) => msg.t).slice(0, 4), ['welcome', 'wardrobe', 'gameOver', 'room']);

    // The result went out to him, but only his page can say that it got there.
    back.close();
    const again = await Client.resume(port, ben.token);
    assert.equal((await again.next('gameOver')).result.deckCommit, result.deckCommit);
    again.send({ t: 'resultSeen' });
    await again.chips();
    again.close();
    const third = await Client.resume(port, ben.token);
    await third.next('room');
    assert.ok(!third.seen.some((msg) => msg.t === 'gameOver'), 'a result that has been seen is not told again');
  });
});

test('a result that went into a dead connection is told again on the next one', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    // As far as the server knows he is there, and has been sent it.
    const { result } = await ben.next('gameOver', 20_000);
    ben.close();
    const back = await Client.resume(port, ben.token);
    assert.equal((await back.next('gameOver')).result.deckCommit, result.deckCommit);
  });
});

test('once the next game has begun, the result of the last one no longer gets in its way', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    await ben.next('gameOver', 20_000);
    while ((await ann.next('room')).room!.round !== 2);
    ann.send({ t: 'start' });
    await ben.gameAtTurnOf([0, 1, 2, 3]);
    ben.close();
    const back = await Client.resume(port, ben.token);
    await back.next('game');
    assert.ok(!back.seen.some((msg) => msg.t === 'gameOver'));
  });
});

test('a player who was away for the whole game gives up the seat and is not charged for another', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 5 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ben.close();
    while ((await ann.next('room')).room!.seats[1]!.connected !== false);
    ann.autoplay();
    ann.send({ t: 'start' });
    await ann.next('gameOver', 30_000);
    let room = (await ann.next('room')).room!;
    while (room.phase !== 'waiting') room = (await ann.next('room')).room!;
    assert.equal(room.seats[1]!.kind, 'empty');

    const back = await Client.resume(port, ben.token);
    const missed = (await back.next('gameOver')).result;
    assert.equal((await back.next('room')).room, null);
    assert.equal(back.player.chips, 1000 + missed.yourDelta);
  });
});

test('when the host is away as the game ends, a player who is there can start the next one', async () => {
  await withApp({ turnMsOverride: 60_000, awayTurnMs: 5 }, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ben.autoplay();
    ann.send({ t: 'start' });
    await ann.next('game');
    ann.close();
    await ben.next('gameOver', 30_000);
    let room = (await ben.next('room')).room!;
    while (room.phase !== 'waiting') room = (await ben.next('room')).room!;
    assert.equal(room.seats[0]!.connected, false);
    assert.equal(room.hostSeat, 1);
    ben.send({ t: 'start' });
    assert.equal((await ben.next('game')).game.seq, 0);
  });
});

test('the result says who sat where, for a player whose page was reloaded in the meantime', async () => {
  await withApp({}, async (port) => {
    const { ann, ben } = await twoAtTable(port);
    ann.autoplay();
    ben.autoplay();
    ann.send({ t: 'start' });
    const { result } = await ben.next('gameOver', 20_000);
    assert.equal(result.yourSeat, 1);
    assert.deepEqual(result.seats.map((seat) => seat.name ?? seat.botNo), ['Ann', 'Ben', 1, 2]);
  });
});

/** Runs against a database file, so state survives from one app to the next. */
async function withFileApp(dbPath: string, run: (port: number) => Promise<void>) {
  const app = createApp({ dbPath, ...FAST });
  const port = await app.listen(0, '127.0.0.1');
  try {
    await run(port);
  } finally {
    await app.close();
  }
}

test('table fees held when the server stops are refunded when it starts again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    let token = '';
    await withFileApp(dbPath, async (port) => {
      const ann = await Client.register(port, 'Ann');
      token = ann.token;
      await ann.createRoom();
      assert.equal(await ann.chips(), 900);
    });
    await withFileApp(dbPath, async (port) => {
      const ann = await Client.resume(port, token);
      assert.equal(ann.player.chips, 1000);
      assert.equal((await ann.next('room')).room, null);
    });
    // Starting a third time must not refund twice.
    await withFileApp(dbPath, async (port) => {
      assert.equal((await Client.resume(port, token)).player.chips, 1000);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a player with fewer than 100 chips is filled up, and hosts or joins like anybody else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    await withFileApp(dbPath, async (port) => {
      const ann = await Client.register(port, 'Ann');
      const ben = await Client.register(port, 'Ben');
      const drain = openLedger(dbPath);
      drain.post('test:drain', 'test', [
        { account: acct.player(ann.player.id), amount: -901 },
        { account: acct.grants, amount: 901 },
      ]);
      drain.close();
      assert.equal(await ann.chips(), 99);
      // Nobody is kept from a table for want of chips: see refill.test.ts for when and how they are filled up.
      const code = await ben.createRoom();
      await ann.join(code);
      assert.equal(await ann.chips(), 900);
      assert.ok(!ann.seen.some((msg) => msg.t === 'error' && msg.code === 'insufficient_chips'));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('when every human leaves a running game it is cancelled, all fees are refunded and the room closes', async () => {
  await withApp(PATIENT, async (port) => {
    const { ann, ben, code } = await twoAtTable(port);
    ann.send({ t: 'start' });
    await ann.next('game');
    for (const client of [ann, ben]) {
      client.send({ t: 'leaveRoom' });
      while ((await client.next('room')).room !== null);
    }
    assert.equal(await ann.chips(), 1000);
    assert.equal(await ben.chips(), 1000);
    assert.equal(await ann.errorFor({ t: 'joinRoom', code }), 'room_not_found');
  });
});

// --- HTTP -------------------------------------------------------------------

test('the health check answers ok', async () => {
  await withApp({}, async (port) => {
    const response = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'ok');
  });
});

test('the built client is served with a strict content security policy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Big 2</title>');
    writeFileSync(join(dir, 'app.js'), 'console.log(1)');
    await withApp({ staticDir: dir }, async (port) => {
      const index = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(index.status, 200);
      assert.match(await index.text(), /Big 2/);
      assert.match(index.headers.get('content-type') ?? '', /text\/html/);
      assert.match(index.headers.get('content-security-policy') ?? '', /default-src 'self'/);

      const script = await fetch(`http://127.0.0.1:${port}/app.js`);
      assert.match(script.headers.get('content-type') ?? '', /javascript/);

      // Unknown paths fall back to the app so links with a room code open it.
      const deep = await fetch(`http://127.0.0.1:${port}/some/page?room=ABCDEF`);
      assert.match(await deep.text(), /Big 2/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a browser keeps for good only files whose name changes with what is in them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    mkdirSync(join(dir, 'assets'));
    for (const file of ['index.html', 'manifest.webmanifest', 'icon-192.png', 'assets/index-DcsyzLIF.js']) writeFileSync(join(dir, file), '{}');
    await withApp({ staticDir: dir }, async (port) => {
      const keeps = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).headers.get('cache-control');
      assert.match((await keeps('/assets/index-DcsyzLIF.js')) ?? '', /immutable/);
      for (const path of ['/', '/ABC234', '/manifest.webmanifest', '/icon-192.png']) assert.equal(await keeps(path), 'no-cache', path);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** What the server sends for this path, as it comes over the line. */
const raw = (port: number, path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((done, fail) => {
    request({ host: '127.0.0.1', port, path, headers }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    })
      .on('error', fail)
      .end();
  });

test('pictures are sent as pictures: a browser that is told not to guess would not show them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    mkdirSync(join(dir, 'art'));
    for (const file of ['index.html', 'art/gate.webp', 'art/old.jpg', 'icon.png']) writeFileSync(join(dir, file), 'x');
    await withApp({ staticDir: dir }, async (port) => {
      for (const [path, type] of [['/art/gate.webp', 'image/webp'], ['/art/old.jpg', 'image/jpeg'], ['/icon.png', 'image/png']] as const) assert.equal((await raw(port, path)).headers['content-type'], type, path);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('code travels packed to whoever can unpack it, and pictures as they are', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  const code = 'console.log("the same thing again and again");\n'.repeat(400);
  try {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    for (const file of ['assets/app-1.js', 'big.webp']) writeFileSync(join(dir, file), code);
    await withApp({ staticDir: dir }, async (port) => {
      const packed = await raw(port, '/assets/app-1.js', { 'accept-encoding': 'gzip, deflate, br' });
      assert.equal(packed.headers['content-encoding'], 'gzip');
      assert.ok(packed.body.length < code.length / 5, `${packed.body.length} of ${code.length} bytes`);
      assert.equal(gunzipSync(packed.body).toString(), code);
      assert.match(String(packed.headers['content-type']), /javascript/);
      assert.match(String(packed.headers.vary), /accept-encoding/i, 'whoever keeps a copy on the way has to know');
      const plain = await raw(port, '/assets/app-1.js');
      assert.equal(plain.headers['content-encoding'], undefined);
      assert.equal(plain.body.toString(), code);
      assert.equal((await raw(port, '/big.webp', { 'accept-encoding': 'gzip' })).headers['content-encoding'], undefined);
      // Another version of the game under the same name.
      writeFileSync(join(dir, 'assets/app-1.js'), `${code}//`);
      assert.equal(gunzipSync((await raw(port, '/assets/app-1.js', { 'accept-encoding': 'gzip' })).body).toString(), `${code}//`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('what a phone has already is not sent again, unless it has changed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    writeFileSync(join(dir, 'tiles.webp'), 'one');
    await withApp({ staticDir: dir }, async (port) => {
      const first = await raw(port, '/tiles.webp');
      const tag = String(first.headers.etag);
      assert.equal(first.body.toString(), 'one');
      const again = await raw(port, '/tiles.webp', { 'if-none-match': tag });
      assert.deepEqual([again.status, again.body.length], [304, 0]);
      assert.equal(again.headers['cache-control'], 'no-cache');
      writeFileSync(join(dir, 'tiles.webp'), 'another');
      const changed = await raw(port, '/tiles.webp', { 'if-none-match': tag });
      assert.deepEqual([changed.status, changed.body.toString()], [200, 'another']);
      // The app page has the same under every address that opens it.
      const page = await raw(port, '/ABC234');
      assert.equal((await raw(port, '/', { 'if-none-match': String(page.headers.etag) })).status, 304);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a file that is no longer there is not found, rather than the app page under its name', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    writeFileSync(join(dir, 'index.html'), 'app shell');
    await withApp({ staticDir: dir }, async (port) => {
      const old = await fetch(`http://127.0.0.1:${port}/assets/index-old.js`);
      assert.equal(old.status, 404);
      assert.ok(!(await old.text()).includes('app shell'));
      assert.equal((await fetch(`http://127.0.0.1:${port}/ABC234`)).status, 200);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('files outside the static folder are never served', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    const dir = join(parent, 'dist');
    mkdirSync(dir);
    writeFileSync(join(dir, 'index.html'), 'app shell');
    writeFileSync(join(parent, 'secret.txt'), 'top secret');
    await withApp({ staticDir: dir }, async (port) => {
      // A raw request, because fetch would normalise the path before sending it.
      const body = await new Promise<string>((done, reject) => {
        const req = request({ host: '127.0.0.1', port, path: '/../secret.txt' }, (res) => {
          let text = '';
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => done(text));
        });
        req.on('error', reject);
        req.end();
      });
      assert.ok(!body.includes('top secret'));
      const encoded = await fetch(`http://127.0.0.1:${port}/%2e%2e%2fsecret.txt`);
      assert.ok(!(await encoded.text()).includes('top secret'));
    });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('binding to a loopback port another program already holds fails instead of sharing it', async () => {
  const other = createTcpServer();
  await new Promise<void>((done) => other.listen(0, '127.0.0.1', done));
  const { port } = other.address() as { port: number };
  const app = createApp({ dbPath: ':memory:', ...FAST });
  try {
    await assert.rejects(app.listen(port, '127.0.0.1'), /EADDRINUSE/);
  } finally {
    await app.close();
    await new Promise<void>((done) => other.close(() => done()));
  }
});

// --- Found by the final review ----------------------------------------------

test('a second server on the same data file refuses to start and leaves held fees alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    await withFileApp(dbPath, async (port) => {
      const ann = await Client.register(port, 'Ann');
      await ann.createRoom();
      assert.equal(await ann.chips(), 900);

      const second = createApp({ dbPath, ...FAST });
      try {
        await assert.rejects(second.listen(0, '127.0.0.1'), /already using/);
      } finally {
        await second.close();
      }
      // The fee is still held by the first server: nothing was refunded behind its back.
      assert.equal(await ann.chips(), 900);

      ann.autoplay();
      ann.send({ t: 'start' });
      await ann.next('gameOver', 20_000);
      ann.send({ t: 'leaveRoom' });
      while ((await ann.next('room')).room !== null);
      assert.equal(await ann.chips(), 1000);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the data lock is released when the server closes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    await withFileApp(dbPath, async () => {
      assert.equal(existsSync(`${dbPath}.lock`), true);
    });
    assert.equal(existsSync(`${dbPath}.lock`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a lock left behind by a crashed server does not block the next start', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    // No process has this id, as after a crash.
    writeFileSync(`${dbPath}.lock`, '2147483646');
    await withFileApp(dbPath, async (port) => {
      const ann = await Client.register(port, 'Ann');
      assert.equal(ann.player.chips, 1000);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a server that cannot bind its port does not keep the data lock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  const other = createTcpServer();
  await new Promise<void>((done) => other.listen(0, '127.0.0.1', done));
  const { port } = other.address() as { port: number };
  try {
    const app = createApp({ dbPath, ...FAST });
    try {
      await assert.rejects(app.listen(port, '127.0.0.1'), /EADDRINUSE/);
      assert.equal(existsSync(`${dbPath}.lock`), false);
    } finally {
      await app.close();
    }
  } finally {
    await new Promise<void>((done) => other.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a connection that stops answering is treated as disconnected', async () => {
  await withApp({ heartbeatMs: 40 }, async (port) => {
    // A socket that never answers pings, like a phone that dropped off Wi-Fi without saying goodbye.
    const silent = new RawSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: false });
    const inbox: ServerMsg[] = [];
    silent.on('message', (data) => inbox.push(JSON.parse(String(data)) as ServerMsg));
    await new Promise<void>((done, fail) => {
      silent.once('open', () => done());
      silent.once('error', fail);
    });
    silent.send(JSON.stringify({ t: 'register', name: 'Ann', adult: true }));
    silent.send(JSON.stringify({ t: 'createRoom', options: OPTIONS }));
    let code = '';
    for (let i = 0; i < 100 && !code; i++) {
      await new Promise((done) => setTimeout(done, 5));
      const room = inbox.find((msg) => msg.t === 'room' && msg.room !== null);
      if (room?.t === 'room' && room.room) code = room.room.code;
    }
    assert.ok(code, 'the silent player should have a table');

    const ben = await Client.register(port, 'Ben');
    let room = await ben.join(code);
    while (room.seats[0]!.connected !== false) room = (await ben.next('room', 2000)).room!;
    assert.equal(room.seats[0]!.name, 'Ann');
    // A healthy connection is left alone.
    await new Promise((done) => setTimeout(done, 150));
    assert.equal(await ben.chips(), 900);
    silent.terminate();
  });
});

test('a connection that has been replaced can no longer speak for the player', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.close();
    // A phone's old connection: what it sent is held up on the way, and so is the news that it has been replaced.
    const old = new RawSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((done, fail) => {
      old.once('open', () => done());
      old.once('error', fail);
    });
    old.send(JSON.stringify({ t: 'hello', token: ann.token }));
    await new Promise((done) => old.once('message', done));
    old.pause();

    const now = await Client.resume(port, ann.token);
    old.send(JSON.stringify({ t: 'hello', token: ann.token }));
    await new Promise((done) => setTimeout(done, 60));
    assert.equal(now.closed, false, 'the connection in use must not be thrown out by the one before it');
    old.terminate();
  });
});

test('a connection that floods the server is told to slow down, and can go on after a pause', async () => {
  await withApp({ requestsPerSecond: 20 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    for (let i = 0; i < 100; i++) {
      ann.send({ t: 'createRoom', options: OPTIONS });
      ann.send({ t: 'leaveRoom' });
    }
    await ann.next('error');
    await new Promise((done) => setTimeout(done, 300));
    const tables = ann.seen.filter((msg) => msg.t === 'room' && msg.room !== null).length;
    assert.ok(tables < 40, `${tables} tables were made in a moment`);
    ann.send({ t: 'leaveRoom' });
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(await ann.chips(), 1000);
  });
});

test('a player waiting at a table gets five minutes to come back by default', () => {
  assert.equal(DEFAULTS.waitingGraceMs, 5 * 60_000);
  assert.equal(DEFAULTS.heartbeatMs, 5000);
});
