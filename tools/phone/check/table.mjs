// Does anything on the table cover anything else, or run off the screen? Asked in five positions of the game
// at every size of screen that matters.
import { each, launchWebKit, openPhone, report, settled, sleep, TABLES_AT_ONCE } from './browser.mjs';
import { HAND, standIn, WIDEST } from './stand-in.mjs';

// What Safari leaves of the screen with its bars showing: phones upright, phones sideways, then tablets.
const SIZES = {
  'iPhone SE': [375, 548],
  'iPhone 13 mini': [375, 628],
  'iPhone 15': [393, 659],
  'iPhone 15, from the home screen': [393, 852, { top: 59, bottom: 34 }],
  'iPhone 16 Pro': [402, 681],
  'iPhone 18 Pro': [402, 714],
  'iPhone Pro Max': [430, 739],
  'small Android': [360, 616],
  'tall Android': [412, 780],
  'small Android, its font still on the way': [360, 616, undefined, { fontless: true }],
  'iPhone SE sideways': [667, 331],
  'iPhone SE sideways, several tabs open': [667, 285],
  'iPhone 15 sideways': [852, 330, { left: 59, right: 59, bottom: 21 }],
  'iPhone 18 Pro sideways': [874, 338, { left: 62, right: 62, bottom: 20 }],
  'iPhone 18 Pro sideways, several tabs open': [874, 292, { left: 62, right: 62, bottom: 20 }],
  'iPhone Pro Max sideways': [932, 367, { left: 59, right: 59, bottom: 21 }],
  'iPad mini': [744, 1059],
  'iPad Air': [820, 1106],
  'iPad mini sideways': [1133, 670],
  'iPad sideways': [1180, 746],
  'iPad Pro 13 sideways': [1376, 958],
};

const LONG_NAME = { kind: 'human', name: '一二三四五六七八九十甲乙丙丁戊己', connected: true };
/** Whose turn a game starts with, and the moves from there, each the way the server would tell it. */
const POSITIONS = {
  'leading': [0],
  'five cards to beat': [
    2,
    { turn: 3, last: { seat: 2, cards: '3c 4h 5s 6c 7h' } },
    { turn: 0, last: { seat: 3, cards: '10d Jc Qh Ks Ac' } },
  ],
  'waiting for a long name': [
    2,
    { turn: 3, last: { seat: 2, cards: '4c 4s' } },
    { turn: 0, last: { seat: 3, cards: '8d 8s' }, counts: [13, 13, 1, 10] },
    { turn: 1, passed: [true, false, false, false] },
  ],
  'six cards left': [3, { turn: 0, cards: '4h 7h 10c 10h 10s Kd', last: { seat: 3, cards: '9h' } }],
  // Comes last. Picking takes a tap, and at the first tap the phone asks about motion. This player says no, so the table tells them what they miss.
  'a card picked, motion refused': [3, { turn: 0, cards: HAND, last: { seat: 3, cards: '4h' } }],
};
const refuseMotion = () => ((window.DeviceOrientationEvent ??= class {}).requestPermission = async () => 'denied');

/**
 * Runs in the page. With `shouting`, it looks only at what the others call out: that stands for a moment, so it has to
 * be watching before they play, and looks as soon as their cards have landed.
 */
const look = async ({ width, height, insets, onTable, shouting }) => {
  if (shouting) {
    const flying = () => document.querySelector('.pile').getAnimations({ subtree: true }).some(({ playState }) => playState === 'running');
    const until = performance.now() + 8000;
    while ((document.querySelectorAll('.rival-says').length < 2 || flying()) && performance.now() < until) await new Promise(requestAnimationFrame);
  }
  const found = [];
  // Safari looks for a letter like this one in every font there is on the phone, one after the other.
  // That takes a third of a second the first time, or several, with the table frozen meanwhile.
  if (/[\uFE0E\uFE0F]/.test(document.body.textContent)) found.push('a symbol is written as a letter instead of drawn');
  const box = (el) => el.getBoundingClientRect();
  // The box of the words themselves, not of the line that holds them, but no more of them than it shows.
  const words = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const line = box(el);
    const left = Math.max(text.left, line.left);
    const top = Math.max(text.top, line.top - 4);
    return new DOMRect(left, top, Math.min(text.right, line.right) - left, Math.min(text.bottom, line.bottom + 4) - top);
  };
  const things = [];
  const add = (name, el, measure = box) => {
    if (!el || el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') return;
    const at = measure(el);
    if (at.width > 0 && at.height > 0) things.push({ name, at });
  };
  for (const [name, selector] of [['status', '.status-text'], ['clock', '.status-clock'], ['hint', '.hint'], ['caption', '.trick-caption']]) {
    const el = document.querySelector(selector);
    if (!el?.innerText.trim()) continue;
    add(name, el, words);
    if (el.scrollWidth > el.clientWidth + 1) found.push(`the ${name} is cut short: "${el.innerText}"`);
  }
  // The round is told where there is room for it, and left out where there is not.
  const round = document.querySelector('.bar-round');
  if (round.scrollWidth > round.clientWidth + 1 && box(round).top < box(round.parentElement).bottom) found.push('the round is cut short');
  for (const el of document.querySelectorAll('.rival')) add(`the ${el.dataset.place} player's tag`, el.querySelector('.rival-tag'));
  const played = [...document.querySelectorAll('.pile-play[data-top] .card')];
  if (played.length !== onTable) found.push(`${played.length} cards lie on the table, not the ${onTable} last played`);
  played.forEach((el, i) => add(`played card ${i + 1}`, el));
  add('the table code', document.querySelector('.bar-where'), words);
  add('the chips', document.querySelector('.bar-chips'));
  document.querySelectorAll('.bar button').forEach((el) => add(`the button ${el.ariaLabel}`, el.querySelector('svg') ?? el));
  document.querySelectorAll('.actions button').forEach((el) => add(`the button ${el.innerText}`, el));

  const shouts = [...document.querySelectorAll('.rival-says')];
  if (shouting) {
    if (shouts.length !== 2) found.push(`${shouts.length} players call out, not 2`);
    played.forEach((el, i) => things.push({ name: `the rank of played card ${i + 1}`, at: box(el.querySelector('.rank')) }));
    for (const shout of shouts) {
      const a = box(shout);
      const name = `the ${shout.closest('.rival').dataset.place} player's shout`;
      if (a.left < 0 || a.right > width || a.top < 0) found.push(`${name} runs off the screen`);
      for (const b of things.filter((thing) => !thing.name.startsWith('played'))) {
        const x = Math.min(a.right, b.at.right) - Math.max(a.left, b.at.left);
        const y = Math.min(a.bottom, b.at.bottom) - Math.max(a.top, b.at.top);
        if (x > 4 && y > 4) found.push(`${name} covers ${b.name} by ${Math.round(x)}×${Math.round(y)}`);
      }
    }
    return found;
  }

  things.forEach((a, i) => {
    for (const b of things.slice(i + 1)) {
      if (a.name.startsWith('played') && b.name.startsWith('played')) continue;
      const x = Math.min(a.at.right, b.at.right) - Math.max(a.at.left, b.at.left);
      const y = Math.min(a.at.bottom, b.at.bottom) - Math.max(a.at.top, b.at.top);
      if (x > 2 && y > 2) found.push(`${a.name} and ${b.name} overlap by ${Math.round(x)}×${Math.round(y)}`);
    }
    const { left = 0, right = 0, top = 0, bottom = 0 } = insets;
    if (a.at.left < left - 1 || a.at.top < top - 1 || a.at.right > width - right + 1 || a.at.bottom > height - bottom + 1) {
      found.push(`${a.name} runs off the screen`);
    }
  });

  // What is on top at the corner of a card must be that card, or its rank cannot be read.
  const covered = (card) => {
    const corner = box(card.querySelector('.rank'));
    return [[0.5, 0.5], [0.3, 0.35], [0.7, 0.7]].some(([x, y]) => {
      const onTop = document
        .elementsFromPoint(corner.left + corner.width * x, corner.top + corner.height * y)
        .find((el) => getComputedStyle(el).pointerEvents !== 'none' && !el.matches('.felt, .scene, .table, .me'));
      return onTop && !card.contains(onTop);
    });
  };
  played.forEach((card, i) => {
    const { height } = box(card.querySelector('.rank'));
    if (covered(card)) found.push(`the rank of played card ${i + 1} is covered`);
    if (height < 11) found.push(`the rank of played card ${i + 1} is only ${height.toFixed(0)} px tall`);
  });
  // A big hand has more cards than a phone can show at once. A small one is shown whole.
  const hand = [...document.querySelectorAll('.fan-card')];
  if (hand.length <= 6) {
    hand.forEach((card, i) => {
      const corner = box(card.querySelector('.rank'));
      if (corner.left < 0 || corner.right > width) found.push(`the rank of card ${i + 1} of the hand runs off the screen`);
      else if (covered(card)) found.push(`the rank of card ${i + 1} of the hand is covered`);
    });
  }
  // While it is being read it may lie over the others and the bar, but the clock runs: not over what there is to beat.
  const notice = document.querySelector('.notice');
  if (notice) {
    const a = box(notice);
    if (a.left < 0 || a.right > width) found.push('the notice runs off the screen');
    for (const { name, at: b } of things.filter((thing) => ['status', 'clock', 'hint', 'caption'].includes(thing.name))) {
      if (a.bottom > b.top + 2 && a.top < b.bottom - 2 && a.right > b.left && a.left < b.right) found.push(`the notice covers the ${name}`);
    }
  }
  const { scrollWidth, scrollHeight } = document.documentElement;
  if (scrollWidth > width || scrollHeight > height + 1) found.push('the page scrolls');
  return found;
};

export async function checkTable() {
  const browser = await launchWebKit();
  await each(Object.entries(SIZES), TABLES_AT_ONCE, async ([name, [width, height, insets, options]]) => {
    const problems = [];
    const server = await standIn();
    server.room.code = WIDEST.code;
    server.room.round = 28;
    server.player.chips = 88_888;
    server.view({ seq: 1, turn: 2 });
    const { page, context, errors } = await openPhone(browser, { base: server.base, size: [width, height], insets, ...options });
    await page.waitForSelector('.fan-card');
    await page.evaluate(refuseMotion);
    await sleep(700);
    const seats = structuredClone(server.room.seats);
    for (const [position, [first, ...steps]] of Object.entries(POSITIONS)) {
      server.room.seats = position.includes('long name') ? seats.map((seat, i) => (i === 0 ? seat : LONG_NAME)) : seats;
      server.send({ t: 'room', room: server.room });
      let seq = 2;
      // Each position is a game of its own, so the last one leaves nothing behind.
      server.view({ seq: seq++, turn: first, last: null, passed: [false, false, false, false], counts: [13, 13, 13, 13], deckCommit: position.padEnd(64, '0') });
      const onTable = steps.findLast((step) => step.last)?.last.cards.split(' ').length ?? 0;
      const lookNow = async (shouting) => {
        for (const found of await page.evaluate(look, { width, height, insets: insets ?? {}, onTable, shouting })) problems.push(`${position}: ${found}`);
      };
      const watching = steps.length > 1 ? lookNow(true) : undefined;
      for (const step of steps) {
        await sleep(80);
        server.view({ seq: seq++, ...step });
      }
      await watching;
      await settled(page);
      if (position.startsWith('a card picked')) {
        await page.getByRole('button', { name: '提示' }).tap();
        await page.locator('.notice').waitFor();
        await settled(page);
      }
      await lookNow(false);
    }
    report(`table, ${name} (${width}×${height})`, [...problems, ...errors]);
    await context.close();
    server.close();
  });
  await browser.close();
}
