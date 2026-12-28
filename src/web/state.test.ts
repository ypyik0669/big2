import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES } from '../engine/index.ts';
import type { GameResult, GameView, PlayerInfo, RoomView, TableResult, TableView } from '../shared/protocol.ts';
import { answerMade, applyServerMsg, connectionOpened, givenBackSeen, initialState, moveMade, refilledSeen, resultCleared, seatsAround, gotSeen, tableKey, tablePictureLost } from './state.ts';

const player: PlayerInfo = { id: 'p1', name: 'Ann', chips: 1000, dailyAvailable: true };
const room = (phase: RoomView['phase']): RoomView => ({
  code: 'ABCDEF',
  game: 'big2',
  options: { timerSec: 20, rules: DEFAULT_RULES },
  phase,
  round: 1,
  hostSeat: 0,
  yourSeat: 1,
  seats: [{ kind: 'human', name: 'Ann', connected: true }, { kind: 'human', name: 'Ben', connected: true }, { kind: 'bot', botNo: 1 }, { kind: 'bot', botNo: 2 }],
  fee: 100,
});
const game: GameView = {
  seq: 3, yourSeat: 1, hand: [4, 8], counts: [13, 2, 13, 13], turn: 1, lastPlay: null,
  passed: [false, false, false, false], isOpening: false, deadline: 20_000, serverNow: 9_400, deckCommit: 'c',
};
const result: GameResult = {
  seats: room('playing').seats, yourSeat: 1, round: 1, winnerSeat: 2, hands: [[1], [2], [], [3]], pool: 200, paidToSeat: 1, yourDelta: 100, deckSeed: 's', deckCommit: 'c', startingHand: [2],
};

test('a server that does not know the player does not make the device forget who it is', () => {
  // It may be a server started on the wrong data. The token goes only when there is a new one to put in its place.
  const state = applyServerMsg(initialState('old-token'), { t: 'welcome', player: null }, 0);
  assert.equal(state.ready, true);
  assert.equal(state.player, null);
  assert.equal(state.token, 'old-token');
  assert.equal(applyServerMsg(state, { t: 'registered', token: 'new', player }, 0).token, 'new');
});

test('a welcome with a player keeps the token', () => {
  const state = applyServerMsg(initialState('tok'), { t: 'welcome', player }, 0);
  assert.equal(state.ready, true);
  assert.deepEqual(state.player, player);
  assert.equal(state.token, 'tok');
});

test('registering stores the new token and player', () => {
  const state = applyServerMsg(initialState(null), { t: 'registered', token: 'new', player }, 0);
  assert.equal(state.token, 'new');
  assert.deepEqual(state.player, player);
});

test('a game update records how far the local clock is from the server clock', () => {
  const state = applyServerMsg(initialState('tok'), { t: 'game', game }, 10_000);
  assert.deepEqual(state.game, game);
  assert.equal(state.clockSkew, 600);
});

test('a message that was held up on the way is not taken for a clock that is off', () => {
  // The first came straight through. The next one took 3.5 s, and the turn it starts has that much less left.
  let state = applyServerMsg(initialState('tok'), { t: 'game', game }, 10_000);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 4, serverNow: 12_000 } }, 12_000 + 600 + 3500);
  assert.equal(state.clockSkew, 600);
  // One that is quicker than any before it tells more.
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 5, serverNow: 20_000 } }, 20_000 + 540);
  assert.equal(state.clockSkew, 540);
});

test('each connection measures the clock afresh: it may have been set in the meantime', () => {
  const before = applyServerMsg(initialState('tok'), { t: 'game', game }, 10_000);
  const state = applyServerMsg(connectionOpened(before, 'tok'), { t: 'game', game: { ...game, serverNow: 20_000 } }, 3_620_000);
  assert.equal(state.clockSkew, 3_600_000);
});

test('until the first message on a new connection, the clock goes on as it was', () => {
  const before = applyServerMsg(initialState('tok'), { t: 'game', game }, 10_000);
  assert.equal(connectionOpened(before, 'tok').clockSkew, 600);
});

test('a page picks up the player who signed up in another tab', () => {
  assert.equal(connectionOpened(initialState(null), 'from-the-other-tab').token, 'from-the-other-tab');
  assert.equal(connectionOpened(initialState('own'), 'from-the-other-tab').token, 'own');
});

test('going back to a waiting room or leaving the table clears the game', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game }, 0);
  assert.equal(applyServerMsg(state, { t: 'room', room: room('waiting') }, 0).game, null);
  const left = applyServerMsg(state, { t: 'room', room: null }, 0);
  assert.equal(left.game, null);
  assert.equal(left.room, null);
});

test('a room update during play keeps the game', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game }, 0);
  assert.deepEqual(applyServerMsg(state, { t: 'room', room: room('playing') }, 0).game, game);
});

test('the result remembers who sat where, because bots leave their seats afterwards', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result }, 0);
  state = applyServerMsg(state, { t: 'room', room: { ...room('waiting'), seats: [{ kind: 'human', name: 'Ann' }, { kind: 'human', name: 'Ben' }, { kind: 'empty' }, { kind: 'empty' }] } }, 0);
  assert.deepEqual(state.result?.data, result);
  assert.equal(state.result?.yourSeat, 1);
  assert.deepEqual(state.result?.seats.map((seat) => seat.kind), ['human', 'human', 'bot', 'bot']);
});

test('a result that was missed can be shown on a page that never saw the table', () => {
  const state = applyServerMsg(applyServerMsg(initialState('tok'), { t: 'welcome', player }, 0), { t: 'gameOver', result }, 0);
  assert.equal(state.result?.yourSeat, 1);
  assert.equal(state.result?.seats[0]?.name, 'Ann');
});

test('the result of a later game is not checked against the deal of the one before', () => {
  // Away for the end of round 1 and all of round 2: what was promised for round 1 says nothing about round 2.
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 0, deckCommit: 'round-1' } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result: { ...result, round: 2, deckCommit: 'round-2' } }, 0);
  assert.equal(state.result?.committed, null);
  assert.equal(state.result?.dealtHand, null);
});

test('nor is it when the page was still open from the round before', () => {
  // He saw round 1 to its end, and the room is on round 2 when he drops off. He comes back after round 2.
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 0, deckCommit: 'round-1' } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result: { ...result, deckCommit: 'round-1' } }, 0);
  assert.equal(state.result?.committed, 'round-1');
  state = applyServerMsg(state, { t: 'room', room: { ...room('waiting'), round: 2 } }, 0);
  assert.equal(state.result?.committed, 'round-1', 'the result on the screen keeps what it was checked against');
  state = applyServerMsg(state, { t: 'gameOver', result: { ...result, round: 2, deckCommit: 'round-2' } }, 0);
  assert.equal(state.result?.committed, null);
});

test('a result that is told twice keeps what it was checked against', () => {
  // Told again because the page was out of sight and could not say yet that the result had been seen.
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 0, hand: [2] } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result }, 0);
  state = applyServerMsg(state, { t: 'room', room: { ...room('waiting'), round: 2 } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result: { ...result } }, 0);
  assert.equal(state.result?.committed, 'c');
  assert.deepEqual(state.result?.dealtHand, [2]);
});

test('an invite is open until the player is at that table', () => {
  const invited = applyServerMsg(initialState('tok', 'ABCDEF'), { t: 'welcome', player }, 0);
  assert.equal(invited.invite, 'ABCDEF');
  assert.equal(applyServerMsg(invited, { t: 'room', room: null }, 0).invite, 'ABCDEF');
  const seated = applyServerMsg(invited, { t: 'room', room: room('waiting') }, 0);
  assert.equal(seated.invite, null);
  assert.equal(seated.error, null);
});

test('an invite to another table than the one the player is at says why it does nothing', () => {
  const state = applyServerMsg(initialState('tok', 'QQQQQQ'), { t: 'room', room: room('waiting') }, 0);
  assert.equal(state.invite, null);
  assert.equal(state.error, 'already_in_room');
});

test('a newcomer who forgets to fill something in is still invited', () => {
  const visitor = applyServerMsg(initialState(null, 'ABCDEF'), { t: 'welcome', player: null }, 0);
  const refused = applyServerMsg(visitor, { t: 'error', code: 'adult_required' }, 0);
  assert.equal(refused.error, 'adult_required');
  assert.equal(refused.invite, 'ABCDEF', 'they have not been to the table yet');
});

test('an invite that is turned down is over', () => {
  const invited = applyServerMsg(initialState('tok', 'ABCDEF'), { t: 'welcome', player }, 0);
  const state = applyServerMsg(invited, { t: 'error', code: 'room_full' }, 0);
  assert.equal(state.invite, null);
  assert.equal(state.error, 'room_full');
});

test('an error is kept until the app clears it', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'error', code: 'room_full' }, 0);
  assert.equal(state.error, 'room_full');
  state = applyServerMsg(state, { t: 'player', player }, 0);
  assert.equal(state.error, 'room_full');
});

test('seats are shown clockwise from the player: next to act on the left, then across, then right', () => {
  assert.deepEqual(seatsAround(0), { left: 1, top: 2, right: 3 });
  assert.deepEqual(seatsAround(3), { left: 0, top: 1, right: 2 });
});

// --- Found by the final review ---

test('a new deal clears the result of the game before, so the new game is not hidden behind it', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result }, 0);
  assert.ok(state.result);
  // The last snapshot of the finished game changes nothing.
  assert.ok(applyServerMsg(state, { t: 'game', game }, 0).result);
  state = applyServerMsg(state, { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 0, deckCommit: 'next-game' } }, 0);
  assert.equal(state.result, null);
  assert.equal(state.game?.deckCommit, 'next-game');
});

test('the result carries the commitment and the hand the player saw at the deal, not the server\'s later word for them', () => {
  const dealt = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 0, hand: dealt, deckCommit: 'seen-before-play' } }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 1, hand: dealt.slice(1), deckCommit: 'seen-before-play' } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result: { ...result, deckCommit: 'claimed-afterwards', startingHand: [40, 41] } }, 0);
  assert.equal(state.result?.committed, 'seen-before-play');
  assert.deepEqual(state.result?.dealtHand, dealt);
});

test('a player who arrives mid-game knows the commitment but not their starting hand', () => {
  let state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  state = applyServerMsg(state, { t: 'game', game: { ...game, seq: 7, deckCommit: 'seen-on-arrival' } }, 0);
  state = applyServerMsg(state, { t: 'gameOver', result }, 0);
  assert.equal(state.result?.committed, 'seen-on-arrival');
  assert.equal(state.result?.dealtHand, null);
});

// --- Moves shown before the server has answered ---

const playing = () => {
  const state = applyServerMsg(initialState('tok'), { t: 'room', room: room('playing') }, 0);
  return applyServerMsg(state, { t: 'game', game }, 0);
};

test('a move is pending from the moment it is made until the server has moved on', () => {
  const state = moveMade(playing(), [4]);
  assert.deepEqual(state.pending, { seq: 3, cards: [4] });
  assert.equal(applyServerMsg(state, { t: 'game', game: { ...game, seq: 4, hand: [8] } }, 0).pending, null);
});

test('the same position sent again, as when someone else drops off, says nothing about a pending move', () => {
  const state = applyServerMsg(moveMade(playing(), [4]), { t: 'game', game: { ...game, deadline: 9_000 } }, 0);
  assert.deepEqual(state.pending, { seq: 3, cards: [4] });
  assert.deepEqual(applyServerMsg(state, { t: 'room', room: room('playing') }, 0).pending, { seq: 3, cards: [4] });
});

test('a refusal, a new deal or the end of the game settles a pending move', () => {
  const state = moveMade(playing(), [4]);
  assert.equal(applyServerMsg(state, { t: 'error', code: 'too_fast' }, 0).pending, null);
  assert.equal(applyServerMsg(state, { t: 'game', game: { ...game, deckCommit: 'other' } }, 0).pending, null);
  assert.equal(applyServerMsg(state, { t: 'room', room: null }, 0).pending, null);
});

test('a move that came too late is explained by what the server did instead, not by an error', () => {
  const state = applyServerMsg(playing(), { t: 'game', game: { ...game, seq: 4, hand: [8] } }, 0);
  assert.equal(applyServerMsg(state, { t: 'error', code: 'stale_seq' }, 0).error, null);
});

test('word that an earlier move came too late does not take back the move made since', () => {
  // The clock answered the question before, and the player has gone on to the next one before hearing of it.
  assert.deepEqual(applyServerMsg(moveMade(playing(), [4]), { t: 'error', code: 'stale_seq' }, 0).pending, { seq: 3, cards: [4] });
  const answered = answerMade(applyServerMsg(seated(), { t: 'table', table: table() }, 10_000), { t: 'pass' });
  assert.deepEqual(applyServerMsg(answered, { t: 'error', code: 'stale_seq' }, 10_000).answer, { ask: 7, move: { t: 'pass' } });
});

test('without a game there is no move to make', () => {
  assert.equal(moveMade(initialState('tok'), [4]).pending, null);
});

// --- The tables of the other games ---

const table = (change: Partial<TableView> = {}): TableView => ({
  game: 'gate', seq: 5, yourSeat: 1, view: { pot: 40 }, events: [], ask: 7, turn: 1, deadline: 30_000, since: 9_400, nextAt: null, ready: [], serverNow: 9_400, commit: 's1', ...change,
});
const over = (change: Partial<TableResult> = {}): TableResult => ({
  game: 'gate', seats: room('playing').seats, yourSeat: 1, round: 1, places: [1, 0, 2, 3], points: [90, 120, 80, 70], pool: 200, paid: [0, 200, 0, 0], yourDelta: 100, view: { pot: 0 }, seed: 'ff', commit: 's1', ...change,
});
const seated = () => applyServerMsg({ ...initialState('t'), player }, { t: 'room', room: { ...room('playing'), game: 'gate', options: {} } }, 0);

test('a table update takes the place of the one before, and sets the clock', () => {
  const state = applyServerMsg(seated(), { t: 'table', table: table() }, 10_000);
  assert.deepEqual([state.table?.seq, state.clockSkew], [5, 600]);
  assert.equal(applyServerMsg(state, { t: 'table', table: table({ seq: 6 }) }, 10_000).table?.seq, 6);
});

test('an answer is under way until that question is over', () => {
  const asked = applyServerMsg(seated(), { t: 'table', table: table() }, 10_000);
  const answered = answerMade(asked, { t: 'pass' });
  assert.deepEqual(answered.answer, { ask: 7, move: { t: 'pass' } });
  // Somebody else has answered theirs, or a clock has changed.
  assert.ok(applyServerMsg(answered, { t: 'table', table: table({ seq: 6 }) }, 10_000).answer);
  assert.equal(applyServerMsg(answered, { t: 'table', table: table({ seq: 6, ask: null }) }, 10_000).answer, null);
  assert.equal(applyServerMsg(answered, { t: 'table', table: table({ seq: 6, ask: 9 }) }, 10_000).answer, null);
  assert.equal(applyServerMsg(answered, { t: 'error', code: 'not_allowed' }, 10_000).answer, null);
  assert.equal(answerMade({ ...asked, table: table({ ask: null }) }, { t: 'pass' }).answer, null, 'nobody has asked');
});

test('the table stays in sight until its result has been seen, though everyone sits in the waiting room again', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ ask: null }) }, 10_000);
  state = applyServerMsg(state, { t: 'tableOver', result: over() }, 10_000);
  state = applyServerMsg(state, { t: 'room', room: { ...room('waiting'), game: 'gate', options: {} } }, 10_000);
  assert.deepEqual([state.table?.seq, state.tableResult?.pool], [5, 200]);
  const seen = resultCleared(state);
  assert.deepEqual([seen.table, seen.tableResult], [null, null]);
});

test('leaving the table clears it', () => {
  const state = applyServerMsg(seated(), { t: 'table', table: table() }, 10_000);
  assert.equal(applyServerMsg(state, { t: 'room', room: null }, 10_000).table, null);
});

test('somebody who has no seat any more when it is over still sees how it ended', () => {
  // Out of chips for the next session, or away for so long that the others have gone on without them.
  let state = applyServerMsg(seated(), { t: 'table', table: table({ ask: null }) }, 10_000);
  for (const before of [state, { ...initialState('t'), player }]) {
    state = applyServerMsg(before, { t: 'tableOver', result: over() }, 10_000);
    state = applyServerMsg(state, { t: 'room', room: null }, 10_000);
    assert.equal(state.tableResult?.pool, 200);
    assert.ok(state.table, 'and the table it ended at');
    assert.deepEqual([resultCleared(state).table, resultCleared(state).tableResult], [null, null]);
  }
});

test('a result that was missed brings its table along', () => {
  const state = applyServerMsg({ ...initialState('t'), player }, { t: 'tableOver', result: over() }, 10_000);
  assert.deepEqual([state.table?.view, state.table?.ask, state.table?.yourSeat], [{ pot: 0 }, null, 1]);
});

test('the next session is not hidden behind the last result', () => {
  let state = applyServerMsg(seated(), { t: 'tableOver', result: over() }, 10_000);
  state = applyServerMsg(state, { t: 'table', table: table({ commit: 's2', seq: 1 }) }, 10_000);
  assert.deepEqual([state.tableResult, state.table?.commit], [null, 's2']);
});

test('a result told to a page that was away does not sit over a table that stopped in mid-game', () => {
  // The phone slept through the end. On the new connection the server tells the result alone.
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 40, view: { pot: 30 } }) }, 10_000);
  const before = tableKey(state);
  state = connectionOpened(state, 't');
  state = applyServerMsg(state, { t: 'welcome', player }, 20_000);
  state = applyServerMsg(state, { t: 'tableOver', result: over() }, 20_000);
  assert.deepEqual([state.table?.view, state.table?.ask, state.tableResult?.pool], [{ pot: 0 }, null, 200], 'the table is the one the result belongs to');
  assert.notEqual(tableKey(state), before, 'and whoever draws it starts afresh');
  // Leaving never needs more than the result to be cleared.
  state = applyServerMsg(state, { t: 'room', room: null }, 20_000);
  assert.deepEqual([resultCleared(state).table, resultCleared(state).tableResult], [null, null]);
});

test('a result that follows the last move leaves the table to finish what it is showing', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 40 }) }, 10_000);
  state = applyServerMsg(state, { t: 'table', table: table({ seq: 41, ask: null, events: ['last shot'] }) }, 10_000);
  const before = tableKey(state);
  state = applyServerMsg(state, { t: 'tableOver', result: over() }, 10_000);
  assert.deepEqual([state.table?.seq, tableKey(state)], [41, before]);
});

test('a result that is told again leaves everything as it was made of it the first time', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 41, ask: null }) }, 10_000);
  state = applyServerMsg(state, { t: 'tableOver', result: over() }, 10_000);
  // The page was out of sight and could not say that it had been seen. The connection went, and came back.
  const again = applyServerMsg(applyServerMsg(connectionOpened(state, 't'), { t: 'welcome', player }, 20_000), { t: 'tableOver', result: over() }, 20_000);
  assert.deepEqual([again.table?.seq, tableKey(again)], [41, tableKey(state)]);
});

test('the result of a later game brings its own table, in place of one from the game before', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 40 }) }, 10_000);
  state = applyServerMsg(connectionOpened(state, 't'), { t: 'tableOver', result: over({ commit: 's2', yourSeat: 0 }) }, 20_000);
  assert.deepEqual([state.table?.commit, state.table?.yourSeat, state.tableResult?.commit], ['s2', 0, 's2']);
});

test('the table of the next game is another table for whoever draws it, and the same one all through a game', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 0 }) }, 10_000);
  const first = tableKey(state);
  state = applyServerMsg(state, { t: 'table', table: table({ seq: 1 }) }, 10_000);
  assert.equal(tableKey(state), first);
  state = applyServerMsg(state, { t: 'tableOver', result: over() }, 10_000);
  assert.equal(tableKey(state), first, 'its end is shown on it');
  // Somebody has left and the others have moved up: this player sits elsewhere now.
  state = applyServerMsg(state, { t: 'table', table: table({ seq: 0, commit: 's2', yourSeat: 0 }) }, 10_000);
  assert.notEqual(tableKey(state), first);
  assert.deepEqual([state.table?.yourSeat, state.tableResult], [0, null]);
});

test('something the server says that this page does not know changes nothing', () => {
  const state = seated();
  assert.equal(applyServerMsg(state, { t: 'fromTheFuture' } as never, 0), state);
});

// --- Looks ---
const WARDROBE = { owned: ['nyonya', 'mat'], worn: { back: 'nyonya', cloth: 'felt', slam: 'hand', party: 'rockets' }, played: 3, won: 1, returnable: [], seller: null };

test('what has just become the player’s is told once, however much comes before anybody looks', () => {
  let state = applyServerMsg(initialState('token'), { t: 'wardrobe', wardrobe: WARDROBE }, 0);
  assert.deepEqual([state.wardrobe, state.got], [WARDROBE, []]);
  state = applyServerMsg(state, { t: 'wardrobe', wardrobe: WARDROBE, got: ['goat'] }, 0);
  state = applyServerMsg(state, { t: 'wardrobe', wardrobe: WARDROBE, got: ['cups'] }, 0);
  state = applyServerMsg(state, { t: 'wardrobe', wardrobe: WARDROBE }, 0);
  assert.deepEqual(state.got, ['goat', 'cups']);
  // Told again, as on a new connection: it is still one present.
  assert.deepEqual(applyServerMsg(state, { t: 'wardrobe', wardrobe: WARDROBE, got: ['cups'] }, 0).got, ['goat', 'cups']);
  // One after the other, the first first, so that none is lost.
  assert.deepEqual(gotSeen(state).got, ['cups']);
  assert.deepEqual(gotSeen(gotSeen(state)).got, []);
  // The one that is on the table in front of them has been seen, wherever it stood.
  assert.deepEqual(gotSeen(state, 'cups').got, ['goat']);
});

test('a code for another phone, and what became of something that was given back, stay until they have been read', () => {
  let state = applyServerMsg(initialState('token'), { t: 'moveCode', code: 'ABCD-EFGH-JKLM' }, 0);
  assert.equal(state.moveCode, 'ABCD-EFGH-JKLM');
  state = applyServerMsg(state, { t: 'givenBack', item: 'rooster', how: 'by_hand' }, 0);
  assert.deepEqual(state.givenBack, { item: 'rooster', how: 'by_hand' });
  // Another player on this phone: none of it is theirs.
  state = applyServerMsg(state, { t: 'registered', token: 'other', player: { id: 'p2', name: 'Ben', chips: 1000, dailyAvailable: true } }, 0);
  assert.deepEqual([state.moveCode, state.givenBack, state.got, state.wardrobe], [null, null, [], null]);
});

test('what became of something that was given back is told once, not at every visit to the shop', () => {
  const state = applyServerMsg(initialState('token'), { t: 'givenBack', item: 'rooster', how: 'refunded' }, 0);
  assert.equal(givenBackSeen(state).givenBack, null);
});

test('chips that were filled up again are worth a word, once', () => {
  const low = applyServerMsg(initialState('t'), { t: 'welcome', player: { ...player, chips: 40 } }, 0);
  assert.equal(low.refilled, false);
  const filled = applyServerMsg(low, { t: 'player', player, refilled: true }, 0);
  assert.deepEqual([filled.player?.chips, filled.refilled], [1000, true]);
  // Any other news about the player leaves the word standing until it has been read.
  assert.equal(applyServerMsg(filled, { t: 'player', player: { ...player, chips: 900 } }, 0).refilled, true);
  assert.equal(refilledSeen(filled).refilled, false);
  // Somebody else on this phone has not been given anything.
  assert.equal(applyServerMsg(filled, { t: 'registered', token: 'u', player }, 0).refilled, false);
});

test('a table whose picture the phone has taken away for good is put up afresh, as it stands', () => {
  let state = applyServerMsg(seated(), { t: 'table', table: table({ seq: 40, view: { pot: 30 } }) }, 10_000);
  const before = tableKey(state);
  const after = tablePictureLost(state);
  assert.notEqual(tableKey(after), before, 'whoever draws it starts afresh');
  assert.deepEqual([after.table, after.tableResult, after.room], [state.table, state.tableResult, state.room], 'and nothing else has changed');
  // Without a table there is nothing to put up.
  state = resultCleared(applyServerMsg(state, { t: 'room', room: null }, 10_000));
  assert.equal(tablePictureLost(state), state);
});
