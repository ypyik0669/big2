// Can everything that is meant to be pressed be pressed, on every screen but the table? It has to be on the
// screen or come there by scrolling, with nothing on top of it, whatever the table code and the players' names.
// And can "how to play" be read at a glance?
import { GAMES } from '../../../src/games/index.ts';
import { each, glance, launchWebKit, openPhone, report, settled, sleep } from './browser.mjs';
import { lookOf, standIn, wardrobe, WIDEST } from './stand-in.mjs';

const SIZES = {
  'iPhone 18 Pro': [402, 714],
  'iPhone 18 Pro, from the home screen': [402, 874, { top: 62, bottom: 34 }],
  'iPhone 18 Pro sideways': [874, 292, { left: 62, right: 62, bottom: 20 }],
  // The language that needs the most room.
  'iPhone 18 Pro sideways, in English': [874, 292, { left: 62, right: 62, bottom: 20 }, 'en-US'],
  'iPhone SE sideways, in English': [667, 285, undefined, 'en-US'],
  'iPhone SE': [375, 548],
  'small Android': [360, 616],
  'the smallest phone': [320, 454],
  'the smallest phone, in English': [320, 454, undefined, 'en-US'],
  'small Android, its font still on the way': [360, 616, undefined, undefined, { fontless: true }],
  'iPad Air': [820, 1106],
};
const waiting = (yourSeat, hostIsHere = true) => (server) => {
  server.send({ t: 'welcome', player: server.player });
  const seats = [{ ...server.room.seats[0], connected: hostIsHere }, server.room.seats[2], { kind: 'empty' }, { kind: 'empty' }];
  server.send({ t: 'room', room: { ...server.room, phase: 'waiting', yourSeat, seats } });
};
const lobby = (server, _page, has = {}) => {
  server.send({ t: 'welcome', player: server.player });
  server.send({ t: 'room', room: null });
  server.send({ t: 'wardrobe', wardrobe: wardrobe({ worn: lookOf(3), ...has }) });
};
/** The player's own table, with one kind of thing on the shelf, and this one of them on the table. */
const shop = (kind, item, has = {}) => async (server, page) => {
  lobby(server, page, has);
  await page.waitForSelector('.my-table');
  await glance();
  await page.locator('.my-table').click();
  await page.waitForSelector('.shelf-item');
  await glance();
  await page.locator('.shop-kinds button').nth(kind).click();
  await page.locator(`.shelf-item[data-item=${item}]`).click();
  await sleep(300);
};
/** And then this button. */
const thenPress = (open, selector) => async (server, page) => {
  await open(server, page);
  await page.locator(selector).click();
  await page.waitForSelector('.sheet');
  await glance();
};
/** The sheet on which a table for this game is opened. */
const opening = (game) => async (server, page) => {
  lobby(server);
  await page.waitForSelector('.posters');
  await glance();
  await page.locator(`.poster[data-game=${game}]`).click();
  await page.waitForSelector('.host-sheet');
  await glance();
};
/** The waiting room of a game that any number of people can play, with so many of them there. */
const waitingFor = (game, people) => (server) => {
  server.send({ t: 'welcome', player: server.player });
  const { min, max } = GAMES[game].seats;
  const seats = Array.from({ length: max }, (_, i) => (i < people ? server.room.seats[0] : { kind: 'empty' }));
  server.send({ t: 'room', room: { ...server.room, game, options: GAMES[game].readOptions({}), phase: 'waiting', yourSeat: 0, seats } });
  return min;
};
/** One of the buttons at the top of the table. */
const atTable = (place) => async (server, page) => {
  server.seat();
  server.view();
  await page.waitForSelector('.fan-card');
  await glance();
  await page.locator('.bar .icon-button').nth(place).click();
};
const SCREENS = {
  'welcome': (server) => server.send({ t: 'welcome', player: null }),
  'welcome, invited': [(server) => server.send({ t: 'welcome', player: null }), '?room=TEST22'],
  'welcome, from another phone': async (server, page) => {
    server.send({ t: 'welcome', player: null });
    await page.waitForSelector('.move-button');
    await glance();
    await page.locator('.move-button').click();
    await page.locator('.input-code').fill('WWWW-WWWW-WWWW');
  },
  'lobby': lobby,
  'lobby, a present': (server, page) => {
    lobby(server, page);
    server.send({ t: 'wardrobe', wardrobe: wardrobe(), got: ['plastic'] });
  },
  'moving to another phone': async (server, page) => {
    server.onmessage = ({ t }) => t === 'moveOut' && server.send({ t: 'moveCode', code: 'WWWW-WWWW-WWWW' });
    await thenPress((server, page) => (lobby(server, page), page.waitForSelector('.my-table').then(glance)), '.move-button')(server, page);
    server.onmessage = null;
  },
  'shop, backs': shop(0, 'goat'),
  'shop, cloths, nothing on sale': shop(1, 'plastic'),
  'shop, slams, one to give back': shop(2, 'slipper', { selling: true, owned: ['hand', 'slipper'], returnable: ['slipper'] }),
  'shop, celebrations': shop(3, 'oranges', { selling: true }),
  'shop, buying': thenPress(shop(2, 'slipper', { selling: true }), '.shop-act .btn-primary'),
  'shop, giving back': thenPress(shop(2, 'slipper', { selling: true, owned: ['hand', 'slipper'], returnable: ['slipper'] }), '.shop-say .chip-button'),
  'opening a table': opening('gate'),
  // The game with the most to choose.
  'opening a table, its rules open': async (server, page) => {
    await opening('my3')(server, page);
    await page.locator('.rules summary').click();
  },
  'waiting room, host': waiting(0),
  'waiting room, guest': waiting(1),
  'waiting room for up to eight, alone': waitingFor('gate', 1),
  'waiting room for up to eight, full': waitingFor('gate', 8),
  'waiting room, guest, the host gone': async (server, page) => {
    waiting(1, false)(server);
    // It takes some seconds to be sure of that.
    await page.locator('.page-foot .btn-primary').waitFor();
  },
  'result': (server) => {
    server.seat();
    server.over();
  },
  'result, with whole hands left': (server) => {
    server.seat();
    server.over(['3d 3h 4d 4h 5d 6h 7d 8h 9d 10h Jd Qh Kd', '3c 4c 5c 6c 7c 8c 9c 10c Jc Qc Kc Ac 2c', '', '3s 4s 5s 6s 7s 8s 9s 10s Js Qs Ks As 2s']);
  },
  'how to play': atTable(0),
  // It comes up by itself, with one line more to read: an iPhone is about to ask about motion.
  'how to play, the first time': [
    async (server, page) => {
      await page.evaluate(() => ((window.DeviceOrientationEvent ??= class {}).requestPermission = async () => 'granted'));
      waiting(0)(server);
      await page.locator('.howto .field-note').waitFor();
    },
    '',
    { firstVisit: true },
  ],
  ...Object.fromEntries(['gate', 'my3', 'banluck', 'thirteen'].map((game) => [`how to play ${game}`, [waitingFor(game, 1), '', { firstVisit: true }]])),
  'settings': atTable(1),
  'leaving': atTable(2),
};

/** Runs in the page. It is told how wide the screen is: a page that is too wide is shown smaller, and takes that for the width. */
const look = (width) => {
  const found = [];
  const tooWide = document.documentElement.scrollWidth - width;
  if (tooWide > 0) found.push(`the page is ${tooWide} px too wide`);
  for (const part of document.querySelectorAll('.page-body > *')) {
    const { right } = part.getBoundingClientRect();
    const page = part.parentElement;
    const beyond = Math.round(right - page.getBoundingClientRect().right + parseFloat(getComputedStyle(page).paddingRight));
    if (beyond > 0) found.push(`"${part.innerText.trim().slice(0, 12)}" goes ${beyond} px into the margin`);
  }
  for (const line of document.querySelectorAll('.page p, .page h1, .page h2, .shop p, .shop h2, .shop .btn, .shelf-tag, .segmented button, .got-card p, .got-card .btn')) {
    if (line.scrollWidth > line.clientWidth + 1) found.push(`"${line.innerText.slice(0, 12)}" is ${line.scrollWidth - line.clientWidth} px wider than its place`);
  }
  for (const line of document.querySelectorAll('.page-foot p')) {
    const { width: room, height } = line.getBoundingClientRect();
    if (height > room) found.push(`"${line.innerText}" is squeezed into ${Math.round(room)} px`);
  }
  const act = document.querySelector('.shop-act')?.getBoundingClientRect().top ?? Infinity;
  for (const line of document.querySelectorAll('.shop-say h2, .shop-say p')) {
    const { bottom, height } = line.getBoundingClientRect();
    if (height > 0 && bottom > act + 1) found.push(`"${line.innerText.slice(0, 12)}" goes ${Math.round(bottom - act)} px under the buttons`);
  }
  // Safari paints its toolbar in the colour of a bar at the foot of the screen. If that has none to its name,
  // it takes what it sees most of there: the yellow of a wide button.
  for (const bar of document.querySelectorAll('.page-foot, .sheet-actions')) {
    if (!getComputedStyle(bar).backgroundColor.startsWith('rgb(')) found.push(`the bar around "${bar.innerText.trim()}" has no colour of its own`);
  }
  const sheet = document.querySelector('.sheet');
  // The smallest phone has no room for all of it.
  const unread = sheet?.querySelector('.howto') && width > 320 ? sheet.scrollHeight - sheet.clientHeight : 0;
  if (unread > 1) found.push(`the last ${unread} px are out of sight until it is scrolled`);
  for (const el of (sheet ?? document).querySelectorAll('button, input, summary')) {
    if (el.closest('details:not([open])') && el.tagName !== 'SUMMARY') continue;
    el.scrollIntoView({ block: 'nearest' });
    const at = el.getBoundingClientRect();
    const onTop = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
    const inView = at.left >= -1 && at.right <= width + 1 && at.top >= -1 && at.bottom <= innerHeight + 1;
    if (!inView || !onTop || !(el.contains(onTop) || onTop.contains(el))) {
      found.push(`"${(el.textContent || el.placeholder || el.type).trim()}" cannot be pressed`);
    }
  }
  return found;
};

/** `only`: some of the phones, by their place in the list. */
export async function checkScreens(only) {
  const browser = await launchWebKit();
  await each(Object.entries(SIZES).filter((_, i) => !only || only.includes(String(i))), 2, async ([name, [width, height, insets, locale, phone]]) => {
    const problems = [];
    await each(Object.entries(SCREENS), 5, async ([screen, script]) => {
      const [run, query, options] = [script].flat();
      const server = await standIn({ answersHello: false });
      server.player.name = WIDEST.name;
      server.room.code = WIDEST.code;
      server.room.seats[0].name = server.room.seats[2].name = WIDEST.name;
      const { page, context, errors } = await openPhone(browser, { base: server.base, size: [width, height], insets, query, locale, ...phone, ...options });
      await page.waitForFunction(() => document.body.innerText.trim() !== '');
      await run(server, page);
      await sleep(600);
      await settled(page);
      for (const found of [...(await page.evaluate(look, width)), ...errors]) problems.push(`${screen}: ${found}`);
      await context.close();
      server.close();
    });
    report(`screens, ${name} (${width}×${height})`, problems);
  });
  await browser.close();
}
