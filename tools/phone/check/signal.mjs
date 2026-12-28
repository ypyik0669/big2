// Phones that lose their signal, fall asleep or hold the game in two tabs: no tap may get lost, no result may go
// unseen, and nobody may be thrown out by a tab they cannot see. The players live in memory only.
import assert from 'node:assert/strict';
import { createApp } from '../../../src/server/app.ts';
import { each, glance, launchChrome, openPhone, openTable, press, pressTwice, report, says, settled, signUp, sleep } from './browser.mjs';
import { openLine } from './line.mjs';
import { DIST, standIn } from './stand-in.mjs';

const SIZE = [393, 700];

/** Puts the page out of sight, as when the player goes to another tab or app, or back in front of them. */
const show = (page, visible) =>
  page.evaluate((visible) => {
    // Only "hidden" is made up: a page that starts over is hidden for a moment too, and has to be able to say so.
    if (visible) delete document.visibilityState;
    else Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visible);

/** With the server's real code, over a line of their own that can fail. */
const LINES = {
  async 'a tap that vanished into a dead connection is carried out on the next one'({ line, page }) {
    await signUp(page, '阿明');
    await openTable(page);
    await page.waitForSelector('.seats');
    line.silence();
    await press(page, '开始');
    await page.waitForSelector('.fan-card', { timeout: 9000 });
  },
  async 'a tap without any connection is carried out as soon as there is one'({ line, page }) {
    await signUp(page, '阿明');
    await page.locator('.posters').waitFor();
    line.works = false;
    line.cut();
    await page.waitForSelector('.toast');
    // By now it waits some seconds between one try and the next.
    await sleep(3500);
    line.works = true;
    await openTable(page);
    await page.waitForSelector('.seats', { timeout: 1000 });
  },
  async 'an impatient second tap does no harm'({ line, page }) {
    await page.waitForSelector('form');
    await page.evaluate(() => {
      window.complaints = [];
      new MutationObserver(() => {
        const toast = document.querySelector('.toast-error')?.textContent;
        if (toast && !window.complaints.includes(toast)) window.complaints.push(toast);
      }).observe(document.body, { childList: true, subtree: true });
    });
    line.delayMs = 120;
    await glance();
    await page.getByRole('textbox').first().fill('阿明');
    await page.getByRole('checkbox').check();
    for (const [name, then] of [['进入大厅', '.greeting'], ['领取今日 100 筹码', '.greeting'], ['开台', '.seats'], ['离开牌桌', '.greeting']]) {
      if (name === '开台') await openTable(page, { by: pressTwice });
      else await pressTwice(page, name);
      await page.waitForSelector(then);
      await sleep(700);
    }
    assert.deepEqual(await page.evaluate(() => window.complaints), []);
    assert.match(await says(page), /1,?100/, 'the chips of today, once, and the table fee back');
  },
  async 'a tab left open from before signing up finds the player there'({ page, context }) {
    await page.waitForSelector('form');
    const other = await context.newPage();
    await other.goto(page.url());
    await signUp(other, '小美');
    await other.waitForSelector('.greeting');
    await show(page, false);
    await show(page, true);
    await page.waitForSelector('.greeting', { timeout: 3000 });
    assert.match(await says(page), /小美/);
  },
  async 'when the host is gone, a friend can start the game'({ page, browser, line }) {
    const start = page.getByRole('button', { name: '开始', exact: true });
    const host = await openPhone(browser, { base: line.base, size: SIZE });
    await signUp(host.page, '阿明');
    await openTable(host.page);
    const code = (await host.page.locator('.code-title').innerText()).trim();
    await signUp(page, '小美');
    await page.locator('.input-code').fill(code);
    await press(page, '加入');
    await page.waitForSelector('.seats');
    // Someone who only loads the page again, or looks something up, is still the one to start.
    await host.page.reload();
    await host.page.waitForSelector('.seats');
    await sleep(400);
    assert.equal(await start.count(), 0);
    await host.context.close();
    await page.waitForFunction(() => document.body.innerText.includes('已掉线'));
    assert.equal(await start.count(), 0, 'not at once');
    await start.click({ timeout: 8000 });
    await page.waitForSelector('.fan-card');
  },
};

/** With a stand-in for the server, which says what the check needs and hears what the page answers. */
const SCRIPTS = {
  async 'a result counts as seen when somebody can see it, not when it arrives'({ page, server }) {
    const seen = () => server.got.filter((msg) => msg.t === 'resultSeen').length;
    await page.waitForSelector('.fan-card');
    await show(page, false);
    server.over();
    await page.waitForSelector('.result-title');
    await sleep(200);
    assert.equal(seen(), 0);
    await show(page, true);
    await sleep(300);
    assert.equal(seen(), 1);
  },
  async 'a result that is told again, because the answer got lost, is not shown again'({ page, server }) {
    const seen = () => server.got.filter((msg) => msg.t === 'resultSeen').length;
    await page.waitForSelector('.fan-card');
    server.over();
    server.send({ t: 'room', room: { ...server.room, phase: 'waiting', round: 2 } });
    await page.waitForSelector('.result-title');
    await press(page, '回到牌桌');
    await page.waitForSelector('.seats');
    server.over();
    await sleep(2200);
    assert.equal(await page.locator('.result-title').count(), 0);
    assert.equal(seen(), 2);
  },
  async 'a card played after a while without a connection goes out at once'({ page, server }) {
    await page.waitForSelector('.fan-card');
    await settled(page);
    server.unreachable = true;
    server.drop();
    // By now it waits some seconds between one try and the next.
    await sleep(3500);
    server.unreachable = false;
    await page.locator('.fan-card').last().tap();
    await page.locator('.actions button').last().tap();
    await sleep(800);
    assert.equal(server.plays().length, 1);
  },
  async 'a tab out of sight does not take the player away from the tab in front'({ page, server }) {
    await page.waitForSelector('.fan-card');
    await show(page, false);
    server.drop();
    await sleep(2500);
    assert.equal(server.connections, 1, 'connections while out of sight');
    await show(page, true);
    await sleep(500);
    assert.equal(server.connections, 2, 'connections once it is looked at again');
  },
  async 'a page left open while the game was updated starts the new one when it is looked at again'({ page, server }) {
    const comeBack = async () => {
      await show(page, false);
      await show(page, true);
      await sleep(800);
      return page.evaluate(() => (window.isOld ? 'the old one' : 'a new one'));
    };
    await page.waitForSelector('.fan-card');
    await page.evaluate(() => (window.isOld = true));
    assert.equal(await comeBack(), 'the old one', 'there was nothing new');
    // From a network that wants a login first, say, or a tunnel that has lost the game behind it.
    server.changePage = () => '<h1>Bad gateway</h1>';
    assert.equal(await comeBack(), 'the old one', 'that is not the game');
    server.changePage = (html) => html.replace('.js"', '.js?new"');
    assert.equal(await comeBack(), 'a new one');
    await page.waitForSelector('.fan-card');
  },
};

export async function checkSignal() {
  const app = createApp({ dbPath: ':memory:', staticDir: DIST, botDelayMs: [30, 60] });
  const port = await app.listen(0, '127.0.0.1');
  const browser = await launchChrome();
  const scenes = [
    ...Object.entries(LINES).map(([name, run]) => ({ name, run, set: () => openLine(port).then((line) => ({ line })) })),
    ...Object.entries(SCRIPTS).map(([name, run]) => ({ name, run, set: () => standIn().then((server) => ({ server })) })),
  ];
  await each(scenes, 8, async ({ name, run, set }) => {
    const ends = await set();
    const { page, context, errors } = await openPhone(browser, { base: (ends.line ?? ends.server).base, size: SIZE });
    const problems = [];
    await run({ page, context, browser, ...ends }).catch((error) => problems.push(error.message.split('\n').filter(Boolean).slice(0, 6).join(' ')));
    // The browser counts a connection that was refused or cut among the errors of the page.
    report(`signal, ${name}`, [...problems, ...errors.filter((error) => !/WebSocket connection to|net::ERR_/.test(error))]);
    await context.close();
    (ends.line ?? ends.server).close();
  });
  await browser.close();
  await app.close();
}
