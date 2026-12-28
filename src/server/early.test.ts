/**
 * Answers that come before the clock of their question has started. They are taken, and count from that start:
 * nobody gets ahead by not waiting for the table to have shown the deal. Among them, the order in which they came decides.
 *
 * The tables are called directly here. Over two connections, which of two messages is read first is not certain.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NiuniuView } from '../games/niuniu/index.ts';
import { bestArrangement } from '../games/niuniu/niuniu.ts';
import type { ServerMsg, TableView } from '../shared/protocol.ts';
import { openLedger } from './ledger.ts';
import { GameServer } from './rooms.ts';
import { openWardrobe } from './wardrobe.ts';

const ANN = { id: 'ann', name: 'Ann' };
const BEN = { id: 'ben', name: 'Ben' };
/** How long the table shows a deal before anybody's clock starts. */
const SHOW_MS = 80;

/** Ann and Ben at a table of Niu Niu, where the first to find a passport gets a point for it. Two bots sit with them. */
function niuniu() {
  const sent: Record<string, ServerMsg[]> = { ann: [], ben: [] };
  const game = new GameServer({
    ledger: openLedger(':memory:'),
    wardrobe: openWardrobe(':memory:'),
    tellWardrobe: () => {},
    send: (player, msg) => void sent[player]?.push(msg),
    isOnline: () => true,
    now: Date.now,
    // The bots take their time, so that being first is between the two people.
    botDelayMs: [30, 40],
    turnMsOverride: 60_000,
    awayTurnMs: 60_000,
    waitingGraceMs: 60_000,
    moveRateLimitMs: 0,
    showMsOverride: SHOW_MS,
    // The next round comes when both have said that they have seen enough.
    pauseMsOverride: 60_000,
  });
  for (const player of [ANN, BEN]) {
    game.grantSignup(player.id);
    game.connected(player);
  }
  game.createRoom(ANN, 'niuniu', {});
  const told = sent.ann!.findLast((msg) => msg.t === 'room');
  game.joinRoom(BEN, told?.t === 'room' ? told.room!.code : '', true);
  game.start(ANN);
  const tables = (player: { id: string }): TableView[] => sent[player.id]!.flatMap((msg) => (msg.t === 'table' ? [msg.table] : []));
  const errors = (player: { id: string }): string[] => sent[player.id]!.flatMap((msg) => (msg.t === 'error' ? [msg.code] : []));
  /** The best this player can say about their five cards, and whether that is a passport. */
  const answerOf = (table: TableView) => {
    const { yourHand, options } = table.view as NiuniuView;
    const { cards, rank } = bestArrangement(yourHand, options);
    return rank.kind === 'none' ? { passport: false, move: { t: 'none' } } : { passport: true, move: { t: 'passport', cards: cards.slice(0, 3) } };
  };
  /** Waits until the hands of this round lie open, and gives what it ended with. */
  const endOf = async (round: number) => {
    for (let i = 0; i < 1000; i++) {
      const { last } = tables(ANN).at(-1)!.view as NiuniuView;
      if (last?.round === round) return last;
      await new Promise((done) => setTimeout(done, 5));
    }
    throw new Error(`round ${round} never ended`);
  };
  return { game, tables, errors, answerOf, endOf };
}

test('of answers that come early, the one that came first is first', async () => {
  const { game, tables, errors, answerOf, endOf } = niuniu();
  try {
    let judged = 0;
    for (let round = 1; ; round++) {
      // Both are asked with the deal. He answers before she does, and both before any clock has started.
      const [hers, his] = [tables(ANN).at(-1)!, tables(BEN).at(-1)!];
      assert.deepEqual([(his.view as NiuniuView).round, his.yourSeat, hers.yourSeat], [round, 1, 0]);
      assert.ok(his.ask !== null && hers.ask !== null && his.since! > Date.now());
      const [he, she] = [answerOf(his), answerOf(hers)];
      const before = tables(ANN).length;
      game.answer(BEN, { ask: his.ask, move: he.move });
      game.answer(ANN, { ask: hers.ask, move: she.move });
      const early = Date.now() < his.since!;
      // Nothing has come of it yet: nobody is told anything.
      if (early) assert.equal(tables(ANN).length, before);

      const last = await endOf(round);
      // What she is told of his answer, she is told once his clock has started.
      const told = tables(ANN).find(({ serverNow, events }) => serverNow >= his.serverNow && events.some((event) => (event as { type: string; seat?: number }).type === 'ready' && (event as { seat: number }).seat === 1))!;
      assert.ok(told.serverNow >= his.since!, `his answer went through ${his.since! - told.serverNow} ms before his clock started`);
      const first = last.payments.find(({ why }) => why === 'first')?.to ?? null;
      // On a machine that stood still for a moment the answers were not early after all. They were in this order all the same.
      if (he.passport) assert.equal(first, 1, 'he was first');
      else if (she.passport) assert.equal(first, 0, 'of the two, only she had a passport');
      if (early && (he.passport || she.passport)) judged++;
      if (judged >= 2 || round === (his.view as NiuniuView).rounds) break;
      game.ready(ANN);
      game.ready(BEN);
    }
    assert.ok(judged > 0, 'at least one round should have shown it');
    assert.deepEqual([errors(ANN), errors(BEN)], [[], []], 'and nothing was refused');
  } finally {
    game.close();
  }
});

test('an early answer is looked at when it comes: what is no answer is refused at once, and a second one changes nothing', async () => {
  const { game, tables, errors, answerOf, endOf } = niuniu();
  try {
    const his = tables(BEN).at(-1)!;
    assert.ok(his.since! > Date.now());
    // Three times the same card is no passport, whenever it is said.
    game.answer(BEN, { ask: his.ask, move: { t: 'passport', cards: [0, 0, 0] } });
    assert.deepEqual(errors(BEN), ['not_allowed']);
    // His real answer, and then, from a finger in a hurry, others: the first one stands, and the rest is not looked at.
    const { passport, move } = answerOf(his);
    game.answer(BEN, { ask: his.ask, move });
    game.answer(BEN, { ask: his.ask, move });
    game.answer(BEN, { ask: his.ask, move: { t: 'passport', cards: [0, 0, 0] } });
    game.answer(ANN, { ask: tables(ANN).at(-1)!.ask, move: answerOf(tables(ANN).at(-1)!).move });
    const { hands } = await endOf(1);
    assert.equal(hands[1]!.rank.kind !== 'none', passport);
    assert.deepEqual(errors(BEN), ['not_allowed']);
  } finally {
    game.close();
  }
});

test('an early answer of somebody who has left the table in the meantime is dropped', async () => {
  const { game, tables, errors, answerOf, endOf } = niuniu();
  try {
    const his = tables(BEN).at(-1)!;
    game.answer(BEN, { ask: his.ask, move: answerOf(his).move });
    game.leaveRoom(BEN, false);
    game.answer(ANN, { ask: tables(ANN).at(-1)!.ask, move: answerOf(tables(ANN).at(-1)!).move });
    // The round ends without him: a bot has his seat, and answers for itself.
    await endOf(1);
    assert.deepEqual([errors(ANN), errors(BEN)], [[], []]);
  } finally {
    game.close();
  }
});
