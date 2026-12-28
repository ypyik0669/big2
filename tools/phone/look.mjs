// Looks through the hand on one screen size: slides across the cards, then along the overview strip.
import { open, shot, drag, sleep, host, begin } from './lib.mjs';
const size = (process.env.SIZE ?? '390x844').split('x').map(Number);
const { browser, page, cdp } = await open('pw' + Date.now().toString(36), { width: size[0], height: size[1] });
await host(page, '看牌');
await begin(page);
await sleep(1600);
const fan = await page.evaluate(() => { const r = document.querySelector('.fan').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const y = fan.y + fan.h * 0.7;
const tag = size.join('x');
await shot(page, `${tag}-rest`);
await drag(cdp, { x: fan.x + fan.w * 0.3, y }, { x: fan.x + fan.w * 0.55, y }, 300, 10); await sleep(600);
await shot(page, `${tag}-middle`);
await drag(cdp, { x: fan.x + fan.w * 0.6, y }, { x: fan.x + fan.w * 0.95, y }, 300, 10); await sleep(600);
await shot(page, `${tag}-right`);
const strip = await page.evaluate(() => { const e = document.querySelector('.hand-map'); const r = e.getBoundingClientRect(); return getComputedStyle(e).display === 'none' ? null : { x: r.x, y: r.y + r.height / 2, w: r.width }; });
if (strip) {
  await drag(cdp, { x: strip.x + strip.w * 0.9, y: strip.y }, { x: strip.x + strip.w * 0.1, y: strip.y }, 500, 14); await sleep(600);
  await shot(page, `${tag}-strip-to-left`);
}
console.log(tag, JSON.stringify(await page.evaluate(() => ({ focus: document.querySelector('.hand-map').style.getPropertyValue('--focus'), readable: [...document.querySelectorAll('.fan-card')].map((c) => Math.round(c.getBoundingClientRect().x)).join(',') }))));
await browser.close();
