// What a player's fingers do at the table of every game: whatever is asked, sensibly enough for the game to go on.
import { bestArrangement } from '../../../src/games/niuniu/niuniu.ts';
import { sleep } from './browser.mjs';

/** Fingers on this page. They touch it as a phone's screen does, and not through Playwright's own clicks. */
export async function fingersOn(page, context, [width, height]) {
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }] });
  const tap = async (x, y) => {
    await touch('touchStart', x, y);
    await sleep(25);
    await touch('touchEnd');
  };
  const drag = async (x0, y0, x1, y1, steps = 7) => {
    await touch('touchStart', x0, y0);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      await sleep(8);
    }
    await touch('touchEnd');
  };
  /** Taps the middle of this, if it is there and stays there. */
  const press = async (locator) => {
    const box = await locator.first().boundingBox({ timeout: 300 }).catch(() => null);
    if (!box) return false;
    await tap(box.x + box.width / 2, box.y + box.height / 2);
    return true;
  };
  return { page, width, height, tap, drag, press };
}

const some = (list) => list[Math.floor(Math.random() * list.length)];
const anyButton = async ({ page, press }, first = 0) => {
  const buttons = page.locator('.card-row .btn:not(:disabled)');
  const n = await buttons.count();
  return n > 0 && press(buttons.nth(Math.min(n - 1, first + Math.floor(Math.random() * (n - first)))));
};
const primary = ({ page }) => page.locator('.card-row .btn-primary:not(:disabled)');
const mahjong = async (hands) => {
  const { page, press } = hands;
  for (const button of ['.mj-win', '.mj-option', '.mj-take']) if (await page.locator(button).count()) return press(page.locator(button));
  if (await page.locator('.rack-tile[data-feel]').count()) return press(page.locator('.rack-tile[data-feel]'));
  const tiles = page.locator('.rack-tile');
  const box = await tiles.nth(Math.floor(Math.random() * (await tiles.count()))).boundingBox({ timeout: 300 }).catch(() => null);
  // Pushed up and away.
  if (box) await hands.drag(box.x + box.width / 2, box.y + box.height * 0.6, box.x + box.width / 2, box.y - 40, 4);
};
/** By game: does what this player is asked to do. */
const DO = {
  async gate({ page, press, drag, height }) {
    if (await page.locator('.gate-panel .segmented').count()) await press(page.locator('.gate-panel .segmented button').nth(Math.floor(Math.random() * 2)));
    if (Math.random() < 0.3) return press(page.locator('.gate-row .btn-primary'));
    const { x, y } = await page.evaluate(() => window.scene.spots().sling);
    return drag(x, y + 25, x, y + 25 + Math.min(210, height * 0.25) * (0.3 + Math.random() * 0.6));
  },
  my3: mahjong,
  sg4: mahjong,
  async banluck(hands) {
    const open = hands.page.locator('.open-seat');
    return (await open.count()) && Math.random() < 0.6 ? hands.press(open) : anyButton(hands);
  },
  async niuniu(hands) {
    const seen = await hands.page.evaluate(() => ({ yourHand: window.scene.view.yourHand, options: window.scene.view.options, own: window.scene.own() }));
    const best = bestArrangement(seen.yourHand, seen.options);
    if (best.rank.kind === 'none') return hands.press(hands.page.locator('.card-row .btn'));
    for (const card of best.cards.slice(0, 3)) {
      const at = seen.own.find((one) => one.card === card);
      if (at) await hands.tap(at.x + 14, at.y + at.h * 0.4);
      await sleep(50);
    }
    await sleep(80);
    return hands.press(primary(hands));
  },
  sangong: anyButton,
  async thirteen(hands) {
    await hands.press(hands.page.locator('.card-row .btn-quiet'));
    await sleep(90);
    return hands.press(primary(hands));
  },
  async turtle(hands) {
    const { page, width, height } = hands;
    if (await primary(hands).count()) return hands.press(primary(hands));
    return hands.drag(width * 0.36, height * 0.44, width * (0.46 + Math.random() * 0.1), height * 0.44);
  },
  async fishprawn(hands) {
    const bowl = await hands.page.locator('.bowl:not([hidden])').boundingBox({ timeout: 60 }).catch(() => null);
    if (bowl) return hands.drag(bowl.x + bowl.width / 2, bowl.y + bowl.height * 0.7, bowl.x + bowl.width / 2, bowl.y + bowl.height * 0.7 - 105);
    const fields = hands.page.locator('.field-button:not(.bowl):not(:disabled)');
    for (let i = 0; i < 3; i++) await hands.press(fields.nth(some([0, 1, 2, 3, 4, 5])));
    await sleep(50);
    return hands.press(primary(hands));
  },
  async pokdeng(hands) {
    const open = hands.page.locator('.open-seat');
    return (await open.count()) && Math.random() < 0.6 ? hands.press(open) : anyButton(hands);
  },
  // Putting the cards down at once would only show how the others play.
  poker: (hands) => anyButton(hands, Math.random() < 0.12 ? 0 : 1),
};

/** One look at the table, and whatever there is to do. True once the session is over. */
export async function playOn(hands, game) {
  const { page, width, height } = hands;
  const seen = await page.evaluate(() => ({
    over: !!document.querySelector('.play-end'),
    peeling: (window.scene?.state?.peeling ?? null) !== null,
    asked: !!document.querySelector('.play-panel[data-mine]'),
    next: !!document.querySelector('.card-row .btn-primary:not(:disabled), .hand-actions .btn-primary:not(:disabled)'),
  }));
  if (seen.over) return true;
  if (seen.peeling) await hands.tap(width / 2, height * (width > height ? 0.62 : 0.6));
  else if (await page.locator('.hand-sheet').count()) await hands.press(page.locator('.hand-actions .btn-primary:not(:disabled)'));
  else if (seen.asked) await DO[game](hands);
  else if (seen.next) await hands.press(primary(hands));
  await sleep(seen.asked || seen.next ? 90 : 45);
  return false;
}
