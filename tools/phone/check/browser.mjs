// Opens pages as a phone would, for the checks.
import { existsSync } from 'node:fs';
import { chromium, webkit } from 'playwright';

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Nobody listens, and on a busy computer opening the loudspeaker can hold up the first tap on a page for seconds.
export const launchChrome = () => chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-audio-output'] });

const hasWebKit = existsSync(webkit.executablePath());
/** The engine Safari is built on, if Playwright has put it on this computer, else the installed Chrome. */
export const launchWebKit = () => (hasWebKit ? webkit.launch() : launchChrome());
export const ENGINE = hasWebKit ? "Safari's engine" : 'Chrome (for Safari\'s engine: npx playwright install webkit)';
/** How many tables are looked at together. Safari's engine is slower at it: with more, a shout has gone before it is seen. */
export const TABLES_AT_ONCE = hasWebKit ? 5 : 11;

/** The fonts of an Android phone, on a Mac: none of Apple's, a plain one, and a narrow one a little wider than Arial's. */
const ANDROID_FONTS = [
  ...['Avenir Next', 'Avenir Next Condensed', 'PingFang SC', 'PingFang TC', 'Hiragino Sans GB'].map((name) => `@font-face { font-family: '${name}'; src: local('none'); }`),
  ...[['400', 'Arial Narrow'], ['700', 'Arial Narrow Bold']].map(
    ([weight, font]) => `@font-face { font-family: 'sans-serif-condensed'; font-weight: ${weight}; src: local('${font}'); size-adjust: 108%; }`,
  ),
].join(' ');

/**
 * One page on one phone. `insets` are the parts of the screen a phone keeps for its notch and home bar:
 * a browser on a computer has none, so the page is told about them. On a `firstVisit`, "how to play" comes up by itself.
 * `fontless` is an Android phone the game's own font has not reached, or never will: that takes a poor connection.
 */
export async function openPhone(browser, { base, size: [width, height], insets, query = '', firstVisit = false, locale = 'zh-CN', fontless = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: width > 700 ? 1 : 2,
    hasTouch: true,
    isMobile: true,
    locale,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && !(fontless && /Failed to load/.test(message.text())) && errors.push(message.text()));
  // Safari's engine says it has no touch screen when Playwright runs it, and the game asks no computer about motion.
  await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 }));
  if (!firstVisit) await page.addInitScript(() => location.protocol === 'http:' && localStorage.setItem('big2.howToSeen', '1'));
  if (fontless) await page.route(/\.woff2?$/, (route) => route.abort());
  await page.goto(`${base}/${query}`);
  if (fontless) await page.addStyleTag({ content: ANDROID_FONTS });
  if (insets) {
    const rules = Object.entries(insets).map(([side, px]) => `--inset-${side}: ${px}px !important;`);
    await page.addStyleTag({ content: `:root { ${rules.join(' ')} }` });
  }
  return { context, page, errors };
}

/** What the page says, on one line. */
export const says = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
/** Nobody taps in the instant a screen appears. The page takes a tap that soon for a leftover of the last one. */
export const glance = () => sleep(500);
export async function press(page, name) {
  const button = page.getByRole('button', { name, exact: true });
  await button.waitFor();
  await glance();
  await button.click();
}
/** Two quick taps on the place where the button is, whatever is there by the second. */
export async function pressTwice(page, name) {
  const button = page.getByRole('button', { name, exact: true });
  await button.waitFor();
  await glance();
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  for (let tap = 0; tap < 2; tap++) {
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(110);
  }
}
export async function signUp(page, name) {
  await page.getByRole('textbox').first().fill(name);
  await glance();
  await page.getByRole('checkbox').check();
  await page.locator('button[type=submit]').click();
}

/** In the lobby: picks a game, as it is usually played, and opens a table for it. */
export async function openTable(page, { game = 'big2', by = press } = {}) {
  const poster = page.locator(`.poster[data-game=${game}]`);
  await poster.waitFor();
  await glance();
  await poster.click();
  await by(page, '开台');
}

/** Runs `work` for every item, a few at a time: pages that have to share a busy computer give wrong answers. */
export async function each(items, atOnce, work) {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
    }),
  );
}

/** Prints what was found and sets the exit code. */
export function report(what, problems) {
  console.log(problems.length === 0 ? `ok    ${what}` : `FAIL  ${what}`);
  for (const problem of problems) console.log(`      - ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
}

/** Waits until no card and no panel moves any more, however slow this computer is. */
export const settled = async (page) => {
  await sleep(120);
  await page.evaluate(async () => {
    const moving = () =>
      document.getAnimations().some((animation) => {
        const { target } = animation.effect;
        return animation.playState === 'running' && target?.closest('.felt, .fan, .sheet-backdrop, .got-card') && animation.effect.getComputedTiming().iterations !== Infinity;
      });
    const places = () => [...document.querySelectorAll('.fan-card, .pile-play')].map((el) => el.getBoundingClientRect().top.toFixed(1) + el.style.transform).join();
    const until = performance.now() + 6000;
    let last = '';
    for (let quiet = 0; quiet < 4 && performance.now() < until; ) {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30)));
      const now = places();
      quiet = !moving() && now === last ? quiet + 1 : 0;
      last = now;
    }
  });
};
