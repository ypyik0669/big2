// Two people on two phones play every game to its end, with the server's real code behind them. One of them loads the
// page again in the middle of it, and later loses the signal for a while. In the end both have to see the same result.
// Everything goes faster than at a real table: the server waits less for the pictures, and the pictures move faster.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAMES } from '../../../src/games/index.ts';
import { createApp } from '../../../src/server/app.ts';
import { openPlayers } from '../../../src/server/players.ts';
import { openWardrobe } from '../../../src/server/wardrobe.ts';
import { PLAIN } from '../../../src/shared/shop.ts';
import { each, glance, launchChrome, openPhone, openTable, press, report, signUp, sleep } from './browser.mjs';
import { fingersOn, playOn } from './hands.mjs';
import { openLine } from './line.mjs';
import { DIST, lookOf } from './stand-in.mjs';

const FASTER = 6;
const LONGEST_MS = 100_000;
/** Two hands of mahjong show all there is to see. */
const SHORTER = { my3: { hands: 2 }, sg4: { hands: 2 } };

const swift = (faster) => {
  setInterval(() => window.stage?.speed === 1 && (window.stage.speed = faster), 25);
  for (const game of ['gate', 'my3', 'sg4', 'banluck', 'niuniu', 'sangong', 'thirteen', 'turtle', 'fishprawn', 'pokdeng', 'poker']) localStorage.setItem(`big2.howToSeen.${game}`, '1');
};
const resultOf = (page) => page.evaluate(() => [...document.querySelectorAll('.play-places li')].map((li) => [li.querySelector('.play-place').textContent, li.querySelector('.play-points').textContent].join(':')));

export async function checkEvenings(only) {
  for (const [id, game] of Object.entries(GAMES)) {
    const { shows, readOptions } = game;
    GAMES[id] = { ...game, shows: (state) => (shows?.(state) ?? 0) / FASTER, readOptions: (raw) => ({ ...readOptions(raw), ...SHORTER[id] }) };
  }
  const dbPath = join(mkdtempSync(join(tmpdir(), 'big2-check-')), 'check.db');
  const app = createApp({ dbPath, staticDir: DIST, botDelayMs: [30, 80], awayTurnMs: 300 });
  const port = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const [players, wardrobe] = [openPlayers(dbPath), openWardrobe(dbPath)];
  /** Pays for a whole look, and then puts it on in the shop, as a player does. */
  const dress = async (page, look, profile) => {
    const { id } = players.findByToken(await page.evaluate((key) => localStorage.getItem(key), `big2.token.${profile}`));
    for (const item of Object.values(look)) {
      const order = wardrobe.order(id, item, 'MYR', Date.now());
      if (typeof order !== 'string') wardrobe.paid(order.id, { payment: `p-${order.id}`, method: 'fpx' }, Date.now());
    }
    await page.reload();
    await page.waitForSelector('.my-table');
    await glance();
    await page.locator('.my-table').tap();
    await page.waitForSelector('.shelf-item');
    const worn = { ...PLAIN };
    for (const [i, [kind, item]] of Object.entries(look).entries()) {
      await page.locator('.shop-kinds button').nth(i).tap();
      const one = page.locator(`.shelf-item[data-item=${item}]`);
      // Those that have to be earned are left out.
      if (!wardrobe.of(id).owned.includes(item)) continue;
      await one.tap();
      const use = page.locator('.shop-act .btn-primary:not(:disabled)');
      if (await use.count()) await use.tap();
      await page.waitForFunction((item) => document.querySelector(`.shelf-item[data-item=${item}] .shelf-picture i`), item);
      worn[kind] = item;
    }
    await page.locator('.shop-bar button').tap();
    await page.waitForSelector('.my-table');
    return worn;
  };
  const browser = await launchChrome();
  const games = Object.keys(GAMES).filter((id) => !only || only.includes(id));
  // The longest first.
  const order = ['turtle', 'sg4', 'my3', 'gate'];
  games.sort((a, b) => (order.indexOf(b) >= 0 ? 1 : 0) - (order.indexOf(a) >= 0 ? 1 : 0));
  // Every phone opens the shop first: more of them at once would only wait for each other.
  await each(games, 4, async (id) => {
    const problems = [];
    const line = await openLine(port);
    const sizes = [[393, 700], id.length % 2 ? [393, 700] : [844, 340]];
    const [ann, ben] = await Promise.all([base, line.base].map((base, i) => openPhone(browser, { base, size: sizes[i], query: `?look&profile=${id}${i}` })));
    try {
      for (const { page, context } of [ann, ben]) await context.addInitScript(swift, FASTER);
      await Promise.all([ann, ben].map(({ page }) => page.reload()));
      await Promise.all([signUp(ann.page, '阿明'), signUp(ben.page, '小美')]);
      await Promise.all([ann, ben].map(({ page }) => page.waitForSelector('.posters')));
      const worn = await Promise.all([ann, ben].map(({ page }, i) => dress(page, lookOf(Object.keys(GAMES).indexOf(id) * 2 + i), `${id}${i}`)));
      await openTable(ann.page, { game: id });
      const code = (await ann.page.locator('.code-title').innerText()).trim();
      await ben.page.locator('.input-code').fill(code);
      await press(ben.page, '加入');
      await ben.page.waitForSelector('.seats');
      await press(ann.page, '开始');
      const began = Date.now();
      const troubles = [
        [3500, () => ben.page.reload()],
        [8000, () => line.silence()],
      ];
      const hands = await Promise.all([ann, ben].map(({ page, context }, i) => fingersOn(page, context, sizes[i])));
      await Promise.all(
        hands.map(async (its, i) => {
          for (;;) {
            if (Date.now() - began > LONGEST_MS) throw new Error(`${i ? 'ben' : 'ann'} is still at it: ${await its.page.evaluate(() => document.querySelector('.play')?.innerText.replace(/\s+/g, ' '))}`);
            if (i === 1 && troubles.length > 0 && Date.now() - began > troubles[0][0]) await troubles.shift()[1]();
            if (await playOn(its, id).catch((error) => (/navigation|destroyed|reading/.test(error.message) ? false : Promise.reject(error)))) return;
          }
        }),
      );
      // Each has seen what the other wears. The last look is still on the screen behind the result.
      for (const [who, { page }] of [ann, ben].entries())
        assert.deepEqual(await page.evaluate(() => [0, 1].map((seat) => [window.scene.looks.back(seat), window.scene.looks.slamOf(seat)])), worn.map(({ back, slam }) => [back, slam]), `what ${who ? 'ben' : 'ann'} sees`);
      await sleep(300);
      const [hers, his] = await Promise.all([ann, ben].map(({ page }) => resultOf(page)));
      assert.ok(hers.length >= 2, 'there is a result');
      assert.deepEqual(his, hers, 'both see the same result');
      if (process.env.TIMES) console.log(id, ((Date.now() - began) / 1000).toFixed(1), 's', hers.join(' '));
    } catch (error) {
      problems.push(error.message.split('\n').filter(Boolean).slice(0, 8).join(' '));
      if (process.env.SHOTS) for (const [who, { page }] of Object.entries({ ann, ben })) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${who}.png` }).catch(() => {});
    }
    // The browser counts a connection that was cut among the errors of the page.
    problems.push(...[ann, ben].flatMap(({ errors }) => errors.filter((error) => !/WebSocket connection to|net::ERR_/.test(error))));
    report(`evenings, two people play ${id}`, [...new Set(problems)]);
    await Promise.all([ann.context.close(), ben.context.close()]);
    line.close();
  });
  await browser.close();
  await app.close();
  players.close();
  wardrobe.close();
}
