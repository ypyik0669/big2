// Motion through the browser's real sensor channels: lean to browse, push forward to throw.
import { open, shot, sleep, host, begin } from './lib.mjs';
const { browser, page, cdp, logs } = await open('pw' + Date.now().toString(36));
// A phone in a hand never jumps to a new angle: it sends some 60 readings a second, each a little further on.
// (Readings half a second apart mean to the game that the phone has been asleep, and it starts measuring afresh.)
let held = { alpha: 0, beta: 50, gamma: 0 };
const orient = async (gamma, beta = 50, steps = 20) => {
  const from = held;
  for (let i = 1; i <= steps; i++) {
    held = { alpha: 0, beta: from.beta + ((beta - from.beta) * i) / steps, gamma: from.gamma + ((gamma - from.gamma) * i) / steps };
    await cdp.send('DeviceOrientation.setDeviceOrientationOverride', held);
    await sleep(16);
  }
};
const sensors = ['accelerometer', 'linear-acceleration', 'gyroscope'];
let sensorOk = true;
for (const type of sensors) await cdp.send('Emulation.setSensorOverrideEnabled', { enabled: true, type }).catch((e) => { sensorOk = false; console.log('sensor override unavailable:', type, e.message); });
const accel = async (x, y, z) => {
  await cdp.send('Emulation.setSensorOverrideReadings', { type: 'linear-acceleration', reading: { xyz: { x, y, z } } });
  await cdp.send('Emulation.setSensorOverrideReadings', { type: 'accelerometer', reading: { xyz: { x, y: y + 7.5, z: z + 6.3 } } });
  await cdp.send('Emulation.setSensorOverrideReadings', { type: 'gyroscope', reading: { xyz: { x: 0, y: 0, z: 0 } } });
};
await orient(0);
await sleep(300);
await host(page, '体感真通道');
await begin(page);
await sleep(1200);
const st = () => page.evaluate(() => ({
  lean: document.querySelector('.table').style.getPropertyValue('--lean'),
  hint: document.querySelector('.hint')?.innerText,
  myTurn: document.querySelector('.me')?.hasAttribute('data-turn'),
  n: document.querySelectorAll('.fan-card').length,
  xs: [...document.querySelectorAll('.fan-card')].map((c) => Math.round(c.getBoundingClientRect().x)).join(','),
  pile: document.querySelectorAll('.pile-play[data-top] .card').length,
  canPlay: !document.querySelector('.actions button:last-child').disabled,
}));
console.log('before any touch on the table', JSON.stringify(await st()));
// first touch on the table: an innocent tap on the felt
await page.touchscreen.tap(195, 260); await sleep(400);
if (sensorOk) await accel(0, 0, 0);
for (const g of [0, 8, 16, -16, 0]) { await orient(g); await sleep(650); const s = await st(); console.log('lean', g, s.lean, s.xs); if (g === 16 || g === -16) await shot(page, `lean${g}`); }
// wait for a turn where a single can be led or followed
for (let i = 0; i < 400; i++) {
  const s = await st();
  if (s.myTurn && s.pile <= 1) break;
  if (s.myTurn) { await page.locator('.actions button').first().tap(); }
  await sleep(200);
}
let s = await st();
for (let i = s.pile === 0 ? 0 : s.n - 1; i >= 0 && !s.canPlay; i--) {
  // leading: the lowest card (the 3 of diamonds on the first turn); following: the highest
  await orient(s.pile === 0 ? -20 : 20); await sleep(700);
  const at = await page.evaluate((i) => { const card = document.querySelectorAll('.fan-card')[i]; const r = card.getBoundingClientRect(); for (let y = r.top + 20; y < r.top + 110; y += 10) for (let x = Math.max(4, r.left); x < Math.min(innerWidth - 4, r.right); x += 5) if (document.elementFromPoint(x, y)?.closest('.fan-card') === card) return { x: x + 6, y: y + 4 }; return null; }, i);
  if (at) await page.touchscreen.tap(at.x, at.y);
  await sleep(300); s = await st();
  break;
}
console.log('picked', JSON.stringify(s));
await shot(page, 'picked-before-throw');
if (sensorOk) {
  // gentle handling first: must not throw
  for (const v of [[0.5, 1, -1.5], [2, 1.5, -2], [6, 0.5, 1]]) { await accel(...v); await sleep(120); }
  await accel(0, 0, 0); await sleep(300);
  console.log('after gentle handling, cards:', (await st()).n);
  // sideways shake: must not throw
  for (const v of [[18, 2, 1], [-18, 1, 2], [16, 1, 1]]) { await accel(...v); await sleep(90); }
  await accel(0, 0, 0); await sleep(300);
  console.log('after sideways shake, cards:', (await st()).n);
  // the push forward
  for (const v of [[0.5, 4, -8], [1, 7, -17], [0.5, 3, -6], [0, -6, 9]]) { await accel(...v); await sleep(70); }
  await sleep(120); await shot(page, 'throw-120');
  await accel(0, 0, 0); await sleep(500); await shot(page, 'throw-600');
  console.log('after forward push, cards:', (await st()).n, JSON.stringify(await st()));
}
console.log(logs.filter((l) => !l.includes('OrientationSensor')).join('\n'));
await browser.close();
