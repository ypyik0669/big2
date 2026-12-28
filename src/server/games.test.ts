import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GateView } from '../games/gate/index.ts';
import { gate } from '../games/gate/index.ts';
import { my3, type MahjongView } from '../games/mahjong/index.ts';
import type { TableView } from '../shared/protocol.ts';
import type { AppOptions } from './app.ts';
import { commitOf, keystream } from './deal.ts';
import { Client, FAST, withApp } from './test-client.ts';

/** Bots and pauses are quick, and people have all the time in the world. */
const QUICK: Partial<AppOptions> = { ...FAST, turnMsOverride: 60_000, pauseMsOverride: 30 };

/** Two people at a new table for this game: Ann hosts. */
async function twoAt(port: number, game: 'gate' | 'my3' | 'sg4', options: object = {}) {
  const ann = await Client.register(port, 'Ann');
  const ben = await Client.register(port, 'Ben');
  ann.send({ t: 'createRoom', game, options });
  const { room } = await ann.next('room');
  await ben.join(room!.code);
  return { ann, ben, code: room!.code };
}
/** A simple answer for whoever is asked. */
function simpleMove({ game, view }: TableView): unknown {
  if (game === 'gate') return { t: 'pass' };
  const { can } = view as MahjongView;
  if (can!.win) return { t: 'win' };
  if (can!.pass) return { t: 'pass' };
  return can!.discard.length > 0 ? { t: 'discard', tile: can!.discard.at(-1) } : { t: 'layFei' };
}
/** Answers every question from now on, and is always ready to go on. */
function play(client: Client) {
  const act = (table: TableView) => {
    if (table.ask !== null) client.send({ t: 'move', ask: table.ask, move: simpleMove(table) });
    else if (table.nextAt !== null && !table.ready.includes(table.yourSeat)) client.send({ t: 'ready' });
  };
  client.onMessage = (msg) => {
    if (msg.t === 'table') act(msg.table);
  };
  const latest = client.seen.findLast((msg) => msg.t === 'table');
  if (latest?.t === 'table') act(latest.table);
}
/** Reads until this player is asked something. */
async function asked(client: Client): Promise<TableView & { ask: number }> {
  for (;;) {
    const { table } = await client.next('table');
    if (table.ask !== null) return table as TableView & { ask: number };
  }
}

test('a host picks a game, and the table has as many seats as it takes', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const host = async (game: 'gate' | 'my3' | 'sg4' | undefined, options: object) => {
      ann.send({ t: 'createRoom', game, options });
      const { room } = await ann.next('room');
      ann.send({ t: 'leaveRoom', waiting: true });
      assert.equal((await ann.next('room')).room, null);
      return [room!.game, room!.seats.length];
    };
    assert.deepEqual(await host('gate', {}), ['gate', 8]);
    assert.deepEqual(await host('my3', { hands: 8 }), ['my3', 3]);
    assert.deepEqual(await host('sg4', {}), ['sg4', 4]);
    // An older page does not say which game: it knows only one.
    assert.deepEqual(await host(undefined, { timerSec: 20, rules: { flushCompare: 'suit', passRule: 'reenter' } }), ['big2', 4]);
    assert.equal(await ann.errorFor({ t: 'createRoom', game: 'chess' as never, options: {} }), 'bad_message');
    assert.equal(await ann.errorFor({ t: 'createRoom', game: 'constructor' as never, options: {} }), 'bad_message');
  });
});

for (const game of ['gate', 'my3', 'sg4'] as const) {
  test(`two people and bots play ${game} to the end: the pool is paid out and no chips appear or vanish`, async () => {
    await withApp(QUICK, async (port) => {
      const { ann, ben } = await twoAt(port, game);
      play(ann);
      play(ben);
      ann.send({ t: 'start' });
      const [{ result }, other] = [await ann.next('tableOver', 20_000), await ben.next('tableOver', 20_000)];
      assert.equal(result.game, game);
      assert.equal(result.seats.length, game === 'my3' ? 3 : 4);
      assert.equal(result.pool, 200);
      assert.equal(result.paid.reduce((a, b) => a + b, 0), 200);
      // The better placed of the two people has it, however well the bots did.
      const best = Math.min(result.places[0]!, result.places[1]!);
      for (const seat of [0, 1]) assert.equal(result.paid[seat]! > 0, result.places[seat] === best);
      assert.equal(result.yourDelta, result.paid[0]! - 100);
      assert.equal(other.result.yourDelta, result.paid[1]! - 100);
      // Both sit at the table again, with the fee for the next round held.
      assert.equal((await ann.chips()) + (await ben.chips()), 2000 - 200);
      const { room } = ann.seen.findLast((msg) => msg.t === 'room') as Extract<(typeof ann.seen)[number], { t: 'room' }>;
      assert.deepEqual([room!.phase, room!.round, room!.seats.filter((seat) => seat.kind === 'human').length], ['waiting', 2, 2]);
      assert.equal(room!.seats.length, { gate: 8, my3: 3, sg4: 4 }[game]);
    });
  });
}

test('nobody is sent another player’s tiles before the hand is over', async () => {
  await withApp(QUICK, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    play(ann);
    play(ben);
    // What each of them is shown, in the order in which it arrives. Their counts of what has happened are their own, so it is the moment that pairs them.
    let his: MahjongView | null = null;
    let compared = 0;
    const [herPlay, hisPlay] = [ann.onMessage!, ben.onMessage!];
    ben.onMessage = (msg) => {
      if (msg.t === 'table') his = msg.table.view as MahjongView;
      hisPlay(msg);
    };
    ann.onMessage = (msg) => {
      herPlay(msg);
      if (msg.t !== 'table') return;
      const view = msg.table.view as MahjongView;
      if (!his || his.hand !== view.hand || his.hands || view.hands) return;
      const text = JSON.stringify({ ...view, pool: [], melds: [], bonus: [], offer: null });
      for (const tile of his.yourHand) assert.ok(!view.yourHand.includes(tile), text);
      assert.ok(!text.includes('claims') && !text.includes('answers'));
      compared++;
    };
    ann.send({ t: 'start' });
    await Promise.all([ann.next('tableOver', 20_000), ben.next('tableOver', 20_000)]);
    assert.ok(compared > 20, `${compared}`);
  });
});

test('a question has a number, and an answer to an old one changes nothing', async () => {
  await withApp(QUICK, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    play(ben);
    ann.send({ t: 'start' });
    let table = await asked(ann);
    // Whether she wants somebody's tile can be settled by what another player says, and her question is gone with it.
    // Asked that, she says no, until it is her turn: then nobody but her can end the question.
    while ((table.view as MahjongView).phase === 'claim') {
      ann.send({ t: 'move', ask: table.ask, move: { t: 'pass' } });
      table = await asked(ann);
    }
    assert.equal(await ann.errorFor({ t: 'move', ask: table.ask - 1, move: simpleMove(table) }), 'stale_seq');
    assert.equal(await ann.errorFor({ t: 'move', ask: table.ask, move: { t: 'discard', tile: 9999 } }), 'not_allowed');
    assert.equal(await ann.errorFor({ t: 'move', ask: table.ask, move: 'win' }), 'bad_message');
    assert.equal(await ann.errorFor({ t: 'move', ask: 'x' as never, move: null }), 'bad_message');
    assert.equal(await ann.errorFor({ t: 'play', seq: 0, cards: [0] }), 'bad_message');
    // It was still her turn all along.
    ann.send({ t: 'move', ask: table.ask, move: simpleMove(table) });
    for (;;) {
      const { table: next } = await ann.next('table');
      if (next.ask !== table.ask) return assert.ok(next.seq > table.seq);
    }
  });
});

test('somebody who says nothing is played for, and somebody who comes back finds the table as it is', async () => {
  await withApp({ ...QUICK, turnMsOverride: 120 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    ann.send({ t: 'start' });
    const first = await asked(ann);
    const { table } = await ann.next('table');
    assert.ok(table.seq > first.seq, 'the server went on for her');
    ben.close();
    const back = await Client.resume(port, ben.token);
    const again = (await back.next('table')).table;
    assert.deepEqual(again.events, [], 'nothing to be animated: it is not known what he has seen');
    assert.equal((again.view as MahjongView).yourSeat, 1);
  });
});

test('after a hand everyone may look, and it goes on as soon as all are ready', async () => {
  await withApp({ ...QUICK, pauseMsOverride: 60_000 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    const between = async (client: Client) => {
      for (;;) {
        const { table } = await client.next('table', 20_000);
        if (table.nextAt !== null) return table;
        if (table.ask !== null) client.send({ t: 'move', ask: table.ask, move: simpleMove(table) });
      }
    };
    ann.send({ t: 'start' });
    const [hers, his] = await Promise.all([between(ann), between(ben)]);
    assert.equal((hers.view as MahjongView).phase, 'deal');
    assert.ok(hers.nextAt! > hers.serverNow);
    ann.send({ t: 'ready' });
    const waiting = (await ben.next('table')).table;
    assert.deepEqual([waiting.ready, waiting.events, waiting.seq], [[0], [], his.seq]);
    ben.send({ t: 'ready' });
    // The second hand comes at once. One time in a few hundred it is over as it is dealt, with tiles that win by
    // themselves, and then everyone may look again: so it is the hand that is waited for, not somebody's turn.
    for (;;) {
      const { table } = await ben.next('table');
      if (table.events.some((event) => (event as { type: string; hand?: number }).type === 'deal' && (event as { hand: number }).hand === 2)) return;
      assert.deepEqual([(table.view as MahjongView).phase, table.events], ['deal', []], 'until then only who is ready changes');
    }
  });
});

test('nobody has to wait for somebody who is not there', async () => {
  await withApp({ ...QUICK, pauseMsOverride: 60_000, awayTurnMs: 5 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    ann.send({ t: 'start' });
    await ann.next('table');
    ben.close();
    play(ann);
    assert.ok((await ann.next('tableOver', 20_000)).result);
  });
});

test('when everybody leaves, the table is gone and the fees come back, also between two hands', async () => {
  await withApp({ ...QUICK, pauseMsOverride: 60_000 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    let done = 0;
    await new Promise<void>((resolve) => {
      for (const client of [ann, ben])
        client.onMessage = (msg) => {
          if (msg.t !== 'table') return;
          if (msg.table.ask !== null) client.send({ t: 'move', ask: msg.table.ask, move: simpleMove(msg.table) });
          else if (msg.table.nextAt !== null && ++done === 2) resolve();
        };
      ann.send({ t: 'start' });
    });
    ann.onMessage = ben.onMessage = null;
    ann.send({ t: 'leaveRoom' });
    ben.send({ t: 'leaveRoom' });
    await new Promise((later) => setTimeout(later, 40));
    assert.deepEqual([await ann.chips(), await ben.chips()], [1000, 1000]);
  });
});

test('one of two leaves: a bot plays on, and the pool goes to the one who stayed', async () => {
  await withApp(QUICK, async (port) => {
    const { ann, ben } = await twoAt(port, 'gate');
    ann.send({ t: 'start' });
    await ann.next('table');
    ben.send({ t: 'leaveRoom' });
    play(ann);
    const { result } = await ann.next('tableOver', 20_000);
    assert.deepEqual([result.paid[0], result.yourDelta], [200, 100]);
    assert.equal(await ben.chips(), 900);
  });
});

test('a table for eight takes eight people and needs no bots then', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    const { room } = await ann.next('room');
    const others = await Promise.all(Array.from({ length: 7 }, (_, i) => Client.register(port, `P${i}`)));
    for (const other of others) await other.join(room!.code);
    const late = await Client.register(port, 'Late');
    assert.equal(await late.errorFor({ t: 'joinRoom', code: room!.code }), 'room_full');
    ann.send({ t: 'start' });
    const { table } = await ann.next('table');
    assert.equal((table.view as GateView).points.length, 8);
    const seated = ann.seen.findLast((msg) => msg.t === 'room');
    assert.ok(seated?.t === 'room' && seated.room!.seats.every((seat) => seat.kind === 'human'));
  });
});

test('five of eight leave in the middle of it: bots play on for them, and the pool goes to somebody who is still there', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    const { room } = await ann.next('room');
    const others = await Promise.all(Array.from({ length: 7 }, (_, i) => Client.register(port, `P${i}`)));
    for (const other of others) await other.join(room!.code);
    ann.send({ t: 'start' });
    await ann.next('table');
    for (const leaver of others.slice(2)) leaver.send({ t: 'leaveRoom' });
    const stayed = [ann, others[0]!, others[1]!];
    for (const client of stayed) play(client);
    const { result } = await ann.next('tableOver', 20_000);
    assert.equal(result.pool, 800);
    assert.equal(result.paid.reduce((sum, paid) => sum + paid, 0), 800);
    result.paid.forEach((paid, seat) => paid > 0 && assert.equal(result.seats[seat]!.kind, 'human'));
    const chips = await Promise.all([...stayed, ...others.slice(2)].map((client) => client.chips()));
    assert.deepEqual(chips.slice(3), [900, 900, 900, 900, 900], 'whoever leaves leaves the fee');
    // The three who stayed sit at the table for the next round already, and it holds their fees.
    assert.equal(chips.reduce((sum, held) => sum + held, 0), 8000 - 300);
  });
});

test('what the hand does with the sling is passed on to the others, and only by whoever is on', async () => {
  await withApp(QUICK, async (port) => {
    const { ann, ben } = await twoAt(port, 'gate');
    ann.send({ t: 'start' });
    const table = (await ann.next('table')).table;
    const [on, off] = table.turn === 0 ? [ann, ben] : table.turn === 1 ? [ben, ann] : [null, null];
    if (!on || !off) return;
    off.send({ t: 'gesture', at: 0.3 });
    on.send({ t: 'gesture', at: 7 });
    assert.deepEqual(await off.next('gesture'), { t: 'gesture', seat: table.turn, at: 1 });
    assert.ok(!on.seen.some((msg) => msg.t === 'gesture'));
  });
});

test('a page that knows only Big 2 is not let in to another game', async () => {
  await withApp(QUICK, async (port) => {
    const { code } = await twoAt(port, 'gate');
    const old = await Client.register(port, 'Old', { version: undefined });
    assert.equal(await old.errorFor({ t: 'joinRoom', code }), 'bad_message');
  });
});

test('the deals can be checked afterwards: the seed matches the commitment and brings the same tiles', async () => {
  await withApp(QUICK, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    play(ann);
    play(ben);
    ann.send({ t: 'start' });
    const { table } = await ann.next('table');
    const { result } = await ann.next('tableOver', 20_000);
    assert.equal(result.commit, table.commit);
    assert.equal(commitOf(Buffer.from(result.seed, 'hex')), table.commit);
    const again = my3.deal(my3.create(my3.readOptions({}), 3), keystream(Buffer.from(result.seed, 'hex')));
    assert.deepEqual(again.hands[0], (table.view as MahjongView).yourHand);
  });
});

test('a result that was missed is told again', async () => {
  await withApp({ ...QUICK, awayTurnMs: 2 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'gate');
    play(ann);
    ann.send({ t: 'start' });
    await ben.next('table');
    ben.close();
    await ann.next('tableOver', 20_000);
    const back = await Client.resume(port, ben.token);
    assert.equal((await back.next('tableOver')).result.yourSeat, 1);
    back.send({ t: 'resultSeen' });
    back.close();
    const third = await Client.resume(port, ben.token);
    await third.next('room');
    assert.ok(!third.seen.some((msg) => msg.t === 'tableOver'));
  });
});

test('In-Between: bots join until there are four', async () => {
  await withApp(QUICK, async (port) => {
    const { ann } = await twoAt(port, 'gate');
    ann.send({ t: 'start' });
    const { table } = await ann.next('table');
    assert.equal((table.view as GateView).points.length, gate.seats.fillTo);
  });
});

test('nobody’s clock runs while the table is still showing what has just happened', async () => {
  await withApp({ ...QUICK, showMsOverride: 120 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'gate');
    ann.send({ t: 'start' });
    const first = await Promise.race([asked(ann), asked(ben)]);
    const toLook = first.since! - first.serverNow;
    // A clock may tick between the two.
    assert.ok(toLook <= 120 && toLook > 80, `${toLook} ms to look`);
    assert.equal(first.deadline! - first.since!, 60_000);
    // Bots look too before they move.
    let last = 0;
    const gaps: number[] = [];
    ann.onMessage = (msg) => {
      if (msg.t !== 'table') return;
      if (msg.table.ask !== null) ann.send({ t: 'move', ask: msg.table.ask, move: { t: 'pass' } });
      const seat = msg.table.turn;
      if (last && seat !== null) gaps.push(Date.now() - last);
      last = seat !== null && seat > 1 ? Date.now() : 0;
    };
    play(ben);
    if (first.yourSeat === 0) ann.send({ t: 'move', ask: first.ask, move: { t: 'pass' } });
    // Three moves of bots are enough. Now and then a bot takes the whole pot before that, and the session is over.
    const over = () => ann.seen.some((msg) => msg.t === 'tableOver');
    for (const end = Date.now() + 15_000; gaps.length < 3 && !over(); ) {
      assert.ok(Date.now() < end, `the table stands still after ${gaps.length} moves of bots`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(gaps.length > 0 && Math.min(...gaps) >= 110, `${gaps}`);
  });
});

test('the time to look at a hand begins once its end has been shown', async () => {
  await withApp({ ...QUICK, pauseMsOverride: 500, showMsOverride: 200 }, async (port) => {
    // At the gate a lap is four answers long. An answer counts from when its question has been shown, so a whole
    // hand of mahjong at this pace would take ten seconds, and say nothing more about the pause after it.
    const { ann, ben } = await twoAt(port, 'gate');
    // They answer, but do not say that they have seen enough.
    for (const client of [ann, ben])
      client.onMessage = (msg) => {
        if (msg.t === 'table' && msg.table.ask !== null) client.send({ t: 'move', ask: msg.table.ask, move: simpleMove(msg.table) });
      };
    ann.send({ t: 'start' });
    for (;;) {
      const { table } = await ann.next('table', 20_000);
      if (table.nextAt === null) continue;
      const left = table.nextAt - table.serverNow;
      // A clock may tick between the two.
      assert.ok(left <= 700 && left > 650, `${left} ms left`);
      break;
    }
  });
});

/** Everything a table message says, apart from the clock on the wall and the count of what has happened. */
const saidIn = ({ serverNow: _, seq: __, events: ___, view, ...rest }: TableView): string => JSON.stringify({ ...rest, view: { ...(view as object), seq: undefined } });
const tablesOf = (client: Client): TableView[] => client.seen.flatMap((msg) => (msg.t === 'table' ? [msg.table] : []));

test('mahjong: what one player is sent does not tell who else has been asked about a tile', async () => {
  // Whoever has dropped off is played for at once, or four hands of it would take seconds.
  await withApp({ ...QUICK, awayTurnMs: 5 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'my3');
    play(ann);
    // He answers until he is asked, in secret, whether he wants somebody's tile. Then his line drops, and he is played for.
    let droppedAtAQuestion = false;
    ben.onMessage = (msg) => {
      if (msg.t !== 'table' || droppedAtAQuestion) return;
      const { ask, nextAt, ready, yourSeat, view } = msg.table;
      if (ask !== null && (view as MahjongView).phase === 'claim') {
        droppedAtAQuestion = true;
        return ben.close();
      }
      if (ask !== null) ben.send({ t: 'move', ask, move: simpleMove(msg.table) });
      else if (nextAt !== null && !ready.includes(yourSeat)) ben.send({ t: 'ready' });
    };
    ann.send({ t: 'start' });
    await ann.next('tableOver', 30_000);
    assert.ok(droppedAtAQuestion, 'he should have been asked about a tile at least once');

    const hers = tablesOf(ann);
    // Her questions are numbered for her alone: a gap would say that somebody else had been asked in between.
    const asks = [...new Set(hers.flatMap(({ ask }) => (ask === null ? [] : [ask])))];
    assert.deepEqual(asks, asks.map((_, i) => i + 1));
    // She is never told that something has happened which she cannot see: not by a message, and not by a count that skips.
    const about = hers.map(saidIn);
    const nothing = hers.filter((table, i) => i > 0 && table.events.length === 0 && about[i] === about[i - 1]);
    assert.equal(nothing.length, 0, `${nothing.length} of ${hers.length} messages told her nothing she could see`);
    for (const [i, table] of hers.entries()) if (i > 0) assert.ok(table.seq === hers[i - 1]!.seq || table.seq === hers[i - 1]!.seq + 1, `${hers[i - 1]!.seq} then ${table.seq}`);
    // Nor does the game's own count come through with what she is shown.
    for (const table of hers) assert.equal((table.view as { seq: number }).seq, table.seq);
  });
});

/** Waits until this is so. It only looks at what has arrived, and takes nothing out of anybody's queue. */
async function until<T>(look: () => T | undefined | null | false, what: string, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const found = look();
    if (found) return found;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error(`it never came about: ${what}`);
}

test('an answer that comes before the clock has started is taken, and counts from that start', async () => {
  await withApp({ ...QUICK, showMsOverride: 300 }, async (port) => {
    const { ann, ben } = await twoAt(port, 'gate');
    ann.send({ t: 'start' });
    const answered = new Set<number>();
    for (;;) {
      // Whoever of the two is asked next does not wait for the table to have shown what happened: a page that was asleep, say.
      const { on, off, table } = await until(() => {
        for (const [on, off] of [[ann, ben], [ben, ann]] as const) {
          const table = tablesOf(on).at(-1);
          if (table && table.ask !== null && !answered.has(table.seq * 2 + table.yourSeat)) return { on, off, table };
        }
        return null;
      }, 'one of the two is asked');
      answered.add(table.seq * 2 + table.yourSeat);
      const early = table.since! - Date.now() > 100;
      on.send({ t: 'move', ask: table.ask!, move: { t: 'pass' } });
      // On a busy machine the question may have been seen too late to be early. Then it is the next one.
      if (!early) continue;
      const passed = await until(() => tablesOf(off).find(({ serverNow, events }) => serverNow >= table.serverNow && (events[0] as { type?: string; seat?: number } | undefined)?.type === 'pass' && (events[0] as { seat: number }).seat === table.yourSeat), 'the answer is carried out');
      assert.ok(passed.serverNow >= table.since!, `it went on ${table.since! - passed.serverNow} ms before the clock started`);
      assert.ok(!on.seen.some((msg) => msg.t === 'error'), 'and nothing was refused');
      return;
    }
  });
});
