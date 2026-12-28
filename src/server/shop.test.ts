import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createShop, type Shop } from './shop.ts';
import { tillFrom } from './till.ts';
import { openWardrobe, type Wardrobe } from './wardrobe.ts';

const SALT = 'the salt of the notices';
const SELLER = { SELLER_NAME: 'Ah Beng Trading', SELLER_EMAIL: 'shop@example.com', SELLER_PHONE: '+60 3-0000 0000', SELLER_ADDRESS: '1, Jalan Contoh, 50000 Kuala Lumpur' };

interface Asked {
  method: string;
  path: string;
  headers: Record<string, unknown>;
  body: string;
}
/** Stands in for HitPay: writes down what it is asked, and answers as its documentation says. */
async function withHitPay(run: (ends: { shop: Shop; wardrobe: Wardrobe; asked: Asked[]; told: string[]; state: { status: string; method: string; refuse: boolean }; clock: { now: number } }) => Promise<void>) {
  const asked: Asked[] = [];
  const state = { status: 'pending', method: 'fpx', refuse: false };
  const clock = { now: Date.now() };
  let last: Record<string, string> = {};
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (part) => (body += part)).on('end', () => {
      asked.push({ method: req.method!, path: req.url!, headers: req.headers, body });
      const answer = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (state.refuse) return answer(422, { message: 'no' });
      if (req.method === 'POST' && req.url === '/v1/payment-requests') {
        last = Object.fromEntries(new URLSearchParams(body));
        return answer(200, { id: 'req-1', url: 'https://pay.example/req-1/checkout', status: 'pending', ...last });
      }
      if (req.method === 'POST' && req.url === '/v1/refund') return answer(200, { id: 'refund-1', status: 'succeeded' });
      return answer(200, notice(last.reference_number!, { status: state.status, method: state.method, amount: last.amount, currency: last.currency }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const wardrobe = openWardrobe(':memory:');
  const told: string[] = [];
  const env = { ...SELLER, HITPAY_KEY: 'key-1', HITPAY_SALT: SALT, HITPAY_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, PUBLIC_URL: 'https://big2.example' };
  const shop = createShop({ wardrobe, till: tillFrom(env), now: () => clock.now, tell: (player) => told.push(player) });
  try {
    await run({ shop, wardrobe, asked, told, state, clock });
  } finally {
    server.close();
  }
}
const notice = (order: string, { status = 'completed', amount = '12.90', currency = 'MYR', method = 'fpx' } = {}) => ({
  id: 'req-1', amount, currency: currency.toLowerCase(), status, reference_number: order,
  payments: status === 'completed' ? [{ id: 'pay-1', status: 'succeeded', amount, currency: currency.toLowerCase(), payment_type: method }] : [],
});
const signed = (value: unknown, salt = SALT) => {
  const body = Buffer.from(JSON.stringify(value));
  return [body, { 'hitpay-signature': createHmac('sha256', salt).update(body).digest('hex'), 'hitpay-event-object': 'payment_request', 'hitpay-event-type': 'completed' }] as const;
};
const orderIn = (asked: Asked[]) => new URLSearchParams(asked.find(({ path }) => path === '/v1/payment-requests')!.body).get('reference_number')!;

test('buying opens a page at HitPay, with the price, what it is, and nothing about the player', async () => {
  await withHitPay(async ({ shop, asked }) => {
    assert.deepEqual(await shop.buy('ann', 'durian', 'MYR'), { url: 'https://pay.example/req-1/checkout' });
    const [{ method, path, headers, body }] = asked as [Asked];
    assert.deepEqual([method, path, headers['x-business-api-key'], headers['content-type']], ['POST', '/v1/payment-requests', 'key-1', 'application/x-www-form-urlencoded']);
    const fields = Object.fromEntries(new URLSearchParams(body));
    assert.deepEqual([fields.amount, fields.currency, fields.allow_repeated_payments], ['12.90', 'MYR', 'false']);
    // What the buyer reads there is what the shop called it.
    assert.equal(fields.purpose, 'Table look: Falling durian');
    assert.match(fields.redirect_url!, /^https:\/\/big2\.example\/\?paid=/);
    assert.doesNotMatch(body, /ann/, 'the player is not named');
  });
});

test('two quick taps open one page', async () => {
  await withHitPay(async ({ shop, asked }) => {
    const urls = await Promise.all([shop.buy('ann', 'durian', 'MYR'), shop.buy('ann', 'durian', 'MYR')]);
    assert.deepEqual(urls[0], urls[1]);
    assert.equal(asked.length, 1);
  });
});

test('a signed notice gives the thing, once, and tells the player', async () => {
  await withHitPay(async ({ shop, wardrobe, asked, told }) => {
    await shop.buy('ann', 'durian', 'MYR');
    const order = orderIn(asked);
    assert.equal(await shop.notice(...signed(notice(order))), true);
    assert.ok(wardrobe.of('ann').owned.includes('durian'));
    assert.deepEqual(told, ['ann']);
    assert.equal(await shop.notice(...signed(notice(order))), true, 'told again: that is fine too');
    assert.deepEqual(told, ['ann']);
  });
});

test('a notice that is not from HitPay, or is about too little money, gives nothing', async () => {
  await withHitPay(async ({ shop, wardrobe, asked }) => {
    await shop.buy('ann', 'durian', 'MYR');
    const order = orderIn(asked);
    assert.equal(await shop.notice(...signed(notice(order), 'another salt')), false);
    assert.equal(await shop.notice(signed(notice(order))[0], {}), false);
    assert.equal(await shop.notice(Buffer.from('not json'), {}), false);
    await shop.notice(...signed(notice(order, { amount: '0.30' })));
    await shop.notice(...signed(notice(order, { currency: 'SGD' })));
    await shop.notice(...signed(notice(order, { status: 'failed' })));
    await shop.notice(...signed(notice('an order nobody made')));
    assert.equal(wardrobe.of('ann').owned.includes('durian'), false);
  });
});

test('somebody who is back from paying before the notice has come does not wait for it', async () => {
  await withHitPay(async ({ shop, wardrobe, asked, state }) => {
    await shop.buy('ann', 'durian', 'MYR');
    const order = orderIn(asked);
    await shop.back('ann', order);
    assert.equal(wardrobe.of('ann').owned.includes('durian'), false, 'they went back without paying');
    state.status = 'completed';
    await shop.back('ben', order);
    assert.equal(wardrobe.of('ann').owned.includes('durian'), false, 'nobody else can ask about it');
    await shop.back('ann', order);
    assert.ok(wardrobe.of('ann').owned.includes('durian'));
  });
});

test('giving something back sends the money back, or remembers that it has to go back by hand', async () => {
  for (const [method, owed] of [['fpx', 0], ['duitnow', 1]] as const)
    await withHitPay(async ({ shop, wardrobe, asked }) => {
      await shop.buy('ann', 'durian', 'MYR');
      await shop.notice(...signed(notice(orderIn(asked), { method })));
      assert.equal(await shop.giveBack('ann', 'durian'), owed ? 'by_hand' : 'refunded');
      assert.equal(wardrobe.of('ann').owned.includes('durian'), false);
      assert.equal(wardrobe.owing().length, owed);
      const refund = asked.find(({ path }) => path === '/v1/refund');
      if (owed) assert.equal(refund, undefined);
      else assert.deepEqual([JSON.parse(refund!.body), refund!.headers['idempotency-key']], [{ amount: 12.9, payment_id: 'pay-1' }, orderIn(asked)]);
      assert.equal(await shop.giveBack('ann', 'durian'), 'not_returnable');
    });
});

test('when HitPay says no, nothing is bought and the player is told so', async () => {
  await withHitPay(async ({ shop, state }) => {
    state.refuse = true;
    assert.deepEqual(await shop.buy('ann', 'durian', 'MYR'), { error: 'pay_unavailable' });
  });
});

test('without everything a seller has to show, nothing is for sale', async () => {
  const wardrobe = openWardrobe(':memory:');
  const whole = { ...SELLER, HITPAY_KEY: 'k', HITPAY_SALT: 's', PUBLIC_URL: 'https://big2.example' };
  assert.ok(tillFrom(whole));
  for (const missing of Object.keys(whole)) assert.equal(tillFrom({ ...whole, [missing]: '' }), null, missing);
  const shop = createShop({ wardrobe, till: null, now: Date.now, tell: () => {} });
  assert.deepEqual(await shop.buy('ann', 'durian', 'MYR'), { error: 'not_selling' });
  assert.equal(shop.view('ann').seller, null);
  assert.equal(await shop.notice(Buffer.from('{}'), {}), false);
});

test('a notice whose signature comes in capital letters is HitPay’s all the same', async () => {
  await withHitPay(async ({ shop, wardrobe, asked }) => {
    await shop.buy('ann', 'durian', 'MYR');
    const [body, headers] = signed(notice(orderIn(asked)));
    assert.equal(await shop.notice(body, { ...headers, 'hitpay-signature': headers['hitpay-signature'].toUpperCase() }), true);
    assert.ok(wardrobe.of('ann').owned.includes('durian'));
    // A wrong one in capitals is as wrong as before.
    assert.equal(await shop.notice(body, { ...headers, 'hitpay-signature': 'AB'.repeat(32) }), false);
  });
});

test('a payment whose notice was lost is found when the buyer is next seen', async () => {
  await withHitPay(async ({ shop, wardrobe, asked, told, state, clock }) => {
    await shop.buy('ann', 'durian', 'MYR');
    const asks = () => asked.filter(({ method }) => method === 'GET').length;
    // Not paid yet: HitPay is asked, and says so.
    await shop.lookAfter('ann');
    assert.deepEqual([asks(), wardrobe.of('ann').owned.includes('durian')], [1, false]);
    // She pays, the notice never arrives, and she closes the tab. Coming back at once asks nothing new: once a minute is enough.
    state.status = 'completed';
    await shop.lookAfter('ann');
    assert.equal(asks(), 1);
    clock.now += 61_000;
    await shop.lookAfter('ann');
    assert.deepEqual([asks(), wardrobe.of('ann').owned.includes('durian'), told], [2, true, ['ann']]);
    // Nothing is open any more, so nothing is asked.
    clock.now += 61_000;
    await shop.lookAfter('ann');
    await shop.lookAfter('ben');
    assert.equal(asks(), 2);
  });
});

test('an order from more than a day ago is not asked about, and HitPay being down is no trouble', async () => {
  await withHitPay(async ({ shop, wardrobe, asked, state, clock }) => {
    await shop.buy('ann', 'durian', 'MYR');
    state.refuse = true;
    await shop.lookAfter('ann');
    assert.equal(wardrobe.of('ann').owned.includes('durian'), false);
    state.refuse = false;
    state.status = 'completed';
    clock.now += 24 * 3_600_000 + 1;
    const before = asked.length;
    await shop.lookAfter('ann');
    assert.equal(asked.length, before);
  });
});
