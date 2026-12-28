import type { Card } from '../engine/index.ts';
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg, type TableView } from '../shared/protocol.ts';
import { createInbox } from './inbox.ts';
import { invitedTo, withoutInvite, withoutParam } from './invite.ts';
import { createRequests } from './requests.ts';
import { answerMade, applyServerMsg, connectionOpened, givenBackSeen, gotSeen, initialState, moveMade, refilledSeen, resultCleared, tablePictureLost, type ClientState, type PendingMove } from './state.ts';

const CLOSE_REPLACED = 4001;
/** How long the table stays up after the winning play before the result takes its place. */
const RESULT_HOLD_MS = 1500;
/** How long to wait for the server to answer a move or a question before giving the connection up. */
const ANSWER_WAIT_MS = 4000;
/** How long a new connection may take to open. On a network that swallows it, the browser itself would wait for minutes. */
const OPEN_WAIT_MS = 8000;
/** The others see a sling being pulled, or a card being turned, this often. */
const GESTURE_EVERY_MS = 70;
/** With nothing heard for this long, ask the server whether it is still there. */
const QUIET_MS = 12_000;

/**
 * `?profile=name` keeps a separate identity in the same browser, so several
 * players can be tried out side by side in different tabs.
 */
const profile = new URLSearchParams(location.search).get('profile');
const TOKEN_KEY = profile ? `big2.token.${profile}` : 'big2.token';

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function saveToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private browsing without storage: the player simply registers again next time.
  }
}

let state: ClientState = initialState(readToken(), invitedTo(location.search));
/** Somebody comes back from the page where they pay: for this order. The server is asked about it once they are known. */
export const paidFor = new URLSearchParams(location.search).get('paid');
let askPaid = paidFor !== null;
const listeners = new Set<() => void>();
/** Whoever draws a table needs every update, not only the last. */
const tableListeners = new Set<(table: TableView) => void>();
const gestureListeners = new Set<(seat: number, at: number) => void>();
let gesturedAt = -Infinity;
const requests = createRequests();
let started = false;
let socket: WebSocket | null = null;
let retryMs = 1000;
let retryTimer = 0;
let lastHeardAt = 0;
let messagesHeard = 0;
/** On this connection: how often the server has been asked who the player is, and how often it has answered that. */
let hellos = 0;
let welcomes = 0;
/** On this connection the server has said what the player has. What they ask about that waits for it. */
let wardrobeHeard = false;
/** On a new connection, until the server has said where the player is. What they ask for waits for that. */
let greeting = true;
/** On a new connection, until the server has said where the game stands: a move under way may not have reached it. */
let unsure = false;
/** The last result that has been on the screen. The server tells it again if word of that got lost. */
let shownResult: string | null = null;

function update(next: ClientState) {
  if (next.token !== state.token) saveToken(next.token);
  state = next;
  for (const listener of listeners) listener();
}

const receive = createInbox((msg) => {
  if (msg.t === 'gesture') {
    for (const listener of gestureListeners) listener(msg.seat, msg.at);
    return;
  }
  if (msg.t === 'gameOver' && msg.result.deckCommit === shownResult) return void post({ t: 'resultSeen' });
  if (msg.t === 'tableOver' && msg.result.commit === shownResult) return void post({ t: 'resultSeen' });
  if (msg.t === 'payAt') {
    // Called off in the meantime: nobody is waiting for a page to pay on.
    const wanted = requests.open('buy');
    requests.heard(msg, state, welcomes);
    if (wanted) location.assign(msg.url);
    return;
  }
  const before = state;
  update(applyServerMsg(state, msg, Date.now()));
  if (msg.t === 'wardrobe') wardrobeHeard = true;
  requests.heard(msg, state, welcomes);
  if (askPaid && msg.t === 'room') {
    askPaid = false;
    history.replaceState(history.state, '', location.pathname + withoutParam(location.search, 'paid') + location.hash);
    send({ t: 'paidFor', order: paidFor! });
  }
  if (msg.t === 'gameOver') resultSeen();
  // A visitor is told no more than that they are new, and a player at which table they are.
  if (greeting && (msg.t === 'room' || (msg.t === 'welcome' && !msg.player))) {
    greeting = false;
    askAgain();
  } else if (!greeting && msg.t === 'wardrobe') askAgain();
  if (msg.t === 'room') followInvite(before, msg.room?.code ?? null);
  if (msg.t === 'table') for (const listener of tableListeners) listener(msg.table);
  if ((msg.t !== 'game' && msg.t !== 'table') || !unsure) return;
  unsure = false;
  // Still at the position the move was made in: it never arrived. Had it arrived, the game would have moved on.
  if (state.pending) sendMove(state.pending);
  if (state.answer) sendAnswer(state.answer);
}, RESULT_HOLD_MS);

/** Asks on this connection for what is still wanted and has not gone out on it. */
function askAgain() {
  for (const lost of requests.stillWanted(state, wardrobeHeard)) if (post(lost)) asked(lost);
}

/** The server keeps a result until it has been on a screen that somebody could see. */
function resultSeen() {
  const result = state.result?.data.deckCommit;
  if (!result || result === shownResult || document.visibilityState !== 'visible') return;
  shownResult = result;
  post({ t: 'resultSeen' });
}

/** Sits an invited player down at the table they were asked to, and takes the invite out of the address when it is over. */
function followInvite({ invite, room }: ClientState, at: string | null) {
  if (!at) {
    if (invite) send({ t: 'joinRoom', code: invite });
    return;
  }
  // Over: they are there, or could not get in and have sat down somewhere else instead. Someone who was at another
  // table all along may still want it later.
  const over = at === invite || (!invite && !room);
  if (over && invitedTo(location.search)) {
    history.replaceState(history.state, '', location.pathname + withoutInvite(location.search) + location.hash);
  }
}

function connect() {
  window.clearTimeout(retryTimer);
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${protocol}://${location.host}/ws`);
  socket = ws;
  window.setTimeout(() => {
    if (ws.readyState === WebSocket.CONNECTING) ws.close();
  }, OPEN_WAIT_MS);

  ws.onopen = () => {
    retryMs = 1000;
    greeting = true;
    unsure = true;
    hellos = welcomes = 0;
    wardrobeHeard = false;
    requests.connectionLost();
    lastHeardAt = Date.now();
    update(connectionOpened(state, readToken()));
    hello(ws);
  };
  ws.onmessage = (event) => {
    lastHeardAt = Date.now();
    messagesHeard++;
    const msg = JSON.parse(String(event.data)) as ServerMsg;
    if (msg.t === 'welcome') welcomes++;
    receive(msg);
  };
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (event.code === CLOSE_REPLACED) {
      // Another tab or device took over. Reconnecting would only take it back and forth.
      update({ ...state, status: 'replaced' });
      return;
    }
    update({ ...state, status: 'offline' });
    // Out of sight it waits to be looked at again: the player may have gone on in another tab, and would be thrown out there.
    retryTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') connect();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 8000);
  };
}

/** Drops a connection that looks open but no longer answers, and starts a new one as soon as somebody is looking. */
function replace(dead: WebSocket) {
  dead.onclose = null;
  dead.onmessage = null;
  dead.close();
  socket = null;
  update({ ...state, status: 'offline' });
  checkConnection();
}

/** The server has just been sent something it answers. If nothing at all comes back, nobody is there. */
function expectAnswer(from: WebSocket) {
  const heardBefore = messagesHeard;
  window.setTimeout(() => {
    if (socket === from && messagesHeard === heardBefore) replace(from);
  }, ANSWER_WAIT_MS);
}

/**
 * A request has just gone out. Its own answer is what is waited for: anything else may have been on its way before
 * the line went. If that answer is not there after a while, a line that has said nothing at all is given up; on one
 * that has, the server is asked something it always answers, which shows whether it is there and has had the request.
 */
function asked(msg: ClientMsg) {
  const from = socket!;
  requests.sent(msg, hellos);
  if (!requests.expectsAnswer(msg)) return;
  const heardBefore = messagesHeard;
  window.setTimeout(() => {
    if (socket !== from || !requests.waiting(msg)) return;
    // Where the server has to ask the payment company first, silence is no sign that it is gone.
    if (messagesHeard === heardBefore && !requests.slow(msg)) replace(from);
    else hello(from);
  }, ANSWER_WAIT_MS);
}

/** Says who the player is, which the server always answers. */
function hello(to: WebSocket) {
  hellos++;
  to.send(JSON.stringify({ t: 'hello', token: state.token ?? undefined, v: PROTOCOL_VERSION } satisfies ClientMsg));
  expectAnswer(to);
}

/**
 * A phone that was asleep, changed networks or lost its signal can hold a connection that looks open
 * and is not. So the server is asked something when the page comes back, and whenever it has been quiet.
 */
function checkConnection() {
  if (document.visibilityState !== 'visible' || state.status === 'replaced') return;
  const current = socket;
  if (!current) {
    retryMs = 1000;
    connect();
    return;
  }
  if (current.readyState !== WebSocket.OPEN) return;
  // Someone new here may have signed up in another tab since.
  const stored = state.token ? null : readToken();
  if (stored) update({ ...state, token: stored });
  hello(current);
}

/** False when there is no connection to send it over. */
function post(msg: ClientMsg): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(msg));
  return true;
}

/**
 * Asks the server for something the player wants. If there is no connection, or this one turns out to be dead,
 * it is asked again on the next.
 */
function send(msg: ClientMsg): void {
  if (!requests.add(msg)) return;
  // Somebody is waiting: the next try to connect is now, not in some seconds.
  if (!socket) checkConnection();
  else if (!greeting && post(msg)) asked(msg);
}

function sendMove({ seq, cards }: PendingMove) {
  // Without a connection it waits: the next one, tried for now, starts by finding out whether it is still needed.
  if (!socket) return checkConnection();
  if (!post(cards.length > 0 ? { t: 'play', seq, cards } : { t: 'pass', seq })) return;
  unsure = false;
  expectAnswer(socket!);
}

function sendAnswer({ ask, move }: { ask: number; move: unknown }) {
  if (!socket) return checkConnection();
  if (!post({ t: 'move', ask, move })) return;
  unsure = false;
  expectAnswer(socket!);
}

export const store = {
  getState: (): ClientState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  start() {
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', () => {
      resultSeen();
      checkConnection();
    });
    window.addEventListener('online', checkConnection);
    window.setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN && Date.now() - lastHeardAt > QUIET_MS) checkConnection();
    }, QUIET_MS / 3);
    // Connects now if the page can be seen, and otherwise when it is.
    checkConnection();
  },
  /** Takes the player back from another tab or device. */
  resume() {
    update({ ...state, status: 'connecting' });
    connect();
  },
  send,
  /**
   * Plays cards, or passes with none. It counts as done straight away, and the server confirms it or takes
   * it back. Made while the connection is down, it goes out as soon as there is one.
   */
  move(cards: Card[]) {
    if (!state.game || state.pending) return;
    update(moveMade(state, cards));
    sendMove(state.pending!);
  },
  /** Answers the question this player has been asked at the table of any other game. */
  answer(move: unknown) {
    const next = answerMade(state, move);
    if (next === state) return;
    update(next);
    sendAnswer(next.answer!);
  },
  /** Has seen enough of what has just ended. */
  ready() {
    post({ t: 'ready' });
  },
  /** Lets the others see how far this player has pulled something, from 0 to 1. Nothing depends on it. */
  gesture(at: number) {
    const now = Date.now();
    if (now - gesturedAt < GESTURE_EVERY_MS && at > 0) return;
    gesturedAt = now;
    post({ t: 'gesture', at });
  },
  /** Told of every update of the table, in order. */
  onTable(listener: (table: TableView) => void): () => void {
    tableListeners.add(listener);
    return () => tableListeners.delete(listener);
  },
  onGesture(listener: (seat: number, at: number) => void): () => void {
    gestureListeners.add(listener);
    return () => gestureListeners.delete(listener);
  },
  /** The result of the table has been on the screen, so the server need not tell it again. */
  tableResultShown() {
    const result = state.tableResult?.commit;
    if (!result || result === shownResult || document.visibilityState !== 'visible') return;
    shownResult = result;
    post({ t: 'resultSeen' });
  },
  /** The player has been told of something that has become theirs: of this, or else of what came first. */
  gotSeen(item?: string) {
    if (state.got.length > 0) update(gotSeen(state, item));
  },
  /** The player has read what became of the thing they gave back. */
  givenBackSeen() {
    if (state.givenBack) update(givenBackSeen(state));
  },
  /** The player has thought better of something they asked for, and its answer is not wanted any more. */
  withdraw(kind: ClientMsg['t']) {
    requests.withdraw(kind);
  },
  clearError() {
    if (state.error) update({ ...state, error: null });
  },
  /** The player has read that their chips were filled up again. */
  refilledSeen() {
    if (state.refilled) update(refilledSeen(state));
  },
  clearResult() {
    if (state.result || state.tableResult) update(resultCleared(state));
  },
  /** The picture of the table is gone for good: it is put up afresh. */
  tablePictureLost() {
    update(tablePictureLost(state));
  },
};
