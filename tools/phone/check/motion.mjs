// Leaning the phone looks through the hand, pushing it forward throws the cards. The readings go in where
// the phone's own sensors would put them, in Chrome, the only browser that lets a check do that.
import assert from 'node:assert/strict';
import { each, glance, launchChrome, press, report, sleep } from './browser.mjs';
import { sitDown } from './player.mjs';

const GRAVITY = 9.81;
/** How a phone is held to play: leaning back from upright by 40 degrees. */
const HELD = 50;

const SCENARIOS = {
  async 'leaning right opens the cards on the right, leaning left those on the left'({ openAt, lean }) {
    await lean(16);
    assert.ok((await openAt()) >= 5, `leaning right opened card ${(await openAt()) + 1} of 13`);
    await lean(-20);
    assert.ok((await openAt()) <= 2, `leaning left opened card ${(await openAt()) + 1} of 13`);
  },
  async 'a hand that trembles leaves the cards alone'({ openAt, lean }) {
    const before = await openAt();
    for (const degrees of [0.6, -0.5, 0.4, -0.7, 0]) await lean(degrees, 6);
    assert.equal(await openAt(), before);
  },
  async 'gentle handling and a sideways shake throw nothing'({ pick, push, server }) {
    await pick();
    await push([[0.5, 1, -1.5], [2, 1.5, -2], [6, 0.5, 1]]);
    await push([[18, 2, 1], [-18, 1, 2], [16, 1, 1]]);
    assert.equal(server.plays().length, 0);
  },
  async 'a push forward throws the picked card'({ pick, push, server }) {
    await pick();
    await push([[0.5, 4, -8], [1, 7, -17], [0.5, 3, -6], [0, -6, 9]]);
    assert.equal(server.plays().length, 1);
  },
  async 'nothing is thrown while something lies over the table'({ pick, push, page, server }) {
    const forward = [[0.5, 4, -8], [1, 7, -17], [0.5, 3, -6], [0, -6, 9]];
    await pick();
    for (const [opens, closes] of [['声音与操作', '完成'], ['怎么玩', '知道了'], ['离开牌桌', '继续打']]) {
      await page.getByRole('button', { name: opens, exact: true }).click();
      await page.locator('.sheet-backdrop').waitFor();
      await push(forward);
      assert.equal(server.plays().length, 0, `thrown behind "${opens}"`);
      await page.getByRole('button', { name: closes, exact: true }).click();
      await sleep(400);
    }
    await push(forward);
    assert.equal(server.plays().length, 1);
  },
};

/** Phones that cannot be leaned or pushed. The table says so, once: it lies over the other players until it is put away. */
const WITHOUT = {
  'no readings come': () => {
    // On a phone the sound is slow to start, so the next tap tries to start sound and motion again.
    Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'suspended' });
  },
  'the player said no': () => {
    DeviceOrientationEvent.requestPermission = async () => 'denied';
  },
};

async function isToldOnce({ page, server, tap, middleOf }) {
  const table = { x: 195, y: 240 };
  /** Longer than the page waits for a first reading. */
  const later = () => sleep(3000);
  const told = () => page.locator('.notice').count();
  await glance();
  await tap(table);
  await page.locator('.notice').waitFor();
  await tap(table);
  await sleep(300);
  assert.equal(await told(), 1, 'it went away at the next tap, to come back later');
  await tap(await middleOf('.notice button'));
  await later();
  assert.equal(await told(), 0, 'it came back');
  server.over();
  server.send({ t: 'room', room: { ...server.room, phase: 'waiting', round: 2 } });
  await press(page, '回到牌桌');
  await page.waitForSelector('.seats');
  server.seat();
  server.view();
  await page.waitForSelector('.fan-card');
  await glance();
  await tap(table);
  await later();
  assert.equal(await told(), 0, 'it came back in the next game');
}

async function holdPhone(player) {
  const { cdp } = player;
  const up = { y: Math.sin((HELD * Math.PI) / 180) * GRAVITY, z: Math.cos((HELD * Math.PI) / 180) * GRAVITY };
  for (const type of ['accelerometer', 'linear-acceleration', 'gyroscope']) {
    await cdp.send('Emulation.setSensorOverrideEnabled', { enabled: true, type });
  }
  const feel = async (type, x, y, z) => cdp.send('Emulation.setSensorOverrideReadings', { type, reading: { xyz: { x, y, z } } });
  const move = async ([x, y, z]) => {
    await feel('linear-acceleration', x, y, z);
    await feel('accelerometer', x, y + up.y, z + up.z);
    await feel('gyroscope', 0, 0, 0);
  };
  let leaned = 0;
  // A phone never jumps to a new angle: it sends some 60 readings a second, each a little further on.
  const lean = async (degrees, steps = 20) => {
    const from = leaned;
    for (let step = 1; step <= steps; step++) {
      leaned = from + ((degrees - from) * step) / steps;
      await cdp.send('DeviceOrientation.setDeviceOrientationOverride', { alpha: 0, beta: HELD, gamma: leaned });
      await sleep(16);
    }
    await sleep(500);
  };
  await move([0, 0, 0]);
  // The first touch on the table is what switches the sensors on.
  await player.tap({ x: 195, y: 240 });
  await sleep(300);
  await lean(0, 3);
  return {
    ...player,
    lean,
    /** Moves the phone about: accelerations in m/s² across, along and out of the screen, 70 ms each. */
    async push(movements) {
      for (const movement of [...movements, [0, 0, 0]]) {
        await move(movement);
        await sleep(70);
      }
      await sleep(300);
    },
    async pick() {
      await player.tap(await player.at(0));
      assert.equal((await player.picked()).length, 1);
    },
  };
}

export async function checkMotion() {
  const browser = await launchChrome();
  await each(Object.entries(SCENARIOS), 4, async ([name, scenario]) => {
    const player = await sitDown(browser);
    report(`motion, ${name}`, await player.goesWrong(async () => scenario(await holdPhone(player))));
    await player.close();
  });
  await each(Object.entries(WITHOUT), 2, async ([why, make]) => {
    const player = await sitDown(browser);
    await player.page.addInitScript(make);
    await player.page.reload();
    await player.page.waitForSelector('.fan-card');
    report(`motion, says once that ${why}`, await player.goesWrong(isToldOnce));
    await player.close();
  });
  await browser.close();
}
