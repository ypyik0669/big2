import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The game to play on. Point it at a server with its own DATA_DIR to keep test players out of the real data. */
const BASE = process.env.BASE ?? 'http://localhost:8722';
export const OUT = fileURLToPath(new URL('./shots', import.meta.url));
mkdirSync(OUT, { recursive: true });

export async function open(profile, size = { width: 390, height: 844 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'zh-CN',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(`${BASE}/?profile=${profile}`);
  return { browser, context, page, cdp, logs };
}

let n = 0;
export async function shot(page, name) {
  const file = `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: file });
  return file;
}

// A real finger drag: touchstart, moves over `ms`, touchend.
export async function drag(cdp, from, to, ms = 400, steps = 16, onStep) {
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: pt(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t),
    });
    await new Promise((r) => setTimeout(r, ms / steps));
    if (onStep) await onStep(i);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A tap in the instant a screen appears is taken for a leftover of the last one, so look at it first. */
const glance = () => sleep(500);

/** From the first page to a table of their own, the way a new player gets there. Ends with "how to play" open. */
export async function host(page, name) {
  await page.getByRole('checkbox').waitFor();
  await glance();
  await page.getByRole('radio', { name: '简体中文' }).tap();
  await page.getByRole('textbox').first().fill(name);
  await page.getByRole('checkbox').tap();
  await page.locator('button[type=submit]').tap();
  await page.locator('.posters').waitFor();
  await glance();
  await page.locator('.poster[data-game=big2]').tap();
  await page.locator('.rules').waitFor();
  await glance();
  await page.locator('.rules summary').tap();
  await page.getByRole('radio', { name: '45 秒' }).tap();
  await page.getByRole('button', { name: '开台' }).tap();
  await page.waitForSelector('.howto');
  await glance();
}

/** Closes "how to play" and has the cards dealt. */
export async function begin(page) {
  await page.getByRole('button', { name: '知道了' }).tap();
  await page.getByRole('button', { name: '开始', exact: true }).tap();
  await page.waitForSelector('.fan-card');
}
