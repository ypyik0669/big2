import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ErrorCode, ServerMsg } from '../shared/protocol.ts';
import { openLedger } from './ledger.ts';
import { cleanName, openPlayers, type PlayerRecord } from './players.ts';
import { GameServer } from './rooms.ts';
import { createShop } from './shop.ts';
import type { Till } from './till.ts';
import { openWardrobe } from './wardrobe.ts';

export interface AppOptions {
  /** SQLite file for players and the chip ledger. ':memory:' for tests. */
  dbPath: string;
  /** Folder holding the built web client. Without it only the API is served. */
  staticDir?: string;
  /** Where looks can be paid for. Without it they can be tried, but not bought. */
  till?: Till | null;
  botDelayMs?: [number, number];
  turnMsOverride?: number;
  awayTurnMs?: number;
  waitingGraceMs?: number;
  /** Replaces the time to look at a hand that has ended. For tests. */
  pauseMsOverride?: number;
  showMsOverride?: number;
  /** After a dozen moves in a row, how long until one more is listened to. */
  moveRateLimitMs?: number;
  /** How long a write waits for another program that is writing to the data file. For tests. */
  dbBusyMs?: number;
  /** How many requests a connection may make over time, moves aside, which have a limit of their own. */
  requestsPerSecond?: number;
  /** How often each connection is pinged. One that has not answered by the next ping is dropped. */
  heartbeatMs?: number;
  now?: () => number;
}

export const DEFAULTS = {
  // Long enough to see each play land before the next one covers it.
  botDelayMs: [1300, 2300] as [number, number],
  awayTurnMs: 5000,
  /** Long enough to switch apps on a phone and send someone the invite. */
  waitingGraceMs: 5 * 60_000,
  moveRateLimitMs: 250,
  requestsPerSecond: 2,
  heartbeatMs: 5000,
};
/** Requests a connection may make at once before the limit over time is felt. */
const REQUEST_BURST = 20;
/** Moves have a limit of their own, and gestures one that says nothing. */
const COUNTED_ELSEWHERE = new Set<unknown>(['play', 'pass', 'move', 'gesture']);
/**
 * A finger that moves something for the others to see. A page sends about fifteen of these a second; they may come
 * in bunches after a hiccup on the line. What is more than a finger makes is dropped, and nothing is said about it.
 */
const GESTURE_BURST = 10;
const GESTURES_PER_SECOND = 40;
/**
 * Whatever a connection sends counts here, moves, gestures and what is not even a message included. A page at a table
 * sends some fifteen gestures a second at most; what comes faster than this for long is no page, and is not answered.
 */
const MESSAGE_BURST = 120;
const MESSAGES_PER_SECOND = 60;
/** A connection that has been refused this often is closed. One refusal is forgotten every 200 ms, so a person in a hurry never gets there. */
const REFUSALS_MAX = 300;
const REFUSALS_FORGOTTEN_PER_SECOND = 5;
const CLOSE_TOO_MUCH = 1008;
/** As much as may wait to be sent to one connection. A page that reads what it is sent never has this much waiting. */
const WAITING_BYTES_MAX = 1024 * 1024;
/** No browser sends more than this to say what it has. */
const TAGS_HEADER_MAX = 512;
/** Files up to this size are kept in memory, and no more of them than this in all. */
const KEPT_FILE_MAX = 4 * 1024 * 1024;
const KEPT_FILES_MAX = 64 * 1024 * 1024;

/** Data files this process has claimed itself. */
const claimed = new Set<string>();

/**
 * Claims the data file for this process. Two servers on one file would each
 * treat the other's held table fees as abandoned and refund them, so the second
 * one must refuse to start. Returns the function that gives the claim up.
 *
 * The claim is a file with the id of the process and the time at which it started. An id by itself does not say
 * enough: it is given out again, and in a container the server has the same one every time.
 */
function lockDataFile(dbPath: string): () => void {
  if (dbPath === ':memory:') return () => {};
  const lockPath = `${dbPath}.lock`;
  const key = resolve(lockPath);
  if (claimed.has(key)) throw new Error(`This game server is already using ${dbPath}.`);
  const ours = `${process.pid}\n${startOf(process.pid) ?? ''}\n`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const file = openSync(lockPath, 'wx');
      writeSync(file, ours);
      closeSync(file);
      claimed.add(key);
      return () => {
        claimed.delete(key);
        try {
          // Only what is still ours is taken away: the claim may be another server's by now.
          if (written(lockPath) === ours) rmSync(lockPath, { force: true });
        } catch (error) {
          // Left where it is, the next start takes it over: this process will be gone by then.
          console.error(`The claim on the data could not be taken away: ${lockPath}`, error);
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const owner = ownerOf(lockPath);
      if (owner !== null) {
        throw new Error(
          `Another game server (process ${owner}) is already using ${dbPath}. Stop it first. ` +
            `If you are sure that no game server is running on this data, delete ${lockPath} and start again.`,
        );
      }
      // Left behind by a server that crashed or was stopped hard: take it over.
      rmSync(lockPath, { force: true });
    }
  }
  throw new Error(`Could not lock ${dbPath}`);
}

/** What a claim says, or null if it has gone. */
function written(lockPath: string): string | null {
  try {
    return readFileSync(lockPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** The process that holds this claim and is still running, or null if the claim is nobody's any more. */
function ownerOf(lockPath: string): number | null {
  const said = written(lockPath);
  // Given up between our try and this look.
  if (said === null) return null;
  const [first = '', started = ''] = said.split('\n');
  const owner = Number(first);
  // Our own id, and not our claim: a run before this one had the same.
  if (!Number.isInteger(owner) || owner <= 0 || owner === process.pid || !isRunning(owner)) return null;
  const now = startOf(owner);
  if (now === null) return owner;
  // Whatever has that id now is another program, if it started at another time, or after the claim was written.
  if (started.trim()) return now === started.trim() ? owner : null;
  // A claim from before the time was written into it: the file's own date has to do.
  const since = Date.parse(now);
  const claimedAt = statSync(lockPath, { throwIfNoEntry: false })?.mtimeMs;
  if (claimedAt === undefined) return null;
  return Number.isFinite(since) && since > claimedAt + 1000 ? null : owner;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** When a process started, as the system puts it, or null where it does not say. */
function startOf(pid: number): string | null {
  try {
    const said = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 });
    return said.trim() || null;
  } catch {
    return null;
  }
}

const MAX_MESSAGE_BYTES = 4096;

/** As much of a socket as sending needs. */
interface Line {
  readonly readyState: number;
  readonly OPEN: number;
  readonly bufferedAmount: number;
  send(text: string): void;
  terminate(): void;
}
/**
 * Sends this to a connection that is open. One that does not read what it is sent would have it all pile up in this
 * server's memory, so with too much waiting it is dropped instead: a page that is still there connects again.
 */
export function sendOrDrop(ws: Line, text: string) {
  if (ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > WAITING_BYTES_MAX) return ws.terminate();
  ws.send(text);
}

/** What a browser says it has already. A header longer than any honest one is not read at all. */
function tagsIn(header: string | undefined): string[] {
  if (!header || header.length > TAGS_HEADER_MAX) return [];
  return header.split(',').map((tag) => tag.trim());
}
const CLOSE_REPLACED = 4001;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/** What gets much smaller when it is packed. Pictures and fonts already are. */
const PACKABLE = /^(text|application\/(json|manifest)|image\/svg)/;
const pack = promisify(gzip);

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

/** Where the payment company says that something has been paid. */
const PAID_PATH = '/pay/hitpay';
/** Null if it is longer than any notice. */
async function bodyOf(req: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > 64 * 1024) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Null if there is no such file. */
async function fileAt(path: string): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const found = await stat(path);
    return found.isFile() ? found : null;
  } catch {
    return null;
  }
}

export function createApp(options: AppOptions) {
  const ledger = openLedger(options.dbPath, options.dbBusyMs);
  const players = openPlayers(options.dbPath, options.dbBusyMs);
  const wardrobe = openWardrobe(options.dbPath, options.dbBusyMs);
  /** The live connection of each signed-in player. A player has at most one. */
  const sockets = new Map<string, WebSocket>();
  let closing = false;
  const now = options.now ?? Date.now;
  const requestsPerSecond = options.requestsPerSecond ?? DEFAULTS.requestsPerSecond;

  const deliver = (ws: WebSocket | undefined, msg: ServerMsg) => {
    if (ws) sendOrDrop(ws, JSON.stringify(msg));
  };
  /** Connections of pages that know what a look is. */
  const knowsLooks = new WeakSet<WebSocket>();
  const tellWardrobe = (playerId: string, got: string[] = []) => {
    const ws = sockets.get(playerId);
    if (ws && knowsLooks.has(ws)) deliver(ws, { t: 'wardrobe', wardrobe: shop.view(playerId), ...(got.length > 0 ? { got } : {}) });
  };
  const shop = createShop({ wardrobe, till: options.till ?? null, now, tell: tellWardrobe });
  /** Somebody is back: what they paid for and were never given is looked for, without making them wait for it. */
  const lookAfter = (playerId: string) => void shop.lookAfter(playerId).catch((error: unknown) => console.error('Open orders could not be looked after', error));

  const game = new GameServer({
    ledger,
    wardrobe,
    tellWardrobe,
    send: (playerId, msg) => deliver(sockets.get(playerId), msg),
    isOnline: (playerId) => sockets.has(playerId),
    now,
    botDelayMs: options.botDelayMs ?? DEFAULTS.botDelayMs,
    turnMsOverride: options.turnMsOverride,
    awayTurnMs: options.awayTurnMs ?? DEFAULTS.awayTurnMs,
    waitingGraceMs: options.waitingGraceMs ?? DEFAULTS.waitingGraceMs,
    pauseMsOverride: options.pauseMsOverride,
    showMsOverride: options.showMsOverride,
    moveRateLimitMs: options.moveRateLimitMs ?? DEFAULTS.moveRateLimitMs,
  });
  let unlockData: (() => void) | null = null;

  // --- HTTP: health check and the built client ---

  const root = options.staticDir ? resolve(options.staticDir) : null;
  /** Read once and packed once, and kept as long as the file stays the same. */
  const kept = new Map<string, { tag: string; body: Buffer }>();
  let keptBytes = 0;
  const packed = new Map<string, { tag: string; body: Promise<Buffer> }>();
  async function bodyOfFile(file: string, tag: string, size: number): Promise<Buffer> {
    const known = kept.get(file);
    if (known?.tag === tag) return known.body;
    const body = await readFile(file);
    if (known) keptBytes -= known.body.length;
    kept.delete(file);
    if (size <= KEPT_FILE_MAX && keptBytes + body.length <= KEPT_FILES_MAX) {
      kept.set(file, { tag, body });
      keptBytes += body.length;
    }
    return body;
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      return;
    }
    if (pathname === PAID_PATH && req.method === 'POST' && options.till) {
      const body = await bodyOf(req);
      // Anything but a yes makes the payment company try again.
      const theirs = body !== null && (await shop.notice(body, req.headers));
      res.writeHead(theirs ? 200 : 400, { 'content-type': 'text/plain' }).end(theirs ? 'ok' : 'no');
      return;
    }
    if (!root || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    let decoded = '/';
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      // Malformed escapes fall through to the app shell.
    }
    const index = resolve(root, 'index.html');
    const requested = resolve(root, `.${decoded}`);
    const found = requested.startsWith(root + sep) ? await fileAt(requested) : null;
    // A file from an older build, say. The app page under its name would only be a more confusing error.
    if (!found && extname(decoded)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    // Any other address gets the app page, so that links open the app.
    const file = found ? requested : index;
    try {
      const { size, mtimeMs } = found ?? (await stat(file));
      const tag = `W/"${size.toString(36)}-${Math.round(mtimeMs * 1000).toString(36)}"`;
      const type = CONTENT_TYPES[extname(file)] ?? 'application/octet-stream';
      const packable = PACKABLE.test(type);
      const headers = {
        ...SECURITY_HEADERS,
        'content-type': type,
        // The build names what is in assets/ after its contents. Everything else changes under the same name:
        // a browser asks each time, and is only sent what has changed.
        'cache-control': file.startsWith(resolve(root, 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'no-cache',
        etag: tag,
        ...(packable ? { vary: 'accept-encoding' } : {}),
      };
      if (tagsIn(req.headers['if-none-match']).includes(tag)) {
        res.writeHead(304, headers).end();
        return;
      }
      let body = await bodyOfFile(file, tag, size);
      if (packable && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
        if (packed.get(file)?.tag !== tag) packed.set(file, { tag, body: pack(body, { level: 9 }) });
        body = await packed.get(file)!.body;
        res.writeHead(200, { ...headers, 'content-encoding': 'gzip' });
      } else res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    }
  }

  const http = createServer((req, res) => {
    serveStatic(req, res).catch(() => res.writeHead(500).end());
  });

  // --- WebSocket: one connection per player ---

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  // `ws` repeats the HTTP server's errors (such as a port already in use) on itself. They are
  // reported through `listen`, so the copy only needs to not crash the process.
  wss.on('error', () => {});

  // A phone that drops off the network says nothing. Ping every connection, and drop any that
  // did not answer the previous ping, so the table stops waiting for someone who is gone.
  // Each ping carries something new, and only a pong that brings it back is an answer.
  const awaited = new WeakMap<WebSocket, string>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      try {
        if (awaited.has(ws)) {
          ws.terminate();
          continue;
        }
        const sent = randomBytes(4).toString('hex');
        awaited.set(ws, sent);
        ws.ping(sent);
      } catch (error) {
        console.error('A connection could not be pinged', error);
      }
    }
  }, options.heartbeatMs ?? DEFAULTS.heartbeatMs);

  wss.on('connection', (ws) => {
    /**
     * A ping or a pong is a message like any other. A page sends none of its own accord, and each ping is answered
     * before anybody is asked, so whoever sends them without end is closed like anybody else who does.
     */
    const heard = (): boolean => {
      if (ws.readyState !== ws.OPEN) return false;
      if (ws.bufferedAmount > WAITING_BYTES_MAX) ws.terminate();
      else if (!maySpeak()) refuse();
      else return true;
      return false;
    };
    ws.on('ping', heard);
    ws.on('pong', (data) => {
      if (heard() && data.toString() === awaited.get(ws)) awaited.delete(ws);
    });
    let player: PlayerRecord | null = null;
    /** Pages from before other games came would not know what to do with their tables. */
    let version = 1;
    const fail = (code: ErrorCode) => deliver(ws, { t: 'error', code });

    /** So much at once, and so much over time. `spend` is false when it is used up. */
    const budget = (burst: number, perSecond: number) => {
      let left = burst;
      let at = now();
      return (): boolean => {
        const time = now();
        left = Math.min(burst, left + ((time - at) / 1000) * perSecond);
        at = time;
        if (left < 1) return false;
        left -= 1;
        return true;
      };
    };
    /** Making a player or a table writes to the disk, so one connection cannot do it without end. */
    const mayAsk = budget(REQUEST_BURST, requestsPerSecond);
    const maySpeak = budget(MESSAGE_BURST, MESSAGES_PER_SECOND);
    const mayGesture = budget(GESTURE_BURST, GESTURES_PER_SECOND);
    let refused = 0;
    let refusedAt = now();
    /** Counts a message that was not listened to. Somebody who goes on and on is not there to play. */
    const refuse = () => {
      const at = now();
      refused = Math.max(0, refused - ((at - refusedAt) / 1000) * REFUSALS_FORGOTTEN_PER_SECOND) + 1;
      refusedAt = at;
      if (refused <= REFUSALS_MAX) return;
      ws.close(CLOSE_TOO_MUCH, 'too many messages');
      // Whoever does not even answer that is not waited for.
      setTimeout(() => ws.terminate(), 1000).unref();
    };

    /** Makes this connection the player's only one. */
    const signIn = (record: PlayerRecord) => {
      if (player && player.id !== record.id) signOut();
      const previous = sockets.get(record.id);
      if (previous && previous !== ws) previous.close(CLOSE_REPLACED, 'signed in elsewhere');
      sockets.set(record.id, ws);
      player = record;
    };
    const signOut = () => {
      if (!player || sockets.get(player.id) !== ws) return;
      sockets.delete(player.id);
      game.disconnected(player.id);
    };

    const handle = (msg: Record<string, unknown>) => {
      if (!COUNTED_ELSEWHERE.has(msg.t) && !mayAsk()) {
        refuse();
        return fail('too_fast');
      }
      if (msg.t === 'hello') {
        version = typeof msg.v === 'number' ? msg.v : 1;
        if (version >= 3) knowsLooks.add(ws);
        const found = typeof msg.token === 'string' ? players.findByToken(msg.token) : null;
        const who = found ?? player;
        if (!who) return deliver(ws, { t: 'welcome', player: null });
        // A repeated hello from a signed-in connection just refreshes the player's details.
        const alreadySignedIn = player?.id === who.id;
        signIn(who);
        deliver(ws, { t: 'welcome', player: game.playerInfo(who) });
        // What they have comes before where they sit: a page takes the news of its table as the end of the greeting.
        tellWardrobe(who.id);
        if (!alreadySignedIn) {
          game.connected(who);
          lookAfter(who.id);
        }
        return;
      }
      if (msg.t === 'moveIn') {
        if (player && game.seated(player)) return fail('already_in_room');
        const moved = players.moveIn(msg.code, now());
        if (!moved) return fail('move_code_wrong');
        signIn(moved.player);
        deliver(ws, { t: 'registered', token: moved.token, player: game.playerInfo(moved.player) });
        tellWardrobe(moved.player.id);
        game.connected(moved.player);
        return lookAfter(moved.player.id);
      }
      if (msg.t === 'register') {
        if (player) return fail('already_registered');
        if (msg.adult !== true) return fail('adult_required');
        const name = cleanName(msg.name);
        if (!name) return fail('name_invalid');
        const created = players.register(name);
        game.grantSignup(created.player.id);
        signIn(created.player);
        deliver(ws, { t: 'registered', token: created.token, player: game.playerInfo(created.player) });
        tellWardrobe(created.player.id);
        return game.connected(created.player);
      }
      if (!player) return fail('not_registered');
      const { id } = player;
      switch (msg.t) {
        case 'claimDaily':
          return game.claimDaily(player);
        case 'wear': {
          const worn = wardrobe.wear(id, msg.item);
          if (worn !== 'ok') return fail(worn === 'not_owned' ? 'not_owned' : 'bad_message');
          // At a table where a game is on this uses it up, so the table comes before the news of what can be given back.
          game.dressed(player);
          return tellWardrobe(id);
        }
        // These three wait for the payment company. What goes wrong meanwhile has no request to be answered in, so each sees to it here.
        case 'buy':
          return void shop
            .buy(id, msg.item, msg.currency)
            .then((page) => ('url' in page ? deliver(ws, { t: 'payAt', url: page.url }) : fail(page.error)))
            .catch((error: unknown) => {
              console.error('An order could not be made', error);
              fail('pay_unavailable');
            });
        case 'paidFor':
          return void shop.back(id, msg.order).catch((error: unknown) => console.error('An order could not be looked up', error));
        case 'giveBack': {
          const owner = player;
          const { item } = msg;
          if (typeof item !== 'string') return fail('bad_message');
          return void shop
            .giveBack(id, item)
            .then((how) => {
              if (how === 'not_returnable') return fail(how);
              deliver(ws, { t: 'givenBack', item, how });
              tellWardrobe(id);
              game.dressed(owner);
            })
            .catch((error: unknown) => {
              console.error('Something could not be given back', error);
              fail('bad_message');
            });
        }
        case 'moveOut':
          return deliver(ws, { t: 'moveCode', code: players.moveOut(id, now()) });
        case 'createRoom':
          return game.createRoom(player, msg.game, msg.options);
        case 'joinRoom':
          return game.joinRoom(player, msg.code, version >= 2);
        case 'leaveRoom':
          return game.leaveRoom(player, msg.waiting === true);
        case 'resultSeen':
          return game.resultSeen(player);
        case 'start':
          return game.start(player);
        case 'play':
        case 'pass':
          return game.move(player, { t: msg.t, seq: msg.seq, cards: msg.cards });
        case 'move':
          return game.answer(player, { ask: msg.ask, move: msg.move });
        case 'ready':
          return game.ready(player);
        case 'gesture':
          return mayGesture() ? game.gesture(player, msg.at) : undefined;
        default:
          return fail('bad_message');
      }
    };

    ws.on('message', (data) => {
      // It has been replaced or is closing. What was held up on the way until now is no longer what the player wants.
      if (ws.readyState !== ws.OPEN) return;
      // More than any page sends: it gets no answer, which would only be more to send.
      if (!maySpeak()) return refuse();
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        msg = null;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        refuse();
        return fail('bad_message');
      }
      try {
        handle(msg as Record<string, unknown>);
      } catch (error) {
        console.error('Failed to handle message', error);
        fail('bad_message');
      }
    });
    // Oversized or malformed frames surface here; `ws` then closes the connection.
    ws.on('error', () => {});
    ws.on('close', () => {
      // Nobody is left to be told, and an error thrown here would end the server and every table with it.
      try {
        if (!closing) signOut();
      } catch (error) {
        console.error('Failed to sign a player out', error);
      }
    });
  });

  return {
    /**
     * Starts listening and resolves with the port actually bound (pass 0 for any free port).
     * Without a host the server accepts connections on every network interface. Name a host
     * when the port must be exclusively ours: a bind to every interface can end up sharing its
     * port number with another program that listens on 127.0.0.1 only, and local clients then
     * reach that program instead.
     */
    listen(port: number, host?: string): Promise<number> {
      return new Promise((done, reject) => {
        try {
          unlockData = lockDataFile(options.dbPath);
        } catch (error) {
          reject(error);
          return;
        }
        const failed = (error: unknown) => {
          unlockData?.();
          unlockData = null;
          reject(error);
        };
        http.once('error', failed);
        http.listen(port, host, () => {
          // From here on the server runs. An error of the listening socket, such as a connection that could not be
          // taken, is written down; it is no reason to give the data up to another server.
          http.off('error', failed);
          http.on('error', (error) => console.error('The listening socket reported an error', error));
          try {
            // Only now is it certain that no other server is running on this data: fees still held
            // belong to games that died with the last process, and can be handed back.
            game.recoverEscrow();
          } catch (error) {
            http.close();
            return failed(error);
          }
          const address = http.address();
          done(typeof address === 'object' && address ? address.port : port);
        });
      });
    },
    async close(): Promise<void> {
      closing = true;
      clearInterval(heartbeat);
      game.close();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((done) => wss.close(() => done()));
      await new Promise<void>((done) => http.close(() => done()));
      ledger.close();
      players.close();
      wardrobe.close();
      unlockData?.();
      unlockData = null;
    },
  };
}
