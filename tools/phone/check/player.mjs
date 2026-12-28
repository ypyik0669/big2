// A player at a table: what they can do with their fingers, and what they see.
import { openPhone, settled, sleep } from './browser.mjs';
import { standIn } from './stand-in.mjs';

/** Sits down at a table in the given position (see `view` in stand-in.mjs) and hands back the player's fingers and eyes. */
export async function sitDown(browser, position = {}) {
  const server = await standIn();
  server.view({ seq: 5, ...position });
  const { page, context, errors } = await openPhone(browser, { base: server.base, size: [393, 659] });
  const cdp = await context.newCDPSession(page);
  await page.waitForSelector('.fan-card');
  // The hand slides open first. Aimed at before it lies still, the finger would come down on the next card.
  await settled(page);
  const finger = (point) => ({ radiusX: 8, radiusY: 8, force: 1, ...point });
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(finger) });
  const player = {
    server,
    page,
    cdp,
    touch,
    close: async () => {
      await context.close();
      server.close();
    },
    /** A point where this card is on top, near its corner: where a finger would go. */
    at: (i) =>
      page.evaluate((i) => {
        const card = document.querySelectorAll('.fan-card')[i];
        const box = card.getBoundingClientRect();
        const mine = (x, y) => document.elementFromPoint(x, y)?.closest('.fan-card') === card;
        for (let y = box.top + 30; y < box.top + 130; y += 8) {
          for (let x = Math.max(8, box.left); x < Math.min(innerWidth - 8, box.right); x += 4) {
            if ([0, -6, 6].every((dx) => mine(x + dx, y))) return { x, y };
          }
        }
        return null;
      }, i),
    middleOf: (selector) =>
      page.evaluate((selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      }, selector),
    async tap(point) {
      await touch('touchStart', [{ ...point, id: 1 }]);
      await sleep(35);
      await touch('touchEnd', []);
    },
    /** A browser on a computer draws slowly, so each event says itself when it happened, as a phone's screen does. */
    async swipe(from, to, ms, steps = 8) {
      const start = Date.now() / 1000;
      const send = (type, step) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          timestamp: start + (ms / 1000) * (step / steps),
          touchPoints: type === 'touchEnd' ? [] : [finger({ id: 1, x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps })],
        });
      await send('touchStart', 0);
      for (let step = 1; step <= steps; step++) await send('touchMove', step);
      await send('touchEnd', steps + 0.4);
      await sleep(400);
    },
    press: () => page.locator('.actions button').last().tap(),
    /** The cards of each play that has reached the server. On a busy computer the first may take a while. */
    async sent() {
      for (let i = 0; i < 60 && server.plays().length === 0; i++) await sleep(50);
      return server.plays().map((msg) => msg.cards);
    },
    async picked() {
      await sleep(250);
      return page.evaluate(() => [...document.querySelectorAll('.fan-card[aria-pressed=true]')].map((card) => card.ariaLabel));
    },
    says: () => page.evaluate(() => [...document.querySelectorAll('.status-text, .hint, .toast')].map((el) => el.innerText).join(' | ')),
    /** Which card the hand is opened at: the one with the most of it showing. */
    openAt: () =>
      page.evaluate(() => {
        const left = [...document.querySelectorAll('.fan-card')].map((card) => card.getBoundingClientRect().x);
        const showing = left.slice(1).map((x, i) => x - left[i]);
        return showing.indexOf(Math.max(...showing));
      }),
    /** Plays a scenario through and says what went wrong, if anything. */
    async goesWrong(scenario) {
      const problems = [];
      await scenario(player).catch((error) => problems.push(error.message.split('\n').filter(Boolean).slice(0, 6).join(' ')));
      // The browser counts a connection that the check has refused among the errors of the page.
      return [...problems, ...errors.filter((error) => !error.startsWith('WebSocket connection to'))];
    },
  };
  return player;
}
