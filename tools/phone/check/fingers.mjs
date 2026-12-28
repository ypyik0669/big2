// What fingers and a bad connection do to a hand of cards. In Chrome, because only there can a check put
// several fingers on the glass at once.
import assert from 'node:assert/strict';
import { each, launchChrome, report, settled, sleep } from './browser.mjs';
import { sitDown } from './player.mjs';

const [S3, D4, C4, H5] = ['黑桃 3', '方块 4', '梅花 4', '红心 5'];
const NOT_NOW = '还没轮到你';
/** Too few cards for the row of small ones to fill the width of the screen. */
const FEW = { cards: '4h 7h 10c 10h 10s Kd' };

const SCENARIOS = {
  async 'two thumbs tap two cards at almost the same moment'({ at, touch, picked }) {
    const [a, b] = [await at(0), await at(3)];
    await touch('touchStart', [{ ...a, id: 1 }]);
    await sleep(30);
    await touch('touchStart', [{ ...a, id: 1 }, { ...b, id: 2 }]);
    await sleep(40);
    await touch('touchEnd', [{ ...b, id: 2 }]);
    await sleep(30);
    await touch('touchEnd', []);
    assert.deepEqual(await picked(), [S3, H5]);
  },
  // Left to themselves, phones send no click for a tap while another finger is on the screen, and an
  // iPhone none for one that is followed by another touch at once.
  'a button answers while the other thumb is on the hand': [
    { last: { seat: 3, cards: '2s' } },
    async ({ at, middleOf, touch, server }) => {
      const [hand, pass] = [{ ...(await at(3)), id: 1 }, { ...(await middleOf('.btn-pass')), id: 2 }];
      await touch('touchStart', [hand]);
      await touch('touchStart', [hand, pass]);
      await sleep(60);
      await touch('touchEnd', [hand]);
      await sleep(300);
      await touch('touchEnd', []);
      await sleep(300);
      assert.equal(server.got.filter((msg) => msg.t === 'pass').length, 1);
    },
  ],
  async 'two thumbs pick two of the small cards at almost the same moment'({ middleOf, touch, picked }) {
    const [a, b] = [{ ...(await middleOf('.map-chip:nth-of-type(1)')), id: 1 }, { ...(await middleOf('.map-chip:nth-of-type(4)')), id: 2 }];
    await touch('touchStart', [a]);
    await touch('touchStart', [a, b]);
    await sleep(60);
    await touch('touchEnd', [b]);
    await touch('touchEnd', []);
    assert.deepEqual(await picked(), [S3, H5]);
  },
  async 'one tap on a small card picks it once'({ middleOf, tap, picked }) {
    await tap(await middleOf('.map-chip:nth-of-type(4)'));
    await sleep(500);
    assert.deepEqual(await picked(), [H5]);
  },
  'with few cards left, the line under the small ones still marks those that lie open': [
    FEW,
    async ({ page }) => {
      const [line, first, fifth] = await page.evaluate(() =>
        ['.map-window', '.map-chip:nth-of-type(1)', '.map-chip:nth-of-type(5)'].map((el) => document.querySelector(el).getBoundingClientRect().toJSON()),
      );
      const off = Math.max(Math.abs(line.left - first.left), Math.abs(line.right - fifth.right));
      assert.ok(off < 4, `the line runs from ${line.left} to ${line.right}, the cards from ${first.left} to ${fifth.right}`);
    },
  ],
  'with few cards left, a finger that slides along the small ones turns to the card under it': [
    FEW,
    async ({ page, middleOf, swipe }) => {
      await swipe(await middleOf('.map-chip:nth-of-type(1)'), await middleOf('.map-chip:nth-of-type(5)'), 300);
      await settled(page);
      const focus = await page.evaluate(() => Number(document.querySelector('.hand-map').style.getPropertyValue('--focus')));
      assert.equal(Math.round(focus) + 1, 5);
    },
  ],
  async 'four quick taps pick four cards'({ at, tap, picked }) {
    for (const i of [0, 1, 2, 3]) {
      await tap(await at(i));
      await sleep(70);
    }
    assert.deepEqual(await picked(), [S3, D4, C4, H5]);
  },
  async 'a swipe up plays the card under the finger'({ at, swipe, sent }) {
    const from = await at(2);
    await swipe(from, { x: from.x + 6, y: from.y - 200 }, 140);
    assert.equal((await sent()).length, 1);
  },
  async 'a short fast flick plays a picked card'({ at, tap, swipe, sent }) {
    await tap(await at(0));
    await sleep(250);
    const from = await at(0);
    await swipe(from, { x: from.x, y: from.y - 45 }, 60, 4);
    assert.equal((await sent()).length, 1);
  },
  // A busy iPhone does this: the finger is long gone when the page hears of it, and the rest of the
  // touch arrives in one piece, at whatever lay under the finger by then.
  async 'a swipe still throws when the end of it reaches the table instead of the hand'({ at, tap, touch, page, sent }) {
    await tap(await at(3));
    const from = await at(3);
    await page.evaluate(() => {
      addEventListener('pointerdown', ({ pointerId }) => (window.finger = pointerId), { capture: true, once: true });
    });
    await touch('touchStart', [{ ...from, id: 1 }]);
    await page.evaluate(({ x, y }) => {
      const end = { bubbles: true, pointerId: window.finger, pointerType: 'touch', isPrimary: true, clientX: x + 8, clientY: y - 160 };
      document.querySelector('.felt').dispatchEvent(new PointerEvent('pointerup', end));
    }, from);
    await touch('touchEnd', []);
    await sleep(300);
    assert.deepEqual(await sent(), [[10]]);
  },
  async 'a touch the phone never tells the end of does not get in the way of the next'({ at, page, swipe, sent }) {
    await page.evaluate(({ x, y }) => {
      const card = document.elementFromPoint(x, y);
      const finger = { bubbles: true, pointerId: 999, pointerType: 'touch', isPrimary: true, clientX: x };
      card.dispatchEvent(new PointerEvent('pointerdown', { ...finger, clientY: y }));
      card.dispatchEvent(new PointerEvent('pointermove', { ...finger, clientY: y - 40 }));
    }, await at(1));
    const next = await at(3);
    await swipe(next, { x: next.x, y: next.y - 200 }, 140);
    assert.deepEqual(await sent(), [[10]]);
  },
  // An iPhone hands out the list of its voices about a second after it was first asked for it.
  async 'the phone is asked for its voices before the first callout needs one'({ page }) {
    await page.addInitScript(() => {
      window.asked = 0;
      SpeechSynthesis.prototype.getVoices = () => (window.asked++, []);
    });
    await page.reload();
    await page.waitForSelector('.fan-card');
    assert.equal(await page.evaluate(() => window.asked), 1);
  },
  async 'touching the hand does not make the phone speak'({ at, tap, page }) {
    await tap(await at(0));
    await sleep(500);
    await page.evaluate(() => {
      window.spoken = 0;
      SpeechSynthesis.prototype.speak = () => void window.spoken++;
    });
    for (const i of [1, 2, 3]) {
      await tap(await at(i));
      await sleep(120);
    }
    assert.equal(await page.evaluate(() => window.spoken), 0);
  },
  async 'a slow pull that is let go plays nothing'({ at, tap, swipe, picked, server }) {
    await tap(await at(0));
    await sleep(250);
    const from = await at(0);
    await swipe(from, { x: from.x, y: from.y - 45 }, 400, 10);
    assert.equal(server.plays().length, 0);
    assert.deepEqual(await picked(), [S3]);
  },
  async 'a short pull picks a card'({ at, swipe, picked, server }) {
    const from = await at(2);
    await swipe(from, { x: from.x, y: from.y - 30 }, 200, 6);
    assert.equal(server.plays().length, 0);
    assert.deepEqual(await picked(), [C4]);
  },
  async 'a picked card can be pushed back'({ at, tap, swipe, picked }) {
    await tap(await at(0));
    await sleep(250);
    const from = await at(0);
    await swipe(from, { x: from.x, y: from.y + 40 }, 200, 6);
    assert.deepEqual(await picked(), []);
  },
  async 'a pair is thrown together'({ at, tap, swipe, sent }) {
    await tap(await at(1));
    await sleep(60);
    await tap(await at(2));
    await sleep(250);
    const from = await at(2);
    await swipe(from, { x: from.x + 20, y: from.y - 150 }, 150);
    assert.deepEqual(await sent(), [[4, 5]]);
  },
  async 'a lift that is taken back plays nothing'({ at, tap, touch, server }) {
    await tap(await at(0));
    await sleep(250);
    const from = await at(0);
    await touch('touchStart', [{ ...from, id: 1 }]);
    for (const dy of [-20, -60, -120, -60, -10]) {
      await touch('touchMove', [{ x: from.x, y: from.y + dy, id: 1 }]);
      await sleep(30);
    }
    await touch('touchEnd', []);
    await sleep(300);
    assert.equal(server.plays().length, 0);
  },
  'one card thrown when five are needed stays picked, and says so': [
    { last: { seat: 3, cards: '3d 4s 5s 6h 7h' } },
    async ({ at, swipe, picked, says, server }) => {
      const from = await at(2);
      await swipe(from, { x: from.x, y: from.y - 160 }, 160);
      assert.equal(server.plays().length, 0);
      assert.deepEqual(await picked(), [C4]);
      assert.match(await says(), /5 张/);
    },
  ],
  "a swipe in someone else's turn says to wait": [
    { turn: 1 },
    async ({ at, tap, swipe, says, server }) => {
      await tap(await at(0));
      await sleep(250);
      const from = await at(0);
      await swipe(from, { x: from.x, y: from.y - 200 }, 140);
      assert.equal(server.plays().length, 0);
      assert.match(await says(), new RegExp(NOT_NOW));
    },
  ],
  async 'a card played without a connection goes out once there is one'({ at, tap, press, says, server, sent }) {
    await tap(await at(0));
    await sleep(200);
    server.drop();
    await sleep(120);
    await press();
    await sleep(200);
    assert.match(await says(), /正在送出/);
    await sleep(1500);
    assert.equal(server.connections, 2);
    assert.equal((await sent()).length, 1);
  },
  async 'a play the server refuses goes back into the hand'({ at, tap, press, picked, says, server }) {
    server.onmessage = (msg) => msg.t === 'play' && server.send({ t: 'error', code: 'too_fast' });
    await tap(await at(0));
    await sleep(200);
    await press();
    await sleep(400);
    assert.deepEqual(await picked(), [S3]);
    assert.match(await says(), /退回/);
  },
  async 'a play that never arrived, with the others further on by now, says that it is back'({ at, tap, press, page, says, server }) {
    await tap(await at(0));
    await sleep(200);
    server.unreachable = true;
    server.drop();
    await press();
    server.view({ seq: 9, turn: 2, last: { seat: 1, cards: '8d' } });
    server.unreachable = false;
    await page.waitForFunction(() => document.querySelectorAll('.fan-card').length === 13, null, { timeout: 4000 });
    await sleep(200);
    assert.match(await says(), /退回/);
  },
  async 'a play that did arrive, with the others further on by now, is not called back'({ at, tap, press, page, says, server }) {
    await tap(await at(0));
    await sleep(200);
    server.unreachable = true;
    server.drop();
    await press();
    server.view({ seq: 9, turn: 2, cards: '4d 4c 5h 6s 7d 9c 9h 10s Jd Qc Kh 2d', last: { seat: 1, cards: '8d' } });
    server.unreachable = false;
    await page.waitForFunction(() => document.querySelector('.trick-caption').textContent !== '', null, { timeout: 4000 });
    await sleep(200);
    assert.doesNotMatch(await says(), /退回/);
  },
  '"not your turn yet" makes way as soon as it is': [
    { turn: 3, last: { seat: 2, cards: '3d' } },
    async ({ at, tap, press, swipe, says, server, sent }) => {
      await tap(await at(3));
      await sleep(250);
      const from = await at(3);
      await swipe(from, { x: from.x, y: from.y - 200 }, 140);
      assert.match(await says(), new RegExp(NOT_NOW));
      server.view({ seq: 6, turn: 0, last: { seat: 3, cards: '4h' } });
      await sleep(200);
      assert.doesNotMatch(await says(), new RegExp(NOT_NOW));
      assert.match(await says(), /出牌/);
      await press();
      await sleep(200);
      assert.equal((await sent()).length, 1);
    },
  ],
  'when time runs out, it says what was played': [
    { leftMs: 1500 },
    async ({ says, server }) => {
      await sleep(600);
      server.view({ seq: 6, cards: '4d 4c 5h 6s 7d 9c 9h 10s Jd Qc Kh 2d', last: { seat: 0, cards: '3s' }, turn: 1 });
      await sleep(500);
      assert.match(await says(), /时间到/);
    },
  ],
};

export async function checkFingers() {
  const browser = await launchChrome();
  await each(Object.entries(SCENARIOS), 6, async ([name, scenario]) => {
    const [position, run] = Array.isArray(scenario) ? scenario : [{}, scenario];
    const player = await sitDown(browser, position);
    report(`fingers, ${name}`, await player.goesWrong(run));
    await player.close();
  });
  await browser.close();
}
