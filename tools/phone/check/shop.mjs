// The shop, as a player goes through it on a phone, with the server's real code behind it: trying things, using them,
// paying for one on the page of a payment company that is made up here, giving it back, a present for playing, and moving
// to another phone with everything one has.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ITEMS, KINDS } from '../../../src/shared/shop.ts';
import { createApp } from '../../../src/server/app.ts';
import { openPlayers } from '../../../src/server/players.ts';
import { openWardrobe } from '../../../src/server/wardrobe.ts';
import { glance, launchChrome, openPhone, openTable, press, report, says, signUp, sleep } from './browser.mjs';
import { fingersOn } from './hands.mjs';
import { DIST } from './stand-in.mjs';

const SIZE = [393, 700];
const toShop = async (page) => {
  await page.waitForSelector('.my-table');
  await glance();
  await page.locator('.my-table').tap();
  await page.waitForFunction(() => window.stage?.time > 100 && document.querySelector('.shelf-item'));
  await glance();
};
const kindTab = (page, kind) => page.locator('.shop-kinds button').nth(KINDS.indexOf(kind)).tap();
const pick = async (page, id) => {
  await kindTab(page, ITEMS.find((item) => item.id === id).kind);
  await page.locator(`.shelf-item[data-item=${id}]`).tap();
};
const main = (page) => page.locator('.shop-act .btn-primary');
const worn = (page) => page.evaluate(() => [...document.querySelectorAll('.shelf-item')].filter((one) => one.querySelector('.shelf-picture i')).map((one) => one.dataset.item));

const STORY = {
  async 'everything on the shelves can be tried, quickly and in any order'({ ann }) {
    const { page } = ann;
    await signUp(page, '阿明');
    await toShop(page);
    for (const { id } of [...ITEMS, ...ITEMS.toReversed()]) {
      await pick(page, id);
      await sleep(30 + (id.length % 4) * 60);
      assert.equal(await page.locator('.shelf-item[aria-checked=true]').getAttribute('data-item'), id);
    }
    // In the end only the last cloth, back and so on are there, and nothing lies about.
    await pick(page, 'nyonya');
    await sleep(1600);
    const left = await page.evaluate(() => ({ effects: window.scene.fx.body.children.length, sheet: window.scene.sheet, backs: window.scene.backs.map(({ piece }) => piece.back), high: Math.max(...window.scene.backs.map(({ piece, y }) => Math.abs(piece.p.y - y))) }));
    assert.deepEqual(left, { effects: 0, sheet: null, backs: [0, 0, 0, 0, 0], high: 0 });
    assert.deepEqual(await worn(page), ['nyonya'], 'trying is not using');
  },
  async 'what is free is used with one tap, and is still used after the page has been loaded again'({ ann }) {
    const { page } = ann;
    await pick(page, 'mat');
    await page.waitForFunction(() => document.querySelector('.shop-act .btn-primary').textContent === '用这个');
    await main(page).tap();
    await page.waitForFunction(() => document.querySelector('.shelf-item[data-item=mat] .shelf-picture i'));
    assert.equal(await main(page).textContent(), '正在用');
    await page.reload();
    await toShop(page);
    assert.deepEqual(await worn(page), ['mat']);
  },
  async 'what has to be earned says how far one is, and cannot be used yet'({ ann }) {
    await pick(ann.page, 'goat');
    assert.match(await main(ann.page).textContent(), /玩满 8 场就能用，现在 0 场/);
    assert.ok(await main(ann.page).isDisabled());
  },
  async 'going back in the browser closes the shop, and not the game'({ ann }) {
    await ann.page.evaluate(() => history.back());
    await ann.page.waitForSelector('.posters');
  },
  async 'paying: the price, who sells, the page to pay on, and back with the thing in hand'({ ann, evening }) {
    const { page } = ann;
    await toShop(page);
    await pick(page, 'durian');
    assert.match(await main(page).textContent(), /买 RM 12.90/);
    await main(page).tap();
    await page.waitForSelector('.buy-head');
    const said = await says(page);
    for (const word of ['榴梿落地', 'RM 12.90', 'Contoh Trading', 'shop@example.com', '+60 3-0000 0000', 'Jalan Contoh', '24 小时内']) assert.ok(said.includes(word), word);
    await glance();
    await page.getByRole('radio', { name: '新币' }).tap();
    await page.waitForFunction(() => document.querySelector('.buy-price').textContent === 'S$3.98');
    // Two quick taps are one purchase.
    const go = page.locator('.sheet .btn-primary');
    const { x, y, width, height } = await go.boundingBox();
    // The browser never answers a touch that lands while the page is on its way somewhere else.
    for (let i = 0; i < 2; i++) await Promise.race([page.touchscreen.tap(x + width / 2, y + height / 2).catch(() => {}), sleep(600)]);
    await page.waitForURL(/\/pay\?/);
    assert.equal(evening.orders.length, 1);
    assert.deepEqual([evening.orders[0].amount, evening.orders[0].currency], [398, 'SGD']);
    assert.doesNotMatch(page.url(), /阿明|token/);
    // They pay, and are sent back before the payment company has told the server.
    await page.getByRole('button', { name: 'Pay' }).tap();
    await page.waitForFunction(() => document.querySelector('.shelf-item[data-item=durian][aria-checked=true]') && document.querySelector('.shop-act .btn-primary')?.textContent === '用这个');
    assert.doesNotMatch(page.url(), /paid=/);
    await glance();
    await main(page).tap();
    await page.waitForFunction(() => document.querySelector('.shelf-item[data-item=durian] .shelf-picture i'));
  },
  async 'somebody who comes back without having paid has bought nothing'({ ann, evening }) {
    const { page } = ann;
    await glance();
    await pick(page, 'lion');
    await main(page).tap();
    await page.waitForSelector('.buy-head');
    await glance();
    await page.locator('.sheet .btn-primary').tap();
    await page.waitForURL(/\/pay\?/);
    await page.getByRole('button', { name: 'Back' }).tap();
    await toShopIfClosed(page);
    await sleep(500);
    await pick(page, 'lion');
    assert.match(await main(page).textContent(), /买/);
    assert.equal(evening.orders.length, 2);
  },
  async 'what has not been in a game yet can be given back'({ ann }) {
    const { page } = ann;
    await pick(page, 'durian');
    await page.locator('.shop-say .chip-button').tap();
    await page.waitForSelector('.sheet[role=alertdialog]');
    await glance();
    await page.locator('.sheet .btn-quiet').tap();
    await page.waitForFunction(() => /钱正在退给你/.test(document.querySelector('.shop-say').textContent));
    await page.waitForFunction(() => /买/.test(document.querySelector('.shop-act .btn-primary').textContent));
    await page.locator('.shop-bar button').tap();
  },
  async 'a present for playing waits in the lobby, and one tap shows it'({ ann, evening }) {
    const { page } = ann;
    evening.earn(await tokenOf(page));
    // The last of eight sessions, of the shortest game there is.
    await page.waitForSelector('.posters');
    await openTable(page, { game: 'sangong' });
    await press(page, '开始');
    const hands = await fingersOn(page, ann.context, SIZE);
    const until = Date.now() + 60_000;
    while (!(await page.locator('.play-end').count())) {
      assert.ok(Date.now() < until, 'the session comes to an end');
      const next = page.locator('.card-row .btn:not(:disabled)');
      if (await next.count()) await hands.press(next.last());
      await sleep(40);
    }
    await glance();
    await page.locator('.play-end .btn-quiet').tap();
    await page.waitForSelector('.got-card');
    assert.match(await page.locator('.got-card').innerText(), /剪纸小羊/);
    await glance();
    await page.locator('.got-card .btn-primary').tap();
    await page.waitForFunction(() => document.querySelector('.shelf-item[data-item=goat][aria-checked=true]'));
    await glance();
    await page.locator('.shop-bar button').tap();
    await page.waitForSelector('.posters');
    assert.equal(await page.locator('.got-card').count(), 0, 'it is told once');
  },
  async 'a code takes the player to another phone, with all they have'({ ann, ben }) {
    await glance();
    await ann.page.locator('.move-button').tap();
    await ann.page.waitForFunction(() => /^[A-Z2-9]{4}-/.test(document.querySelector('.move-code')?.textContent));
    const code = (await ann.page.locator('.move-code').innerText()).trim();
    await ben.page.locator('.move-button').tap();
    await ben.page.locator('.input-code').fill(code.toLowerCase().replaceAll('-', ''));
    await press(ben.page, '搬过来');
    await ben.page.waitForSelector('.posters');
    assert.match(await says(ben.page), /阿明/);
    await toShop(ben.page);
    assert.deepEqual(await worn(ben.page), ['mat']);
    // Only one phone at a time is at the table.
    await ann.page.waitForFunction(() => /另一个页面/.test(document.body.innerText));
  },
};
const toShopIfClosed = async (page) => {
  await page.waitForFunction(() => document.querySelector('.my-table, .shelf-item'));
  if (!(await page.locator('.shelf-item').count())) await toShop(page);
};
const tokenOf = (page) => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('big2.token'))[1]);

/** The page of a payment company: it says what it was asked for, and has a button to pay and one to go back. */
async function payPage(paid) {
  const server = createServer((req, res) => {
    const { searchParams, pathname } = new URL(req.url, 'http://pay');
    if (pathname === '/done') {
      if (searchParams.get('paid')) paid.add(searchParams.get('order'));
      return res.writeHead(302, { location: `${searchParams.get('home')}&paid=${searchParams.get('order')}` }).end();
    }
    const rest = `order=${searchParams.get('order')}&home=${encodeURIComponent(searchParams.get('home'))}`;
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<link rel="icon" href="data:,"><meta name="viewport" content="width=device-width"><button onclick="location='/done?paid=1&${rest}'">Pay</button><button onclick="location='/done?${rest}'">Back</button>`);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export async function checkShop() {
  const paid = new Set();
  const company = await payPage(paid);
  const evening = { orders: [], home: '' };
  const notice = ({ id, amount, currency }) => ({ order: id, amount, currency, payment: `pay-${id}`, method: 'paynow_online' });
  const till = {
    seller: { name: 'Contoh Trading', email: 'shop@example.com', phone: '+60 3-0000 0000', address: '1, Jalan Contoh, 50000 Kuala Lumpur' },
    async open(order) {
      evening.orders.push(order);
      return { request: order.id, url: `${company.url}/pay?order=${order.id}&home=${encodeURIComponent(evening.home)}` };
    },
    read: () => undefined,
    ask: async (request) => (paid.has(request) ? notice(evening.orders.find(({ id }) => id === request)) : null),
    refund: async () => 'refund-1',
  };
  const dbPath = join(mkdtempSync(join(tmpdir(), 'big2-check-')), 'check.db');
  const app = createApp({ dbPath, staticDir: DIST, till, botDelayMs: [5, 10], showMsOverride: 0, pauseMsOverride: 1500 });
  const port = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  evening.home = `${base}/?look`;
  const [players, wardrobe] = [openPlayers(dbPath), openWardrobe(dbPath)];
  evening.earn = (token) => {
    for (let i = 0; i < 7; i++) wardrobe.finished(players.findByToken(token).id, false);
  };
  const browser = await launchChrome();
  const [ann, ben] = await Promise.all([0, 1].map(() => openPhone(browser, { base, size: SIZE, query: '?look' })));
  await ann.context.addInitScript(() => localStorage.setItem('big2.howToSeen.sangong', '1'));
  for (const [what, act] of Object.entries(STORY)) {
    try {
      await act({ ann, ben, evening });
      report(`shop, ${what}`, []);
    } catch (error) {
      if (process.env.SHOTS) await ann.page.screenshot({ path: `${process.env.SHOTS}/shop.png` }).catch(() => {});
      report(`shop, ${what}`, [error.message.split('\n').filter(Boolean).slice(0, 6).join(' ')]);
      break;
    }
  }
  report('shop, no errors on the pages', [...new Set([ann, ben].flatMap(({ errors }) => errors))]);
  await browser.close();
  await app.close();
  players.close();
  wardrobe.close();
  company.close();
}
