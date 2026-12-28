import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES } from '../engine/index.ts';
import type { ClientMsg, PlayerInfo, RoomView, ServerMsg } from '../shared/protocol.ts';
import { createRequests } from './requests.ts';
import { initialState, type ClientState } from './state.ts';

const player: PlayerInfo = { id: 'p1', name: 'Ann', chips: 1000, dailyAvailable: true };
const room = (phase: RoomView['phase']): RoomView => ({
  code: 'ABCDEF', game: 'big2', options: { timerSec: 20, rules: DEFAULT_RULES }, phase, round: 1, hostSeat: 0, yourSeat: 0,
  seats: [{ kind: 'human', name: 'Ann', connected: true }, { kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }], fee: 100,
});
const at = (more: Partial<ClientState>): ClientState => ({ ...initialState('tok'), player, ...more });
const host: ClientMsg = { t: 'createRoom', options: { timerSec: 20, rules: DEFAULT_RULES } };

const refused: ServerMsg = { t: 'error', code: 'room_full' };
const hello: ServerMsg = { t: 'welcome', player };

test('an impatient second tap asks for nothing new until there has been an answer', () => {
  const requests = createRequests();
  assert.equal(requests.add(host), true);
  assert.equal(requests.add({ ...host }), false);
  assert.equal(requests.add({ t: 'claimDaily' }), true, 'something else is not the same request');
  requests.sent(host, 1);
  requests.heard({ t: 'room', room: room('waiting') }, at({ room: room('waiting') }), 1);
  assert.equal(requests.add(host), true);
});

test('what got no answer is asked again on the next connection, in the same order', () => {
  const requests = createRequests();
  requests.add({ t: 'claimDaily' });
  requests.add(host);
  assert.deepEqual(requests.stillWanted(at({ room: null })), [{ t: 'claimDaily' }, host]);
  // This time the server says no to it.
  requests.sent({ t: 'claimDaily' }, 1);
  requests.sent(host, 1);
  requests.heard(refused, at({ room: null }), 1);
  assert.deepEqual(requests.stillWanted(at({ room: null })), []);
});

test('a request is not forgotten because something else was heard: only its own answer settles it', () => {
  const requests = createRequests();
  requests.add(host);
  requests.sent(host, 1);
  // Another player's move, or the answer to a question put before the tap: it may have been on its way while the line died.
  requests.heard({ t: 'player', player }, at({ room: null }), 1);
  requests.heard(hello, at({ room: null }), 1);
  assert.equal(requests.waiting(host), true);
  assert.deepEqual(requests.stillWanted(at({ room: null })), [], 'on this connection it has been asked');
  // The table is there: that was the answer.
  requests.heard({ t: 'room', room: room('waiting') }, at({ room: room('waiting') }), 1);
  assert.equal(requests.waiting(host), false);
});

test('the answer to a question put after it shows that the server has heard a request, whatever it made of it', () => {
  const requests = createRequests();
  requests.add({ t: 'start' });
  requests.sent({ t: 'start' }, 1);
  // The second hello went out after the tap. A connection keeps its order, so its answer comes after anything the tap brought.
  requests.heard(hello, at({ room: room('waiting') }), 2);
  assert.equal(requests.waiting({ t: 'start' }), false);
  assert.deepEqual(requests.stillWanted(at({ room: room('waiting') })), []);
});

test('what has not gone out on this connection is not settled by anything heard on it', () => {
  const requests = createRequests();
  requests.add(host);
  assert.equal(requests.waiting(host), false, 'it waits for the connection, not for an answer');
  requests.heard(refused, at({ room: null }), 1);
  requests.heard(hello, at({ room: null }), 3);
  assert.deepEqual(requests.stillWanted(at({ room: null })), [host]);
  // Sent, and then the line goes: on the next one it starts over.
  requests.sent(host, 1);
  requests.connectionLost();
  assert.equal(requests.waiting(host), false);
  requests.heard(hello, at({ room: null }), 2);
  assert.deepEqual(requests.stillWanted(at({ room: null })), [host]);
});

test('where the payment company has to be asked first, only the answer itself counts', () => {
  const wardrobe = { owned: ['nyonya', 'mat'], worn: { back: 'nyonya', cloth: 'felt', slam: 'hand', party: 'rockets' }, played: 0, won: 0, returnable: ['mat'], seller: null };
  const buy = { t: 'buy', item: 'durian', currency: 'MYR' } as const;
  const back = { t: 'giveBack', item: 'mat' } as const;
  const requests = createRequests(() => 0);
  for (const msg of [buy, back]) {
    requests.add(msg);
    requests.sent(msg, 1);
    assert.equal(requests.slow(msg), true);
  }
  assert.equal(requests.slow(host), false);
  // The server is there and has them. A second tap must still not ask for the money back twice.
  requests.heard(hello, at({ wardrobe }), 2);
  assert.deepEqual([requests.waiting(buy), requests.waiting(back), requests.add(back)], [true, true, false]);
  requests.heard({ t: 'givenBack', item: 'mat', how: 'refunded' }, at({ wardrobe }), 2);
  assert.deepEqual([requests.waiting(buy), requests.waiting(back)], [true, false]);
  requests.heard({ t: 'payAt', url: 'https://pay.example/1' }, at({ wardrobe }), 2);
  assert.equal(requests.waiting(buy), false);
});

test('a request can be taken back', () => {
  const requests = createRequests();
  const buy = { t: 'buy', item: 'durian', currency: 'MYR' } as const;
  requests.add(buy);
  requests.add({ t: 'claimDaily' });
  requests.withdraw('buy');
  assert.equal(requests.open('buy'), false);
  assert.deepEqual(requests.stillWanted(at({ wardrobe: { owned: [], worn: { back: 'nyonya', cloth: 'felt', slam: 'hand', party: 'rockets' }, played: 0, won: 0, returnable: [], seller: null } })), [{ t: 'claimDaily' }]);
});

test('asking about an order has no answer to wait for', () => {
  const requests = createRequests();
  assert.equal(requests.expectsAnswer({ t: 'paidFor', order: 'o1' }), false);
  assert.equal(requests.expectsAnswer(host), true);
});

test('what has been done after all is not asked again', () => {
  const asked: [ClientMsg, ClientState, ClientState][] = [
    // request, where things stand if it got lost, where they stand if only the answer did
    [{ t: 'register', name: 'Ann', adult: true }, at({ player: null }), at({})],
    [{ t: 'claimDaily' }, at({}), at({ player: { ...player, dailyAvailable: false } })],
    [host, at({ room: null }), at({ room: room('waiting') })],
    [{ t: 'joinRoom', code: 'ABCDEF' }, at({ room: null }), at({ room: room('waiting') })],
    [{ t: 'start' }, at({ room: room('waiting') }), at({ room: room('playing') })],
    [{ t: 'leaveRoom', waiting: true }, at({ room: room('waiting') }), at({ room: null })],
    [{ t: 'leaveRoom' }, at({ room: room('playing') }), at({ room: null })],
  ];
  for (const [msg, lost, done] of asked) {
    const requests = createRequests();
    requests.add(msg);
    assert.deepEqual(requests.stillWanted(lost), [msg], `${msg.t} got lost`);
    assert.deepEqual(requests.stillWanted(done), [], `${msg.t} was done`);
  }
});

test('leaving the waiting room is not taken for leaving the game that has begun since', () => {
  const requests = createRequests();
  requests.add({ t: 'leaveRoom', waiting: true });
  assert.deepEqual(requests.stillWanted(at({ room: room('playing') })), []);
});

test('a tap is forgotten when the connection takes too long to come back', () => {
  let now = 0;
  const requests = createRequests(() => now);
  requests.add({ t: 'start' });
  now = 19_000;
  assert.equal(requests.stillWanted(at({ room: room('waiting') })).length, 1);
  now = 21_000;
  assert.equal(requests.stillWanted(at({ room: room('waiting') })).length, 0, 'counted from the tap, not from the last try');
  assert.equal(requests.add({ t: 'start' }), true, 'and a new tap counts again');
});

test('what somebody wanted to put on is asked for again unless they wear it by now, and a purchase unless it is theirs', () => {
  const wardrobe = { owned: ['nyonya', 'mat'], worn: { back: 'nyonya', cloth: 'felt', slam: 'hand', party: 'rockets' }, played: 0, won: 0, returnable: ['mat'], seller: null };
  const wear = { t: 'wear', item: 'mat' } as const;
  const buy = { t: 'buy', item: 'durian', currency: 'MYR' } as const;
  const back = { t: 'giveBack', item: 'mat' } as const;
  const wanted = (change: object) => {
    const requests = createRequests(() => 0);
    for (const msg of [wear, buy, back]) requests.add(msg);
    return requests.stillWanted(at({ wardrobe: { ...wardrobe, ...change } }));
  };
  assert.deepEqual(wanted({}), [wear, buy, back]);
  assert.deepEqual(wanted({ worn: { ...wardrobe.worn, back: 'mat' }, owned: ['durian'], returnable: [] }), []);
});

test('moving in is asked for again until somebody is signed in', () => {
  const requests = createRequests(() => 0);
  requests.add({ t: 'moveIn', code: 'ABCD' });
  assert.equal(requests.stillWanted(at({ player: null })).length, 1);
  assert.equal(requests.stillWanted(at({})).length, 0);
});
