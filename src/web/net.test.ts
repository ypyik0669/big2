import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientMsg, GameView, RoomView, ServerMsg } from '../shared/protocol.ts';

// The browser's side of a connection, so that a phone losing its signal can be acted out.
class Socket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static opened: Socket[] = [];
  readyState = Socket.CONNECTING;
  sent: ClientMsg[] = [];
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() {
    Socket.opened.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text) as ClientMsg);
  }
  close() {
    this.drop();
  }
  drop() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
  open() {
    this.readyState = Socket.OPEN;
    this.onopen?.();
  }
  hear(msg: ServerMsg) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}
const saved = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  WebSocket: Socket,
  location: { search: '', pathname: '/', hash: '', protocol: 'https:', host: 'table.test' },
  history: { state: null, replaceState: (_: unknown, __: string, address: string) => (location.search = new URL(address, 'https://table.test').search) },
  document: { visibilityState: 'visible', addEventListener() {} },
  addEventListener() {},
});
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), removeItem: (key: string) => saved.delete(key) },
});

const player = { id: 'p1', name: 'Ann', chips: 900 } as unknown as Extract<ServerMsg, { t: 'welcome' }>['player'];
const room = { code: 'ABC234', phase: 'playing', seats: [], yourSeat: 1 } as unknown as RoomView;
const game = (seq: number, hand: number[] = [4, 8]): ServerMsg => ({
  t: 'game',
  game: { seq, yourSeat: 1, hand, turn: 1, deckCommit: 'c', serverNow: 0, counts: [13, 13, 13, 13] } as unknown as GameView,
});

let store: (typeof import('./net.ts'))['store'];
let copy = 0;
/** Signs in and sits down at a table at move 3, on a fresh copy of the page. */
beforeEach(async () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  await visit('');
  arrive(Socket.opened[0]!, 3);
});
/** Opens the page at an address. */
async function visit(search: string) {
  Socket.opened = [];
  location.search = search;
  ({ store } = (await import(`./net.ts?${++copy}` as './net.ts')));
  store.start();
}
const now = () => Socket.opened.at(-1)!;
function arrive(socket: Socket, seq: number, hand?: number[]) {
  socket.open();
  socket.hear({ t: 'welcome', player });
  socket.hear({ t: 'room', room });
  socket.hear(game(seq, hand));
}
/** Lets time go by in small steps: the clock jumps, and a timer set on the way would otherwise start from the end of the jump. */
const wait = (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) mock.timers.tick(100);
};
const moves = (socket: Socket) => socket.sent.filter((msg) => msg.t === 'play' || msg.t === 'pass');

test('a move goes out at once and shows as made before the answer', () => {
  store.move([4]);
  assert.deepEqual(moves(now()), [{ t: 'play', seq: 3, cards: [4] }]);
  assert.deepEqual(store.getState().pending, { seq: 3, cards: [4] });
  now().hear(game(4, [8]));
  assert.equal(store.getState().pending, null);
});

test('no cards is a pass, and a second move cannot be made while one is under way', () => {
  store.move([]);
  store.move([8]);
  assert.deepEqual(moves(now()), [{ t: 'pass', seq: 3 }]);
});

test('a move made while the connection is down goes out as soon as it is back', () => {
  now().drop();
  store.move([4]);
  assert.deepEqual(store.getState().pending, { seq: 3, cards: [4] });
  wait(1000);
  assert.equal(Socket.opened.length, 2);
  arrive(now(), 3);
  assert.deepEqual(moves(now()), [{ t: 'play', seq: 3, cards: [4] }]);
});

test('a move whose answer was lost is not made twice', () => {
  store.move([4]);
  now().drop();
  wait(1000);
  arrive(now(), 4, [8]);
  assert.deepEqual(moves(now()), []);
  assert.equal(store.getState().pending, null);
});

test('the same position sent again over the same connection does not send the move again', () => {
  store.move([4]);
  now().hear(game(3));
  now().hear(game(3));
  assert.equal(moves(now()).length, 1);
});

test('a move made after reconnecting but before the table has been sent goes out only once', () => {
  now().drop();
  wait(1000);
  now().open();
  store.move([4]);
  now().hear(game(3));
  assert.equal(moves(now()).length, 1);
});

test('a connection that stays silent after a move is replaced, and the move goes out on the new one', () => {
  store.move([4]);
  wait(3900);
  assert.equal(Socket.opened.length, 1);
  wait(200);
  assert.equal(Socket.opened.length, 2);
  assert.equal(store.getState().status, 'offline');
  arrive(now(), 3);
  assert.deepEqual(moves(now()), [{ t: 'play', seq: 3, cards: [4] }]);
});

test('when nothing has been heard for a while the server is asked, and a dead connection is found out without a tap', () => {
  wait(16_500);
  assert.equal(now().sent.filter((msg) => msg.t === 'hello').length, 2);
  now().hear({ t: 'welcome', player });
  wait(4_100);
  assert.equal(Socket.opened.length, 1, 'it answered, so it stays');
  wait(24_000);
  assert.ok(Socket.opened.length > 1, 'it did not answer, so it goes');
});

test('a connection that never opens is given up and tried again', () => {
  now().drop();
  wait(1000);
  assert.equal(Socket.opened.length, 2);
  wait(8_000 + 2_000);
  assert.equal(Socket.opened.length, 3);
});

// --- Invite links ---

const joins = (socket: Socket) => socket.sent.filter((msg) => msg.t === 'joinRoom');

test('an invite link takes the player to the table without another tap, and is used up', async () => {
  await visit('?profile=ann&room=abc234');
  now().open();
  now().hear({ t: 'welcome', player });
  assert.deepEqual(joins(now()), []);
  now().hear({ t: 'room', room: null });
  assert.deepEqual(joins(now()), [{ t: 'joinRoom', code: 'ABC234' }]);
  assert.equal(location.search, '?profile=ann&room=abc234', 'a reload on the way must not lose it');
  now().hear({ t: 'room', room: { ...room, phase: 'waiting' } });
  assert.equal(location.search, '?profile=ann', 'or leaving the table and reloading would sit them down again');
  now().hear({ t: 'room', room: null });
  assert.equal(joins(now()).length, 1);
});

test('someone new is taken to the table once they have a name', async () => {
  await visit('?room=ABC234');
  now().open();
  now().hear({ t: 'welcome', player: null });
  assert.deepEqual(joins(now()), []);
  now().hear({ t: 'registered', token: 'new', player: player! });
  now().hear({ t: 'room', room: null });
  assert.equal(joins(now()).length, 1);
});

test('an invite that cannot be taken up stays in the address, to be tried again later', async () => {
  await visit('?room=ABC234');
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room: null });
  now().hear({ t: 'error', code: 'room_in_progress' });
  assert.equal(store.getState().invite, null);
  assert.equal(location.search, '?room=ABC234');
});

test('an invite to another table stays in the address while the player is at their own', async () => {
  await visit('?room=QQQQQQ');
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room });
  assert.deepEqual(joins(now()), []);
  assert.equal(location.search, '?room=QQQQQQ');
});

test('an invite is left behind when the player sits down somewhere else instead', async () => {
  await visit('?profile=ann&room=ABC234');
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room: null });
  now().hear({ t: 'error', code: 'room_full' });
  assert.equal(location.search, '?profile=ann&room=ABC234');
  now().hear({ t: 'room', room: { ...room, code: 'QQQQQQ' } });
  assert.equal(location.search, '?profile=ann', 'or every reload would say that they are already at a table');
});

test('the connection dropping on the way to the table does not lose the invite', async () => {
  await visit('?room=ABC234');
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room: null });
  now().drop();
  wait(1000);
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room: null });
  assert.equal(joins(now()).length, 1);
});

// --- The tables of the other games ---

const table = (seq: number, ask: number | null): ServerMsg => ({
  t: 'table',
  table: { game: 'gate', seq, yourSeat: 1, view: {}, events: [seq], ask, turn: 1, deadline: null, since: null, nextAt: null, ready: [], serverNow: 0, commit: 's' },
});
const answers = (socket: Socket) => socket.sent.filter((msg) => msg.t === 'move');
/** Signs in again at the table of another game. */
function arriveAt(socket: Socket, seq: number, ask: number | null) {
  socket.open();
  socket.hear({ t: 'welcome', player });
  socket.hear({ t: 'room', room });
  socket.hear(table(seq, ask));
}

test('the page says which tables it can show', () => {
  assert.equal((now().sent[0] as { v?: number }).v, 3);
});

test('an answer goes out with the number of the question, and only once', () => {
  now().hear(table(4, 11));
  store.answer({ t: 'pass' });
  store.answer({ t: 'pass' });
  assert.deepEqual(answers(now()), [{ t: 'move', ask: 11, move: { t: 'pass' } }]);
});

test('an answer that got lost goes out again if the question still stands, and not if it is over', () => {
  now().hear(table(4, 11));
  now().drop();
  store.answer({ t: 'pass' });
  wait(1000);
  arriveAt(now(), 4, 11);
  assert.deepEqual(answers(now()), [{ t: 'move', ask: 11, move: { t: 'pass' } }]);
  now().hear(table(5, 12));
  now().drop();
  store.answer({ t: 'shoot', stake: 10 });
  wait(1000);
  arriveAt(now(), 6, null);
  assert.deepEqual(answers(now()), []);
});

test('whoever draws the table hears of every update, in order', () => {
  const heard: number[] = [];
  const stop = store.onTable(({ seq }) => heard.push(seq));
  now().hear(table(4, null));
  now().hear(table(5, 11));
  stop();
  now().hear(table(6, null));
  assert.deepEqual(heard, [4, 5]);
});

test('what others do with their hands is told to whoever draws the table, and no more often than needed to the server', () => {
  const heard: [number, number][] = [];
  store.onGesture((seat, at) => heard.push([seat, at]));
  now().hear({ t: 'gesture', seat: 2, at: 0.4 });
  assert.deepEqual(heard, [[2, 0.4]]);
  now().hear(table(4, 11));
  for (let i = 0; i < 30; i++) {
    store.gesture(i / 30);
    mock.timers.tick(10);
  }
  const sent = now().sent.filter((msg) => msg.t === 'gesture');
  assert.ok(sent.length >= 3 && sent.length <= 6, `${sent.length}`);
});

test('the server hears that a result was seen only once it has been on the screen', () => {
  const seen = () => now().sent.filter((msg) => msg.t === 'resultSeen').length;
  const over: ServerMsg = { t: 'tableOver', result: { game: 'gate', seats: [], yourSeat: 1, round: 1, places: [0], points: [0], pool: 100, paid: [100], yourDelta: 0, view: {}, seed: '', commit: 's' } };
  now().hear(table(4, null));
  now().hear(over);
  assert.equal(seen(), 0);
  store.tableResultShown();
  assert.equal(seen(), 1);
  // Told again on another connection: that word had been lost.
  now().hear(over);
  assert.equal(seen(), 2);
});

test('back from the page where one pays: the server is asked about that order once, and the address says nothing of it any more', async () => {
  const lobby = (socket: Socket) => {
    socket.open();
    socket.hear({ t: 'welcome', player });
    socket.hear({ t: 'room', room: null });
  };
  await visit('?paid=order-1&profile=a');
  lobby(now());
  const asked = () => now().sent.filter(({ t }) => t === 'paidFor');
  assert.deepEqual(asked(), [{ t: 'paidFor', order: 'order-1' }]);
  assert.equal(location.search, '?profile=a');
  now().hear({ t: 'room', room: null });
  assert.equal(asked().length, 1);
});

// --- What the player asks for ---

const wardrobe = (returnable: string[], owned = ['nyonya', 'rooster']) => ({ owned, worn: { back: 'rooster', cloth: 'felt', slam: 'hand', party: 'rockets' }, played: 0, won: 0, returnable, seller: null });
/** Signs in again in the lobby. The server says what the player has before it says where they are. */
function arriveInLobby(socket: Socket, returnable: string[] = []) {
  socket.open();
  socket.hear({ t: 'welcome', player });
  socket.hear({ t: 'wardrobe', wardrobe: wardrobe(returnable) });
  socket.hear({ t: 'room', room: null });
}
const kinds = (socket: Socket) => socket.sent.map(({ t }) => t);
const went: string[] = [];
Object.assign(location, { assign: (url: string) => went.push(url) });

test('a tap that went into a dying line is asked again, though something was still heard on that line', async () => {
  await visit('');
  arriveInLobby(now());
  // Nothing is said in a lobby, so after a while the page asks whether the server is still there.
  wait(16_100);
  assert.deepEqual(kinds(now()), ['hello', 'hello']);
  // The player taps just then. The answer to the hello still comes through; the tap does not get out.
  store.send({ t: 'createRoom', game: 'gate', options: {} });
  now().hear({ t: 'welcome', player });
  now().drop();
  wait(1100);
  arriveInLobby(now());
  assert.deepEqual(kinds(now()), ['hello', 'createRoom']);
});

test('a request with no answer after a while, on a line where other things are heard, is checked by asking the server something', async () => {
  await visit('');
  arriveInLobby(now());
  store.send({ t: 'createRoom', game: 'gate', options: {} });
  wait(2000);
  now().hear({ t: 'player', player: player! });
  wait(2100);
  assert.equal(Socket.opened.length, 1, 'the line is not given up: something was heard on it');
  assert.deepEqual(kinds(now()), ['hello', 'createRoom', 'hello']);
  // No answer to that either: nobody is there.
  wait(4100);
  assert.equal(Socket.opened.length, 2);
  arriveInLobby(now());
  assert.deepEqual(kinds(now()), ['hello', 'createRoom']);
});

test('once the server has answered a later question, a request it made nothing of can be made again', async () => {
  await visit('');
  arriveInLobby(now());
  const host = { t: 'createRoom', game: 'gate', options: {} } as const;
  store.send(host);
  wait(2000);
  now().hear({ t: 'player', player: player! });
  wait(2100);
  store.send(host);
  assert.deepEqual(kinds(now()), ['hello', 'createRoom', 'hello'], 'not while it may still be answered');
  now().hear({ t: 'welcome', player });
  store.send(host);
  assert.deepEqual(kinds(now()), ['hello', 'createRoom', 'hello', 'createRoom']);
});

test('a line that says nothing at all after a request is given up as before', async () => {
  await visit('');
  arriveInLobby(now());
  store.send({ t: 'createRoom', game: 'gate', options: {} });
  wait(4100);
  assert.equal(Socket.opened.length, 2);
});

test('waiting for the payment company does not cost the connection, and the answer is not asked for twice', async () => {
  await visit('');
  arriveInLobby(now(), ['rooster']);
  const first = now();
  store.send({ t: 'giveBack', item: 'rooster' });
  // The refund takes its six seconds. Meanwhile the page asks whether the server is still there, and it is.
  wait(4100);
  assert.deepEqual([Socket.opened.length, store.getState().status, kinds(first)], [1, 'online', ['hello', 'giveBack', 'hello']]);
  first.hear({ t: 'welcome', player });
  wait(2000);
  first.hear({ t: 'givenBack', item: 'rooster', how: 'by_hand' });
  first.hear({ t: 'wardrobe', wardrobe: wardrobe([], ['nyonya']) });
  assert.deepEqual(store.getState().givenBack, { item: 'rooster', how: 'by_hand' });
  assert.deepEqual(kinds(first).filter((kind) => kind === 'giveBack'), ['giveBack']);
  assert.equal(store.getState().error, null);
});

test('what was given back before the line went is not given back again, in whichever order the server speaks', async () => {
  for (const wardrobeFirst of [true, false]) {
    await visit('');
    arriveInLobby(now(), ['rooster']);
    store.send({ t: 'giveBack', item: 'rooster' });
    now().drop();
    wait(1100);
    // The server took it back; only word of that was lost.
    now().open();
    now().hear({ t: 'welcome', player });
    if (wardrobeFirst) now().hear({ t: 'wardrobe', wardrobe: wardrobe([], ['nyonya']) });
    now().hear({ t: 'room', room: null });
    if (!wardrobeFirst) now().hear({ t: 'wardrobe', wardrobe: wardrobe([], ['nyonya']) });
    assert.deepEqual(kinds(now()), ['hello'], `wardrobe ${wardrobeFirst ? 'before' : 'after'} room`);
  }
});

test('what could not be given back because the line went is asked for again once the server has said what the player has', async () => {
  await visit('');
  arriveInLobby(now(), ['rooster']);
  now().drop();
  store.send({ t: 'giveBack', item: 'rooster' });
  wait(1100);
  now().open();
  now().hear({ t: 'welcome', player });
  now().hear({ t: 'room', room: null });
  assert.deepEqual(kinds(now()), ['hello'], 'not on the strength of what was known before');
  now().hear({ t: 'wardrobe', wardrobe: wardrobe(['rooster']) });
  assert.deepEqual(kinds(now()), ['hello', 'giveBack']);
});

test('something to pay for opens the page where one pays', async () => {
  went.length = 0;
  await visit('');
  arriveInLobby(now());
  store.send({ t: 'buy', item: 'batik', currency: 'MYR' });
  // The payment company is slow today.
  wait(4100);
  assert.equal(Socket.opened.length, 1);
  now().hear({ t: 'welcome', player });
  wait(3000);
  now().hear({ t: 'payAt', url: 'https://pay.example/1' });
  assert.deepEqual(went, ['https://pay.example/1']);
});

test('a purchase that was called off opens no page, now or on the next connection', async () => {
  went.length = 0;
  await visit('');
  arriveInLobby(now());
  store.send({ t: 'buy', item: 'batik', currency: 'MYR' });
  store.withdraw('buy');
  now().hear({ t: 'payAt', url: 'https://pay.example/1' });
  assert.deepEqual(went, []);
  now().drop();
  wait(1100);
  arriveInLobby(now());
  assert.deepEqual(kinds(now()), ['hello']);
});
