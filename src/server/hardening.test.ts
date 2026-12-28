/** What somebody who wishes the server ill can send it, and what goes wrong around it. Found by the review of 24 December 2026. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { WebSocket as RawSocket } from 'ws';
import type { ServerMsg } from '../shared/protocol.ts';
import { createApp, sendOrDrop } from './app.ts';
import { acct, openLedger } from './ledger.ts';
import { GameServer } from './rooms.ts';
import { Client, FAST, OPTIONS, withApp } from './test-client.ts';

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
/** A folder with a page in it, for as long as `run` takes. */
async function withPage(run: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'big2-static-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>page</title>');
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- HTTP -------------------------------------------------------------------

test('a header made to be slow to read does not hold the server up', async () => {
  await withPage((dir) =>
    withApp({ staticDir: dir }, async (port) => {
      // Blanks without a comma: a pattern that looks for both tries every way of sharing them out.
      const slow = `a${' '.repeat(15_800)}b`;
      await raw(port, '/');
      const before = performance.now();
      for (let i = 0; i < 20; i++) assert.equal((await raw(port, '/', { 'if-none-match': slow })).status, 200);
      const took = performance.now() - before;
      assert.ok(took < 600, `20 requests took ${Math.round(took)} ms`);
    }),
  );
});

test('a browser that names several things it has is still understood', async () => {
  await withPage((dir) =>
    withApp({ staticDir: dir }, async (port) => {
      const tag = String((await raw(port, '/')).headers.etag);
      assert.equal((await raw(port, '/', { 'if-none-match': `"something-else" ,  ${tag},"x"` })).status, 304);
      assert.equal((await raw(port, '/', { 'if-none-match': '"something-else", "x"' })).status, 200);
    }),
  );
});

test('a file that has the size and the date it had is not read from the disk again', async () => {
  await withPage((dir) =>
    withApp({ staticDir: dir }, async (port) => {
      const file = join(dir, 'tiles.webp');
      const when = new Date(2026, 0, 1);
      writeFileSync(file, 'one');
      utimesSync(file, when, when);
      assert.equal((await raw(port, '/tiles.webp')).body.toString(), 'one');
      // To a browser this is the same file: it has the same tag.
      writeFileSync(file, 'two');
      utimesSync(file, when, when);
      assert.equal((await raw(port, '/tiles.webp')).body.toString(), 'one');
      writeFileSync(file, 'three');
      assert.equal((await raw(port, '/tiles.webp')).body.toString(), 'three');
    }),
  );
});

// --- Connections ------------------------------------------------------------

/** A connection as a program would make it, which does what it is told and nothing else. */
async function rawSocket(port: number, options: { autoPong?: boolean } = {}) {
  const socket = new RawSocket(`ws://127.0.0.1:${port}/ws`, options);
  const heard: ServerMsg[] = [];
  socket.on('message', (data) => heard.push(JSON.parse(String(data)) as ServerMsg));
  let closed = false;
  socket.on('close', () => (closed = true));
  await new Promise<void>((done, fail) => {
    socket.once('open', () => done());
    socket.once('error', fail);
  });
  /** Waits until the server has closed it. False if it has not after this long. */
  const closedWithin = async (ms: number) => {
    for (const until = Date.now() + ms; !closed && Date.now() < until; ) await new Promise((done) => setTimeout(done, 10));
    return closed;
  };
  return { socket, heard, closedWithin };
}

test('what cannot be delivered is not piled up: a connection with too much waiting is dropped', () => {
  const socket = (waiting: number) => {
    const sent: string[] = [];
    let dropped = false;
    return { readyState: 1, OPEN: 1, bufferedAmount: waiting, send: (text: string) => void sent.push(text), terminate: () => void (dropped = true), sent, isDropped: () => dropped };
  };
  const fine = socket(900_000);
  sendOrDrop(fine, 'hello');
  assert.deepEqual([fine.sent, fine.isDropped()], [['hello'], false]);
  const stuck = socket(1_100_000);
  sendOrDrop(stuck, 'hello');
  assert.deepEqual([stuck.sent, stuck.isDropped()], [[], true]);
  const gone = { ...socket(0), readyState: 3 };
  sendOrDrop(gone, 'hello');
  assert.deepEqual([gone.sent, gone.isDropped()], [[], false]);
});

test('a connection that sends without end is not answered without end, and is closed', async () => {
  await withApp({}, async (port) => {
    const { socket, heard, closedWithin } = await rawSocket(port);
    // Not even JSON: nothing of this is a request.
    for (let i = 0; i < 3000; i++) socket.send('x');
    assert.equal(await closedWithin(3000), true, 'the server should have closed it');
    assert.ok(heard.length < 500, `${heard.length} answers to 3,000 messages`);
  });
});

test('moves count too: whoever sends them by the thousand is closed like anybody else', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const { socket, heard, closedWithin } = await rawSocket(port);
    socket.send(JSON.stringify({ t: 'hello', token: ann.token }));
    for (let i = 0; i < 3000; i++) socket.send(JSON.stringify({ t: 'pass', seq: 0 }));
    assert.equal(await closedWithin(3000), true, 'the server should have closed it');
    assert.ok(heard.length < 500, `${heard.length} answers to 3,000 messages`);
  });
});

test('somebody in a hurry is told to slow down, and is still there afterwards', async () => {
  await withApp({ requestsPerSecond: 20 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    for (let i = 0; i < 60; i++) ann.send({ t: 'createRoom', options: OPTIONS });
    await new Promise((done) => setTimeout(done, 200));
    assert.ok(ann.seen.some((msg) => msg.t === 'error' && msg.code === 'too_fast'));
    assert.equal(ann.closed, false);
    assert.equal(await ann.chips(), 900);
  });
});

test('ten quick taps in a row are all taken, with the limit as it is for everybody', async () => {
  await withApp({ moveRateLimitMs: 250, turnMsOverride: 60_000 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    await ann.next('room');
    ann.send({ t: 'start' });
    await ann.next('table');
    for (let i = 0; i < 10; i++) ann.send({ t: 'move', ask: 1000 + i, move: { t: 'pass' } });
    const answers: string[] = [];
    while (answers.length < 10) answers.push((await ann.next('error')).code);
    assert.deepEqual(answers, Array.from({ length: 10 }, () => 'stale_seq'));
  });
});

test('a finger that moves fast is passed on or dropped, and never told to slow down', async () => {
  await withApp({ turnMsOverride: 60_000 }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    const { room } = await ann.next('room');
    await ben.join(room!.code);
    ann.send({ t: 'start' });
    const { table } = await ann.next('table');
    const [on, off] = table.turn === 0 ? [ann, ben] : table.turn === 1 ? [ben, ann] : [null, null];
    if (!on || !off) return;
    for (let i = 0; i < 200; i++) on.send({ t: 'gesture', at: (i % 10) / 10 });
    await new Promise((done) => setTimeout(done, 150));
    const passedOn = off.seen.filter((msg) => msg.t === 'gesture').length;
    assert.ok(passedOn >= 5 && passedOn <= 60, `${passedOn} of 200 were passed on`);
    assert.ok(!on.seen.some((msg) => msg.t === 'error'), 'nothing is said about it');
    assert.equal(on.closed, false);
    // And it has not used up what requests may be made.
    assert.equal(await on.chips(), 900);
  });
});

test('only an answer to our own ping shows that somebody is there', async () => {
  await withApp({ heartbeatMs: 40 }, async (port) => {
    // It never answers a ping, and sends pongs of its own all the time.
    const { socket, heard } = await rawSocket(port, { autoPong: false });
    const noise = setInterval(() => socket.readyState === socket.OPEN && socket.pong(), 5);
    try {
      socket.send(JSON.stringify({ t: 'register', name: 'Ann', adult: true }));
      socket.send(JSON.stringify({ t: 'createRoom', options: OPTIONS }));
      let code = '';
      for (let i = 0; i < 100 && !code; i++) {
        await new Promise((done) => setTimeout(done, 5));
        const room = heard.find((msg) => msg.t === 'room' && msg.room !== null);
        if (room?.t === 'room' && room.room) code = room.room.code;
      }
      assert.ok(code, 'she should have a table');
      const ben = await Client.register(port, 'Ben');
      let room = await ben.join(code);
      while (room.seats[0]!.connected !== false) room = (await ben.next('room', 2000)).room!;
    } finally {
      clearInterval(noise);
      socket.terminate();
    }
  });
});

// --- When something goes wrong ----------------------------------------------

test('an error while somebody is signed out does not end the server', async (t) => {
  t.mock.method(GameServer.prototype, 'disconnected', () => {
    throw new Error('a stand-in for whatever may go wrong there');
  });
  // In a server on its own, an error that nobody catches is the end of it.
  const uncaught: unknown[] = [];
  const note = (error: unknown) => void uncaught.push(error);
  process.on('uncaughtException', note);
  try {
    await withApp({}, async (port) => {
      const ann = await Client.register(port, 'Ann');
      ann.close();
      await new Promise((done) => setTimeout(done, 50));
      const ben = await Client.register(port, 'Ben');
      assert.equal(ben.player.chips, 1000);
    });
  } finally {
    process.off('uncaughtException', note);
  }
  assert.deepEqual(uncaught, []);
});

test('a write waits a moment for somebody else who is writing, instead of failing at once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  try {
    const ledger = openLedger(dbPath);
    // Another program has the file for a third of a second.
    const other = new Worker(
      `const { DatabaseSync } = require('node:sqlite');
       const { parentPort, workerData } = require('node:worker_threads');
       const db = new DatabaseSync(workerData);
       db.exec('BEGIN IMMEDIATE');
       parentPort.postMessage('writing');
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
       db.exec('COMMIT');
       db.close();`,
      { eval: true, workerData: dbPath },
    );
    await new Promise((done) => other.once('message', done));
    const posted = ledger.post('signup:ann', 'signup', [
      { account: acct.grants, amount: -1000 },
      { account: acct.player('ann'), amount: 1000 },
    ]);
    assert.equal(posted, 'ok');
    await new Promise((done) => other.once('exit', done));
    ledger.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- The lock on the data ---------------------------------------------------

/** A folder for a data file, and a server on it if `run` starts one. */
async function withData(run: (dbPath: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  try {
    await run(join(dir, 'big2.db'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** Starts a server on this data, says whether it started, and stops it again. */
async function starts(dbPath: string): Promise<true | string> {
  const app = createApp({ dbPath, ...FAST });
  try {
    await app.listen(0, '127.0.0.1');
    return true;
  } catch (error) {
    return String(error);
  } finally {
    await app.close();
  }
}
/** Another program that is running, for as long as `run` takes. */
async function withProgram(run: (pid: number) => Promise<void>) {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore' });
  try {
    await run(child.pid!);
  } finally {
    child.kill();
  }
}
const startedAt = (pid: number) => execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim();

test('an error on the listening socket after a good start does not give the data up', async () => {
  await withData(async (dbPath) => {
    const app = createApp({ dbPath, ...FAST });
    const port = await app.listen(0, '127.0.0.1');
    try {
      const handles = (process as unknown as { _getActiveHandles(): unknown[] })._getActiveHandles();
      const listening = handles.find((handle): handle is Server => handle instanceof Server && (handle.address() as { port?: number } | null)?.port === port);
      assert.ok(listening, 'the listening socket should be found');
      // A connection that could not be taken, say.
      listening.emit('error', Object.assign(new Error('accept ENFILE'), { code: 'ENFILE' }));
      listening.emit('error', Object.assign(new Error('accept ENFILE'), { code: 'ENFILE' }));
      assert.equal(existsSync(`${dbPath}.lock`), true);
      assert.match(String(await starts(dbPath)), /already using/);
      const ann = await Client.register(port, 'Ann');
      assert.equal(ann.player.chips, 1000);
    } finally {
      await app.close();
    }
    assert.equal(existsSync(`${dbPath}.lock`), false);
  });
});

test('a lock with our own process id is from an earlier run, and is taken over', async () => {
  await withData(async (dbPath) => {
    // In a container the server has the same id every time.
    writeFileSync(`${dbPath}.lock`, `${process.pid}\nSat Jan  1 00:00:00 2000\n`);
    assert.equal(await starts(dbPath), true);
    // As servers before this one wrote it.
    writeFileSync(`${dbPath}.lock`, String(process.pid));
    assert.equal(await starts(dbPath), true);
  });
});

test('a lock whose process id has gone to another program since is taken over', async () => {
  await withData((dbPath) =>
    withProgram(async (pid) => {
      // The owner started at another time than whatever has that id now.
      writeFileSync(`${dbPath}.lock`, `${pid}\nSat Jan  1 00:00:00 2000\n`);
      assert.equal(await starts(dbPath), true);
      // A lock from before start times were written down: the program with that id started after the lock was written.
      writeFileSync(`${dbPath}.lock`, String(pid));
      utimesSync(`${dbPath}.lock`, new Date(2020, 0, 1), new Date(2020, 0, 1));
      assert.equal(await starts(dbPath), true);
    }),
  );
});

test('the lock of a program that is still running is respected, and the error says what to delete', async () => {
  await withData((dbPath) =>
    withProgram(async (pid) => {
      writeFileSync(`${dbPath}.lock`, `${pid}\n${startedAt(pid)}\n`);
      const refused = String(await starts(dbPath));
      assert.match(refused, /already using/);
      assert.ok(refused.includes(`delete ${dbPath}.lock`), refused);
      assert.equal(existsSync(`${dbPath}.lock`), true);
      // A lock without a start time, written just now: there is no telling, so it stands.
      writeFileSync(`${dbPath}.lock`, String(pid));
      utimesSync(`${dbPath}.lock`, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
      assert.match(String(await starts(dbPath)), /already using/);
    }),
  );
});

test('what is no text where text is wanted is refused, and nothing is thrown about it', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const odd = { toString: 1 };
    assert.equal(await ann.errorFor({ t: 'moveIn', code: odd } as never), 'move_code_wrong');
    assert.equal(await ann.errorFor({ t: 'giveBack', item: odd } as never), 'bad_message');
    assert.equal(await ann.errorFor({ t: 'wear', item: odd } as never), 'bad_message');
    assert.equal(await ann.errorFor({ t: 'buy', item: odd, currency: odd } as never), 'not_selling');
    assert.equal(await ann.errorFor({ t: 'joinRoom', code: odd } as never), 'bad_message');
    ann.send({ t: 'paidFor', order: odd } as never);
    assert.equal(await ann.chips(), 1000);
  });
  assert.equal(logged.mock.callCount(), 0, String(logged.mock.calls[0]?.arguments));
});

// --- The greeting -----------------------------------------------------------

test('at sign-in, what somebody has is told before where they sit', async () => {
  await withApp({}, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const order = (client: Client) => client.seen.map(({ t }) => t).filter((t) => t === 'welcome' || t === 'registered' || t === 'wardrobe' || t === 'room');
    assert.deepEqual(order(ann), ['welcome', 'registered', 'wardrobe', 'room']);
    await ann.createRoom();
    const back = await Client.resume(port, ann.token);
    await back.next('room');
    // A page takes the news of its table as the end of the greeting, and whatever comes after it as something new.
    assert.deepEqual(order(back), ['welcome', 'wardrobe', 'room']);
  });
});

test('a server that closes takes away its own claim on the data, and nobody else’s', async () => {
  await withData(async (dbPath) => {
    const app = createApp({ dbPath, ...FAST });
    await app.listen(0, '127.0.0.1');
    // Somebody deleted the claim by hand and started another server, which is against the rules, and still: its claim stays.
    const theirs = '424242\nSat Jan  1 00:00:00 2000\n';
    writeFileSync(`${dbPath}.lock`, theirs);
    await app.close();
    assert.equal(readFileSync(`${dbPath}.lock`, 'utf8'), theirs);
  });
});

test('pings are messages too: whoever sends them by the thousand is closed, and is not answered by the thousand', async () => {
  await withApp({}, async (port) => {
    const { socket, closedWithin } = await rawSocket(port);
    let answers = 0;
    socket.on('pong', () => answers++);
    // A few at a time, so that each is answered before the next come: the library itself drops whoever sends them
    // faster than answers can go out. What is left is the one who keeps to that, and goes on and on.
    for (let i = 0; i < 3000 && socket.readyState === socket.OPEN; i++) {
      socket.ping();
      if (i % 4 === 3) await new Promise((done) => setImmediate(done));
    }
    assert.equal(await closedWithin(2000), true, 'the server should have closed it');
    assert.ok(answers < 600, `${answers} answers to 3,000 pings`);
  });
});
