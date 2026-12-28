import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PLAIN } from '../shared/shop.ts';
import type { TableView } from '../shared/protocol.ts';
import { createApp } from './app.ts';
import { Client, FAST, withApp } from './test-client.ts';
import type { Till } from './till.ts';

const QUICK = { ...FAST, turnMsOverride: 60_000, pauseMsOverride: 30, requestsPerSecond: 500 };
const SELLER = { name: 'Ah Beng Trading', email: 'shop@example.com', phone: '+60 3-0000 0000', address: '1, Jalan Contoh' };
/** Takes no money: every order is paid as soon as the test says so. */
function pretendTill(): Till & { paid: Set<string> } {
  const paid = new Set<string>();
  const notice = (order: string) => ({ order, amount: 490, currency: 'MYR' as const, payment: `pay-${order}`, method: 'fpx' });
  return {
    seller: SELLER,
    paid,
    open: async (order) => ({ request: order.id, url: `https://pay.example/${order.id}` }),
    read: (body, headers) => (headers['hitpay-signature'] === 'right' ? notice(body.toString()) : undefined),
    ask: async (request) => (paid.has(request) ? notice(request) : null),
    refund: async () => 'refund-1',
  };
}
/** Passes until the session is over. */
function pass(client: Client) {
  const act = (table: TableView) => {
    if (table.ask !== null) client.send({ t: 'move', ask: table.ask, move: { t: 'pass' } });
    else if (table.nextAt !== null && !table.ready.includes(table.yourSeat)) client.send({ t: 'ready' });
  };
  client.onMessage = (msg) => msg.t === 'table' && act(msg.table);
}

test('a player is told what is theirs, and the others at the table see what they put on', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    const ben = await Client.register(port, 'Ben');
    const { wardrobe } = await ann.next('wardrobe');
    assert.deepEqual([wardrobe.worn, wardrobe.seller], [PLAIN, null]);
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    const { room } = await ann.next('room');
    await ben.join(room!.code);
    ann.send({ t: 'wear', item: 'mat' });
    assert.equal((await ann.next('wardrobe')).wardrobe.worn.back, 'mat');
    for (;;) {
      const seen = (await ben.next('room')).room!.seats[0]!;
      if (seen.look?.back !== 'mat') continue;
      assert.deepEqual(seen.look, { ...PLAIN, back: 'mat' });
      break;
    }
    assert.equal(await ann.errorFor({ t: 'wear', item: 'rooster' }), 'not_owned');
    assert.equal(await ann.errorFor({ t: 'wear', item: 'emperor' }), 'bad_message');
  });
});

test('bots have no look of their own', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    await ann.next('room');
    ann.send({ t: 'start' });
    const { room } = await ann.next('room');
    assert.deepEqual(room!.seats.map(({ kind, look }) => [kind, look !== undefined]), [['human', true], ['bot', false], ['bot', false], ['bot', false]]);
  });
});

test('sessions count, and what comes with them is told at once', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    pass(ann);
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    for (let round = 1; round <= 8; round++) {
      ann.send({ t: 'start' });
      await ann.next('tableOver', 20_000);
      ann.send({ t: 'resultSeen' });
      for (;;) {
        const { wardrobe, got } = await ann.next('wardrobe');
        if (wardrobe.played < round) continue;
        assert.deepEqual([wardrobe.played, got ?? []], [round, round === 8 ? ['goat'] : []]);
        break;
      }
    }
    ann.send({ t: 'wear', item: 'goat' });
    assert.equal((await ann.next('wardrobe')).wardrobe.worn.back, 'goat');
  });
});

test('buying: the page to pay on, the notice, and the thing is there', async () => {
  const till = pretendTill();
  await withApp({ ...QUICK, till }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    assert.deepEqual((await ann.next('wardrobe')).wardrobe.seller, SELLER);
    ann.send({ t: 'buy', item: 'rooster', currency: 'MYR' });
    const { url } = await ann.next('payAt');
    const order = url.split('/').at(-1)!;
    const post = (signature: string) => fetch(`http://127.0.0.1:${port}/pay/hitpay`, { method: 'POST', body: order, headers: { 'hitpay-signature': signature } });
    assert.equal((await post('wrong')).status, 400);
    assert.equal((await post('right')).status, 200);
    const { wardrobe, got } = await ann.next('wardrobe');
    assert.deepEqual([wardrobe.owned.includes('rooster'), got, wardrobe.returnable], [true, ['rooster'], ['rooster']]);
    ann.send({ t: 'giveBack', item: 'rooster' });
    assert.deepEqual(await ann.next('givenBack'), { t: 'givenBack', item: 'rooster', how: 'refunded' });
    assert.equal((await ann.next('wardrobe')).wardrobe.owned.includes('rooster'), false);
  });
});

test('back from paying before the notice: the server asks by itself', async () => {
  const till = pretendTill();
  await withApp({ ...QUICK, till }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.next('wardrobe');
    ann.send({ t: 'buy', item: 'rooster', currency: 'MYR' });
    const order = (await ann.next('payAt')).url.split('/').at(-1)!;
    till.paid.add(order);
    ann.send({ t: 'paidFor', order });
    assert.deepEqual((await ann.next('wardrobe')).got, ['rooster']);
  });
});

test('where nothing is for sale, a request to buy is refused, and a notice goes nowhere', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    assert.equal(await ann.errorFor({ t: 'buy', item: 'rooster', currency: 'MYR' }), 'not_selling');
    assert.equal((await fetch(`http://127.0.0.1:${port}/pay/hitpay`, { method: 'POST', body: 'x' })).status, 404);
  });
});

test('a code takes a player to another phone with everything they have, once', async () => {
  await withApp(QUICK, async (port) => {
    const ann = await Client.register(port, 'Ann');
    ann.send({ t: 'wear', item: 'mat' });
    ann.send({ t: 'claimDaily' });
    ann.send({ t: 'moveOut' });
    const { code: first } = await ann.next('moveCode');
    ann.send({ t: 'moveOut' });
    const { code } = await ann.next('moveCode');
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const phone = await Client.open(port);
    phone.send({ t: 'hello', v: 3 });
    assert.equal(await phone.errorFor({ t: 'moveIn', code: first }), 'move_code_wrong', 'only the last code counts');
    // As somebody writes it from a piece of paper.
    phone.send({ t: 'moveIn', code: ` ${code.toLowerCase().replaceAll('-', ' ')} ` });
    const { player, token } = await phone.next('registered');
    assert.deepEqual([player.id, player.name, player.chips], [ann.player.id, 'Ann', 1100]);
    assert.equal((await phone.next('wardrobe')).wardrobe.worn.back, 'mat');
    const again = await Client.resume(port, token);
    assert.equal(again.player.id, ann.player.id);
    const third = await Client.open(port);
    third.send({ t: 'hello', v: 3 });
    assert.equal(await third.errorFor({ t: 'moveIn', code }), 'move_code_wrong', 'it has been used');
  });
});

test('a page from before there were looks is not sent what it does not know', async () => {
  await withApp(QUICK, async (port) => {
    const old = await Client.register(port, 'Old', { version: 2 });
    old.send({ t: 'claimDaily' });
    await old.next('player');
    assert.ok(!old.seen.some(({ t }) => t === 'wardrobe'));
  });
});

test('while the data cannot be written, buying and giving back are refused, and the server goes on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'big2-test-'));
  const dbPath = join(dir, 'big2.db');
  const till = pretendTill();
  const app = createApp({ dbPath, ...QUICK, till, dbBusyMs: 20 });
  const port = await app.listen(0, '127.0.0.1');
  // Somebody else is writing: a backup, say, or the owner looking at the orders.
  const other = new DatabaseSync(dbPath);
  try {
    const ann = await Client.register(port, 'Ann');
    const pay = async (item: string) => {
      ann.send({ t: 'buy', item, currency: 'MYR' });
      const order = (await ann.next('payAt')).url.split('/').at(-1)!;
      await fetch(`http://127.0.0.1:${port}/pay/hitpay`, { method: 'POST', body: order, headers: { 'hitpay-signature': 'right' } });
      return order;
    };
    const order = await pay('rooster');

    other.exec('BEGIN IMMEDIATE');
    assert.equal(await ann.errorFor({ t: 'buy', item: 'batik', currency: 'MYR' }), 'pay_unavailable');
    assert.equal(await ann.errorFor({ t: 'giveBack', item: 'rooster' }), 'bad_message');
    ann.send({ t: 'paidFor', order });
    other.exec('ROLLBACK');

    // Nothing was half done: she still has it, and can still give it back.
    ann.send({ t: 'giveBack', item: 'rooster' });
    assert.deepEqual(await ann.next('givenBack'), { t: 'givenBack', item: 'rooster', how: 'refunded' });
    assert.equal(await ann.chips(), 1000);
  } finally {
    other.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('what is put on in the middle of a game has been used, and can no longer be given back', async () => {
  const till = pretendTill();
  await withApp({ ...QUICK, till }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.next('wardrobe');
    ann.send({ t: 'buy', item: 'rooster', currency: 'MYR' });
    const order = (await ann.next('payAt')).url.split('/').at(-1)!;
    await fetch(`http://127.0.0.1:${port}/pay/hitpay`, { method: 'POST', body: order, headers: { 'hitpay-signature': 'right' } });
    assert.deepEqual((await ann.next('wardrobe')).wardrobe.returnable, ['rooster']);
    /** Puts this on, and says what can be given back after that. */
    const wear = async (item: string) => {
      ann.send({ t: 'wear', item });
      for (;;) {
        const { wardrobe } = await ann.next('wardrobe');
        if (wardrobe.worn.back === item) return wardrobe.returnable;
      }
    };
    ann.send({ t: 'createRoom', game: 'gate', options: {} });
    await ann.next('room');
    // Trying it on while the table waits is not using it.
    assert.deepEqual(await wear('rooster'), ['rooster']);
    assert.deepEqual(await wear('nyonya'), ['rooster']);
    ann.send({ t: 'start' });
    await ann.next('table');
    // She sat down in the plain look. From here on the others at the table see the new one.
    assert.deepEqual(await wear('rooster'), []);
    assert.equal(await ann.errorFor({ t: 'giveBack', item: 'rooster' }), 'not_returnable');
  });
});

test('somebody who paid and whose payment was never told of has the thing when they come back', async () => {
  const till = pretendTill();
  await withApp({ ...QUICK, till }, async (port) => {
    const ann = await Client.register(port, 'Ann');
    await ann.next('wardrobe');
    ann.send({ t: 'buy', item: 'rooster', currency: 'MYR' });
    const order = (await ann.next('payAt')).url.split('/').at(-1)!;
    // She pays. The notice is lost on the way, and she closes the page instead of coming back through it.
    till.paid.add(order);
    ann.close();
    const back = await Client.resume(port, ann.token);
    for (;;) {
      const { wardrobe, got } = await back.next('wardrobe');
      if (!wardrobe.owned.includes('rooster')) continue;
      assert.deepEqual(got, ['rooster']);
      break;
    }
  });
});
