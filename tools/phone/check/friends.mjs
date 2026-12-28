// Two friends on two phones, with the server's real code behind them: an invite, a game, a phone that falls
// asleep in the middle of it, another round. The players live in memory only.
import assert from 'node:assert/strict';
import { createApp } from '../../../src/server/app.ts';
import { glance, launchChrome, openPhone, openTable, press, pressTwice, report, says, signUp, sleep } from './browser.mjs';
import { DIST } from './stand-in.mjs';

const codeOf = async (page) => (await page.locator('.code-title').innerText()).trim();

const STORY = {
  async 'a newcomer hosts a table and is shown how to play'({ ann, evening }) {
    await signUp(ann.page, '阿明');
    await openTable(ann.page);
    await ann.page.waitForSelector('.howto');
    await press(ann.page, '知道了');
    evening.code = await codeOf(ann.page);
  },
  async 'an invited friend sits down without typing the code'({ ben, evening }) {
    const { page } = ben;
    await page.goto(`${ben.home}&room=${evening.code.toLowerCase()}`);
    await page.waitForSelector('form');
    assert.match(await says(page), new RegExp(`牌桌 ${evening.code}`));
    await signUp(page, '小美');
    await page.waitForSelector('.seats');
    assert.equal(await codeOf(page), evening.code);
    assert.doesNotMatch(page.url(), /room=/);
    assert.match(await says(page), /等 阿明 开始/);
  },
  async 'an invite says why it does nothing for someone at another table'({ cat, evening }) {
    const { page } = cat;
    await signUp(page, '阿猫');
    await openTable(page);
    await page.waitForSelector('.seats');
    await page.goto(`${cat.home}&room=${evening.code}`);
    await page.waitForSelector('.toast-error');
    assert.match(await says(page), /你已经在一桌里了/);
    await press(page, '离开牌桌');
    await page.waitForSelector('.input-code');
    assert.equal(await page.locator('.input-code').inputValue(), evening.code);
  },
  async 'going back in the browser asks before leaving a game'({ ann, ben }) {
    await ann.page.evaluate(() => scrollTo(0, 500));
    await press(ann.page, '开始');
    await Promise.all([ann, ben].map(({ page }) => page.waitForSelector('.fan-card')));
    assert.equal(await ann.page.evaluate(() => scrollY), 0, 'the table starts at its top');
    await ann.page.touchscreen.tap(196, 260);
    await ann.page.evaluate(() => history.back());
    await ann.page.waitForSelector('[role=alertdialog]');
    await ann.page.evaluate(() => history.back());
    await sleep(300);
    assert.equal(await ann.page.locator('[role=alertdialog]').count(), 0);
    assert.equal(await ann.page.locator('.table').count(), 1);
  },
  async 'a friend whose phone falls asleep keeps the seat'({ ann, ben }) {
    await ben.page.goto('about:blank');
    await ann.page.waitForSelector('.result-title', { timeout: 40_000 });
    assert.match(await says(ann.page), /小美/);
    // The button that starts the next game appears where this one was. A double tap must not reach it.
    await pressTwice(ann.page, '回到牌桌');
    await sleep(500);
    assert.equal(await ann.page.locator('.seats').count(), 1, 'a double tap started the next game');
    assert.match(await says(ann.page), /小美.*已掉线/);
  },
  async 'and sees how the game ended on coming back'({ ann, ben, evening }) {
    await ben.page.goto(ben.home);
    await ben.page.waitForSelector('.result-title');
    assert.match(await says(ben.page), /赢了这一桌/);
    await press(ben.page, '回到牌桌');
    await ben.page.waitForSelector('.seats');
    assert.equal(await codeOf(ben.page), evening.code);
    await sleep(200);
    assert.doesNotMatch(await says(ann.page), /已掉线/);
    await press(ben.page, '离开牌桌');
    await ben.page.waitForSelector('.input-code');
    assert.equal(await ben.page.locator('.input-code').inputValue(), '', 'an invite that was used is gone');
  },
  async 'alone with bots, one tap starts the next round, and a second does no harm'({ ann: { page } }) {
    await press(page, '开始');
    await page.waitForSelector('.fan-card');
    await page.waitForSelector('.result-title', { timeout: 40_000 });
    await glance();
    await page.evaluate(() => {
      window.seen = new Set();
      new MutationObserver(() => {
        for (const selector of ['.seats', '.toast-error']) if (document.querySelector(selector)) window.seen.add(selector);
      }).observe(document.body, { childList: true, subtree: true });
      const again = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('再来一场'));
      again.click();
      again.click();
    });
    await page.waitForSelector('.fan-card');
    await sleep(400);
    assert.deepEqual(await page.evaluate(() => [...window.seen]), [], 'nothing else flashes up in between');
    assert.match(await says(page), /第 3 场/);
  },
};

export async function checkFriends() {
  const app = createApp({ dbPath: ':memory:', staticDir: DIST, botDelayMs: [30, 60], turnMsOverride: 400, awayTurnMs: 40 });
  const base = `http://127.0.0.1:${await app.listen(0, '127.0.0.1')}`;
  const browser = await launchChrome();
  const friend = async (name, firstVisit = false) => {
    const query = `?profile=${name}`;
    return { ...(await openPhone(browser, { base, size: [393, 700], query, firstVisit })), home: `${base}/${query}` };
  };
  const [ann, ben, cat] = await Promise.all([friend('ann', true), friend('ben'), friend('cat')]);
  const evening = {};
  for (const [name, scene] of Object.entries(STORY)) {
    const problems = [];
    await scene({ ann, ben, cat, evening }).catch((error) => problems.push(error.message.split('\n').filter(Boolean).slice(0, 6).join(' ')));
    problems.push(...[ann, ben, cat].flatMap(({ errors }) => errors.splice(0)));
    report(`friends, ${name}`, problems);
    // Each scene goes on from the one before.
    if (problems.length > 0) break;
  }
  await browser.close();
  await app.close();
}
