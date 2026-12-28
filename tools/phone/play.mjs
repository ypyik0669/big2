// Plays one whole game with real touches, the way a person would: scrub to a card, tap it, play it.
import { open, shot, drag, sleep, host, begin } from './lib.mjs';

const size = process.env.SIZE ? process.env.SIZE.split('x').map(Number) : [390, 844];
const { browser, page, cdp, logs } = await open('pw' + Date.now().toString(36), { width: size[0], height: size[1] });
const maxTurns = Number(process.env.TURNS ?? 99);
await cdp.send('DeviceOrientation.setDeviceOrientationOverride', { alpha: 0, beta: 50, gamma: 0 });
await sleep(400);
await host(page, '真机试玩');
await shot(page, 'howto');
await begin(page);
for (const ms of [100, 350, 800]) {
  await sleep(ms === 100 ? 100 : 300);
  await shot(page, `deal-${ms}`);
}

const view = () =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll('.fan-card')].map((c) => {
      const r = c.getBoundingClientRect();
      return { label: c.getAttribute('aria-label'), x: r.x, y: r.y, w: r.width, h: r.height, on: c.getAttribute('aria-pressed') === 'true' };
    });
    const fan = document.querySelector('.fan')?.getBoundingClientRect();
    const play = [...document.querySelectorAll('.actions button')].at(-1);
    const pass = document.querySelector('.actions button');
    return {
      over: !document.querySelector('.table'),
      status: document.querySelector('.status-text')?.innerText,
      hint: document.querySelector('.hint')?.innerText,
      caption: document.querySelector('.trick-caption')?.innerText,
      myTurn: document.querySelector('.me')?.hasAttribute('data-turn'),
      canPlay: play && !play.disabled,
      canPass: pass && !pass.disabled,
      pileCards: document.querySelectorAll('.pile-play[data-top] .card').length,
      cards,
      fan: fan && { x: fan.x, y: fan.y, w: fan.width, h: fan.height },
      rivals: [...document.querySelectorAll('.rival-tag')].map((t) => t.innerText.replace(/\n/g, ' ')),
      scroll: [document.querySelector('.table').scrollLeft, document.documentElement.scrollWidth, innerWidth],
    };
  });

// A point where card i is actually on top, as near its rank corner as possible: where a finger would go.
const spot = (i) =>
  page.evaluate((i) => {
    const card = document.querySelectorAll('.fan-card')[i];
    const r = card.getBoundingClientRect();
    const mine = (x, y) => document.elementFromPoint(x, y)?.closest('.fan-card') === card;
    for (let y = r.top + 24; y < r.top + 120; y += 8)
      for (let x = Math.max(8, r.left); x < Math.min(innerWidth - 8, r.right); x += 4)
        if (mine(x, y) && mine(x - 5, y) && mine(x + 5, y) && mine(x, y - 5) && mine(x, y + 5)) return { x, y };
    return null;
  }, i);

// Scrub the hand so card i is in the open part, then tap the strip of it that shows.
async function pick(i) {
  let v = await view();
  const n = v.cards.length;
  const cw = v.cards[0].w;
  const y = v.fan.y + v.fan.h * 0.7;
  const target = v.fan.x + cw / 2 + ((v.fan.w - cw) * i) / Math.max(1, n - 1);
  await drag(cdp, { x: target - 30, y }, { x: target, y }, 160, 6);
  await sleep(700);
  const at = await spot(i);
  if (!at) { console.log('  no visible spot for card', i); return view(); }
  await page.touchscreen.tap(at.x, at.y);
  await sleep(220);
  const out = await view();
  return out;
}

let turn = 0;
let lastCaption = '';
let watched = 0;
const started = Date.now();
while (Date.now() - started < 9 * 60_000) {
  const v = await view().catch(() => ({ over: true }));
  if (v.over) break;
  if (v.caption !== lastCaption && !v.myTurn && watched < 3) {
    // Somebody else just played: look at how it lands.
    lastCaption = v.caption;
    watched++;
    await shot(page, `rival-play${watched}-a`);
    await sleep(150);
    await shot(page, `rival-play${watched}-b`);
    await sleep(400);
    await shot(page, `rival-play${watched}-c`);
  }
  lastCaption = v.caption;
  if (!v.myTurn) {
    await sleep(120);
    continue;
  }
  turn++;
  if (turn > maxTurns) break;
  const tag = `turn${turn}`;
  console.log(tag, v.status, '|', v.caption, '|', v.rivals.join(' / '), '| hand', v.cards.length, '| scroll', v.scroll.join(','));
  if (turn <= 3) await shot(page, `${tag}-0-mine`);
  let played = false;
  const hintButton = page.getByRole('button', { name: '提示' });
  if (await hintButton.isEnabled()) {
    // Not sure what to play: ask for a hint, the way a new player would.
    await hintButton.tap();
    await sleep(500);
    const after = await view();
    if (turn <= 4) await shot(page, `${tag}-1-hinted`);
    const i = after.cards.findIndex((c) => c.on);
    if (i < 0 || !after.canPlay) console.log('  hint did not leave a playable selection', after.hint);
    else if (turn % 2 === 1) {
      // Throw it: swipe the picked card up and off.
      const at = await spot(i);
      await drag(cdp, at, { x: at.x + 10, y: at.y - 230 }, 140, 7);
      for (const ms of [40, 140, 300]) {
        await sleep(ms === 40 ? 40 : 110);
        if (turn <= 3) await shot(page, `${tag}-2-thrown-${ms}`);
      }
    } else {
      await page.locator('.actions button').last().tap();
      await sleep(300);
      if (turn <= 4) await shot(page, `${tag}-2-played-300`);
    }
    await sleep(300);
    const now = await view().catch(() => ({ over: true }));
    played = now.over || now.cards.length < after.cards.length;
    if (!played) console.log('  play did not go through; hint:', now.hint);
  }
  if (!played) {
    const now = await view().catch(() => ({ over: true }));
    if (!now.over && now.myTurn && now.canPass) {
      await page.locator('.actions button').first().tap();
      console.log('  passed');
      await sleep(300);
    } else if (!now.over && now.myTurn) {
      console.log('  stuck: cannot play or pass', now.hint);
      await sleep(3000);
    }
  }
}
await sleep(1800);
await shot(page, 'end');
console.log('END TEXT:', (await page.evaluate(() => document.body.innerText)).slice(0, 500).replace(/\n+/g, ' | '));
console.log(logs.filter((l) => !l.includes('AbsoluteOrientationSensor')).join('\n'));
await browser.close();
