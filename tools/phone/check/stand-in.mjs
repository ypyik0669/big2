// A stand-in for the game server. It serves the built client from dist/, but the check writes every message
// itself, so the table can be put into any position at once and nothing touches the real player data.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { classify, DEFAULT_RULES, parseCards } from '../../../src/engine/index.ts';
import { ITEMS, KINDS, PLAIN } from '../../../src/shared/shop.ts';

/** The built client. STATIC_DIR points the checks at another one. */
export const DIST = process.env.STATIC_DIR ?? fileURLToPath(new URL('../../../dist', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
export const HAND = '3s 4d 4c 5h 6s 7d 9c 9h 10s Jd Qc Kh 2d';
/** The table code and the name that need the most room, and give a line nowhere to break. */
export const WIDEST = { code: 'W'.repeat(6), name: 'W'.repeat(16) };

/** Everybody has put on something else: the look of the person in seat `i`. */
export const lookOf = (i) =>
  Object.fromEntries(
    KINDS.map((kind, k) => {
      const all = ITEMS.filter((item) => item.kind === kind);
      return [kind, all[(i + k) % all.length].id];
    }),
  );
/** What a new player has. `selling`: the shop is open. */
export const wardrobe = ({ selling = false, ...change } = {}) => ({
  owned: ITEMS.filter(({ how }) => 'free' in how).map(({ id }) => id),
  worn: PLAIN,
  played: 3,
  won: 1,
  returnable: [],
  seller: selling ? { name: 'Contoh Trading Sdn Bhd', email: 'pelanggan@contoh-trading.example', phone: '+60 3-0000 0000', address: '12-3A, Jalan Contoh 4/56, Taman Contoh, 50000 Kuala Lumpur' } : null,
  ...change,
});

const cards = (text) => (text ? parseCards(text).sort((a, b) => a - b) : []);

/** `answersHello: false` leaves it to the check to say who the player is and where they are. */
export async function standIn({ answersHello = true } = {}) {
  let socket = null;
  let game = null;

  const http = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, 'http://stand-in').pathname);
    try {
      let body = await readFile(join(DIST, path === '/' ? 'index.html' : path));
      if (path === '/') body = server.changePage(String(body));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? TYPES['.html'] }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });

  const player = { id: 'me', name: '阿明', chips: 900, dailyAvailable: true };
  const room = {
    code: 'TEST22',
    game: 'big2',
    options: { timerSec: 45, rules: DEFAULT_RULES },
    phase: 'playing',
    round: 1,
    hostSeat: 0,
    yourSeat: 0,
    fee: 100,
    seats: [
      { kind: 'human', name: '阿明', connected: true },
      { kind: 'bot', botNo: 1 },
      { kind: 'human', name: '小美', connected: true },
      { kind: 'bot', botNo: 2 },
    ],
  };
  const send = (msg) => socket?.send(JSON.stringify(msg));

  const server = {
    player,
    room,
    /** Everything the page has sent. */
    got: [],
    connections: 0,
    /** Set to turn new connections away. */
    unreachable: false,
    /** Changes the page it hands out, as an update of the game does. */
    changePage: (html) => html,
    /** Called with each message from the page. */
    onmessage: null,
    send,
    plays: () => server.got.filter((msg) => msg.t === 'play'),
    /** Says who the player is and that they sit at the table. */
    seat() {
      send({ t: 'welcome', player });
      send({ t: 'room', room });
    },
    /**
     * Moves the game on and tells the page. `cards` is the player's own hand and `last` the play on the table,
     * both written like "3d 10h"; the rest are fields of the game as the server sends it.
     */
    view({ cards: held, last, leftMs = 45_000, ...change } = {}) {
      const hand = held === undefined ? (game?.hand ?? cards(HAND)) : cards(held);
      let lastPlay = game?.lastPlay ?? null;
      if (last !== undefined) lastPlay = last && { seat: last.seat, ...pick(classify(parseCards(last.cards), DEFAULT_RULES)) };
      const before = game?.counts ?? [13, 13, 13, 13];
      const counts = change.counts ?? before.map((n, seat) => (last && last.seat === seat ? n - lastPlay.cards.length : n));
      game = {
        seq: 5,
        yourSeat: 0,
        turn: 0,
        passed: [false, false, false, false],
        isOpening: false,
        deckCommit: 'a'.repeat(64),
        ...game,
        ...change,
        hand,
        lastPlay,
        counts: counts.map((n, seat) => (seat === 0 ? hand.length : n)),
        deadline: Date.now() + leftMs,
        serverNow: Date.now(),
      };
      send({ t: 'game', game });
    },
    /** The table of any other game, as its `view` shows it. `change`: more fields of the update. */
    table(view, change = {}) {
      const { game, seats: _, ...rest } = change;
      const now = Date.now();
      send({ t: 'table', table: { game: game ?? room.game, seq: 1, yourSeat: 0, view, events: [], ask: null, turn: null, deadline: now + 20_000, since: now, nextAt: null, ready: [], serverNow: now, commit: 'a'.repeat(64), ...rest } });
    },
    /** The end of the game. `left`: what each seat still holds. A bot that wins takes no chips. */
    over(left = ['4d 9c 2h', '', '3s 5h 7d 8c 9d Jh Qs', '6d Kc']) {
      const hands = left.map(cards);
      const winnerSeat = hands.findIndex((hand) => hand.length === 0);
      const paidToSeat = room.seats[winnerSeat].kind === 'bot' ? 0 : winnerSeat;
      send({
        t: 'gameOver',
        result: {
          winnerSeat, hands, pool: 200, paidToSeat, yourDelta: paidToSeat === 0 ? 100 : -100,
          deckSeed: 'x', deckCommit: 'a'.repeat(64), startingHand: hands[0],
          seats: room.seats, yourSeat: 0, round: 1,
        },
      });
    },
    drop: () => socket?.terminate(),
    close() {
      for (const client of sockets.clients) client.terminate();
      http.close();
    },
  };

  const sockets = new WebSocketServer({ server: http, path: '/ws', verifyClient: () => !server.unreachable });
  sockets.on('connection', (opened) => {
    socket = opened;
    server.connections++;
    opened.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      server.got.push(msg);
      if (msg.t === 'hello' && answersHello) {
        server.seat();
        if (game) send({ t: 'game', game: { ...game, serverNow: Date.now() } });
        else server.view();
      }
      server.onmessage?.(msg);
    });
  });
  await new Promise((done) => http.listen(0, '127.0.0.1', done));
  server.base = `http://127.0.0.1:${http.address().port}`;
  return server;
}

const pick = ({ cards, type }) => ({ cards, type });
