/**
 * The game server inside the page. Rooms, deals, rules, bots, clocks and the ledger's keys are the server's own code
 * (`src/server/rooms.ts`); only the database and the network are missing, and are made up for here.
 */
import './crypto.ts';
import type { Ledger, LedgerEntry } from '../../src/server/ledger.ts';
import { cleanName, type PlayerRecord } from '../../src/server/players.ts';
import { GameServer } from '../../src/server/rooms.ts';
import type { ErrorCode, ServerMsg } from '../../src/shared/protocol.ts';
import { ITEMS, itemOf, readLook } from '../../src/shared/shop.ts';

/** Kept in this browser, if it lets us. */
const keep = {
  read<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  },
  write(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Then it is gone with the page.
    }
  },
};

function openLedger(): Ledger {
  const postings = new Map<string, LedgerEntry[]>(keep.read<[string, LedgerEntry[]][]>('trial.ledger') ?? []);
  const balance = (account: string) => [...postings.values()].flat().reduce((sum, entry) => (entry.account === account ? sum + entry.amount : sum), 0);
  return {
    balance,
    hasPosting: (key) => postings.has(key),
    keysWithPrefix: (prefix) => [...postings.keys()].filter((key) => key.startsWith(prefix)),
    post(key, _kind, entries) {
      if (entries.reduce((sum, entry) => sum + entry.amount, 0) !== 0) throw new Error(`Posting ${key}: entries must sum to zero`);
      if (postings.has(key)) return 'duplicate';
      if (entries.some(({ account, amount }) => account.startsWith('player:') && balance(account) + amount < 0)) return 'insufficient';
      postings.set(key, entries);
      keep.write('trial.ledger', [...postings]);
      return 'ok';
    },
    close() {},
  };
}

let known = keep.read<{ token: string; player: PlayerRecord }>('trial.player');
let line: InPage | null = null;
const ledger = openLedger();
const deliver = (msg: ServerMsg) => line?.hear(msg);
/** Here every look is the player's to try. */
const tally = () => keep.read<{ played: number; won: number }>('trial.tally') ?? { played: 0, won: 0 };
const wardrobe = {
  look: () => readLook(keep.read('trial.look')),
  finished(_player: string, won: boolean): string[] {
    const before = tally();
    keep.write('trial.tally', { played: before.played + 1, won: before.won + Number(won) });
    return [];
  },
  toTheTable() {},
};
const tellWardrobe = () => deliver({ t: 'wardrobe', wardrobe: { owned: ITEMS.map(({ id }) => id), worn: wardrobe.look(), ...tally(), returnable: [], seller: null } });
const game = new GameServer({
  ledger,
  wardrobe,
  tellWardrobe,
  send: (_player, msg) => deliver(msg),
  isOnline: () => line !== null,
  now: Date.now,
  // As on the real server.
  botDelayMs: [1300, 2300],
  awayTurnMs: 5000,
  waitingGraceMs: 5 * 60_000,
  moveRateLimitMs: 250,
});
// A page that was closed in the middle of a game still holds the fee for it.
game.recoverEscrow();

/**
 * What the server does with a message, as in `src/server/app.ts`. Nobody runs out of chips here either: the tables
 * fill up whoever is short of them for a seat, as they do on the real server.
 */
function handle(msg: Record<string, unknown>, session: { player: PlayerRecord | null }) {
  const fail = (code: ErrorCode) => deliver({ t: 'error', code });
  if (msg.t === 'hello') {
    const who = known && msg.token === known.token ? known.player : session.player;
    if (!who) return deliver({ t: 'welcome', player: null });
    const already = session.player !== null;
    session.player = who;
    deliver({ t: 'welcome', player: game.playerInfo(who) });
    tellWardrobe();
    if (!already) game.connected(who);
    return;
  }
  if (msg.t === 'register') {
    if (msg.adult !== true) return fail('adult_required');
    const name = cleanName(msg.name);
    if (!name) return fail('name_invalid');
    known = { token: crypto.randomUUID?.() ?? String(Math.random()), player: { id: String(Date.now()), name } };
    keep.write('trial.player', known);
    game.grantSignup(known.player.id);
    session.player = known.player;
    deliver({ t: 'registered', token: known.token, player: game.playerInfo(known.player) });
    tellWardrobe();
    return game.connected(known.player);
  }
  const { player } = session;
  if (!player) return fail('not_registered');
  switch (msg.t) {
    case 'claimDaily':
      return game.claimDaily(player);
    case 'wear': {
      const item = itemOf(msg.item);
      if (!item) return fail('bad_message');
      keep.write('trial.look', { ...wardrobe.look(), [item.kind]: item.id });
      tellWardrobe();
      return game.dressed(player);
    }
    case 'createRoom':
      return game.createRoom(player, msg.game, msg.options);
    case 'joinRoom':
      return game.joinRoom(player, msg.code, true);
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
      return game.gesture(player, msg.at);
  }
}

/** Looks like a connection to the page, and ends right here. */
class InPage {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState: number = InPage.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  private readonly session: { player: PlayerRecord | null } = { player: null };

  constructor() {
    setTimeout(() => {
      line = this;
      this.readyState = InPage.OPEN;
      this.onopen?.();
    });
  }
  send(data: string) {
    setTimeout(() => this.readyState === InPage.OPEN && handle(JSON.parse(data) as Record<string, unknown>, this.session));
  }
  hear(msg: ServerMsg) {
    // Through JSON, as over a real line: nobody can change what belongs to the other side.
    const data = JSON.stringify(msg);
    setTimeout(() => this.onmessage?.({ data }));
  }
  close(code = 1000) {
    this.readyState = InPage.CLOSED;
    if (line === this) {
      line = null;
      if (this.session.player) game.disconnected(this.session.player.id);
    }
    this.onclose?.({ code });
  }
}
Object.assign(globalThis, { WebSocket: InPage });
