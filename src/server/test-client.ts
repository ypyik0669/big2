/** For tests: a server of its own, and players who really connect to it. */
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { DEFAULT_RULES } from '../engine/index.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ErrorCode, type GameView, type PlayerInfo, type RoomOptions, type ServerMsg } from '../shared/protocol.ts';
import { createApp, type AppOptions } from './app.ts';

export type Msg<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;

export const OPTIONS: RoomOptions = { timerSec: 20, rules: DEFAULT_RULES };
export const FAST: Partial<AppOptions> = { botDelayMs: [0, 2], moveRateLimitMs: 0, turnMsOverride: 150, awayTurnMs: 50, showMsOverride: 0 };
/** Humans keep their full turn, so the game waits for the test to act. */
export const PATIENT: Partial<AppOptions> = { ...FAST, turnMsOverride: 60_000 };

export async function withApp(overrides: Partial<AppOptions>, run: (port: number) => Promise<void>) {
  const app = createApp({ dbPath: ':memory:', ...FAST, ...overrides });
  const port = await app.listen(0, '127.0.0.1');
  try {
    await run(port);
  } finally {
    await app.close();
  }
}

export class Client {
  readonly seen: ServerMsg[] = [];
  private queue: ServerMsg[] = [];
  private waiters: Array<() => void> = [];
  private readonly ws: WebSocket;
  token = '';
  player!: PlayerInfo;
  onMessage: ((msg: ServerMsg) => void) | null = null;
  closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMsg;
      this.seen.push(msg);
      this.queue.push(msg);
      this.onMessage?.(msg);
      for (const wake of this.waiters.splice(0)) wake();
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const wake of this.waiters.splice(0)) wake();
    });
  }

  static async open(port: number): Promise<Client> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('could not connect')));
    });
    return new Client(ws);
  }

  /** Connects with an existing identity. */
  static async resume(port: number, token: string): Promise<Client> {
    const client = await Client.open(port);
    client.token = token;
    client.send({ t: 'hello', token, v: PROTOCOL_VERSION });
    const welcome = await client.next('welcome');
    assert.ok(welcome.player, 'the token should be recognised');
    client.player = welcome.player;
    return client;
  }

  /** Connects and registers a new adult player. */
  static async register(port: number, name: string, { version }: { version?: number | undefined } = { version: PROTOCOL_VERSION }): Promise<Client> {
    const client = await Client.open(port);
    client.send({ t: 'hello', v: version });
    assert.equal((await client.next('welcome')).player, null);
    client.send({ t: 'register', name, adult: true });
    const registered = await client.next('registered');
    client.token = registered.token;
    client.player = registered.player;
    // A new player is told straight away that they are not at a table.
    assert.equal((await client.next('room')).room, null);
    return client;
  }

  send(msg: ClientMsg) {
    this.ws.send(JSON.stringify(msg));
  }
  sendRaw(text: string) {
    this.ws.send(text);
  }
  close() {
    this.ws.close();
  }

  /** The next unread message of this type. */
  async next<T extends ServerMsg['t']>(type: T, timeoutMs = 4000): Promise<Msg<T>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.queue.findIndex((msg) => msg.t === type);
      if (index >= 0) return this.queue.splice(index, 1)[0] as Msg<T>;
      const remaining = deadline - Date.now();
      if (remaining <= 0 || this.closed) {
        throw new Error(`no "${type}" message arrived; saw ${this.seen.map((m) => m.t).join(', ') || 'nothing'}`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** Sends a request and returns the error code the server answers with. */
  async errorFor(msg: ClientMsg): Promise<ErrorCode> {
    this.queue = this.queue.filter((queued) => queued.t !== 'error');
    this.send(msg);
    return (await this.next('error')).code;
  }

  /** Asks the server for a fresh copy of this player's details. */
  async chips(): Promise<number> {
    this.queue = this.queue.filter((queued) => queued.t !== 'welcome');
    this.send({ t: 'hello', token: this.token });
    return (await this.next('welcome')).player!.chips;
  }

  async createRoom(options: RoomOptions = OPTIONS): Promise<string> {
    this.send({ t: 'createRoom', options });
    return (await this.next('room')).room!.code;
  }

  async join(code: string) {
    this.send({ t: 'joinRoom', code });
    const { room } = await this.next('room');
    assert.ok(room);
    return room;
  }

  /** Plays the server's own "safe" move whenever it is this player's turn. */
  autoplay() {
    const act = (game: GameView) => {
      if (game.turn !== game.yourSeat || game.hand.length === 0) return;
      this.send(game.lastPlay ? { t: 'pass', seq: game.seq } : { t: 'play', seq: game.seq, cards: [game.hand[0]!] });
    };
    this.onMessage = (msg) => {
      if (msg.t === 'game') act(msg.game);
    };
    const latest = this.seen.findLast((msg) => msg.t === 'game');
    if (latest?.t === 'game') act(latest.game);
  }

  /** Reads game updates until it is the turn of one of `seats`. */
  async gameAtTurnOf(seats: number[]): Promise<GameView> {
    for (;;) {
      const { game } = await this.next('game');
      if (seats.includes(game.turn)) return game;
    }
  }
}
