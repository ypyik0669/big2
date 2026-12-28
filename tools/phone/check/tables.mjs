// The 3D tables of all games, on every screen, with as many people as can sit there and the longest names there are:
// is everything on the screen that has to be read or pressed, and does nothing lie on top of it?
// The positions are real ones: the game's own rules and bots play until this player has something to do.
import { GAMES } from '../../../src/games/index.ts';
import { each, glance, launchChrome, openPhone, report, sleep } from './browser.mjs';
import { ITEMS } from '../../../src/shared/shop.ts';
import { lookOf, standIn, WIDEST } from './stand-in.mjs';

const SIZES = {
  'iPhone 18 Pro': [402, 714],
  'iPhone 18 Pro, from the home screen': [402, 874, { top: 62, bottom: 34 }],
  'iPhone 18 Pro sideways': [874, 330, { left: 62, right: 62, bottom: 20 }],
  'iPhone SE': [375, 548],
  'iPhone SE sideways': [667, 313],
  'small Android, in English': [360, 616, undefined, 'en-US'],
  'iPad Air': [820, 1106],
  'iPad Air sideways': [1180, 746],
};

/** The same games every time. */
function dice(seed) {
  let at = seed;
  return () => (at = (at * 48271) % 2147483647) / 2147483647;
}
/** Plays with bots until the wanted moment, and says what the player in the first seat is told then. */
function moment(id, wanted, seed) {
  const game = GAMES[id];
  const random = dice(seed);
  const options = game.readOptions({});
  const fresh = () => game.create(options, game.seats.max);
  let state = fresh();
  for (let step = 0; step < 20_000; step++) {
    if (wanted(game, state)) return state;
    if (game.result(state)) state = fresh();
    else if (game.needsDeal(state)) state = game.deal(state, () => Math.floor(random() * 256));
    else {
      const [seat] = game.waitingFor(state);
      const done = game.apply(state, seat, game.bot(state, seat, random));
      if (!done.ok) throw new Error(`${id}: the bot in seat ${seat} did something that is not allowed: ${done.error}`);
      state = done.state;
    }
  }
  throw new Error(`${id}: this moment never comes`);
}
/** Points as large as they get. */
const MOMENTS = {
  'asked for the first time': (game, state) => !game.needsDeal(state) && game.waitingFor(state).includes(0),
  'asked in the middle of it': (game, state) => !game.needsDeal(state) && game.waitingFor(state).includes(0) && Math.max(...(game.view(state, 0).points ?? [0]).map(Math.abs)) > 2,
  'between two rounds': (game, state) => game.needsDeal(state) && game.pause(state) > 0,
  'at the end': (game, state) => game.result(state) !== null,
};

/** Runs in the page. */
const look = (width) => {
  const found = [];
  const seen = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  const box = (el) => el.getBoundingClientRect();
  const text = (el) => `"${(el.ariaLabel || el.innerText || el.className).trim().replace(/\s+/g, ' ').slice(0, 24)}"`;
  const outside = ({ left, right, top, bottom }) => left < -1 || right > width + 1 || top < -1 || bottom > innerHeight + 1;
  const over = (a, b, by = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
  const end = document.querySelector('.play-end, .hand-sheet');
  if (document.documentElement.scrollWidth > width) found.push(`the page is ${document.documentElement.scrollWidth - width} px too wide`);

  for (const el of seen('.play button')) {
    if (el.closest('.unseen') || (end && !end.contains(el))) continue;
    const at = box(el);
    if (outside(at)) found.push(`${text(el)} is not on the screen: ${[at.left, at.top, at.right, at.bottom].map(Math.round)}`);
    // Cards overlap, and what is to be seen of one is its left side.
    const x = el.matches('.rack-tile') ? at.left + 8 : at.left + at.width / 2;
    const top = document.elementFromPoint(x, at.top + at.height / 2);
    if (!el.disabled && !(top && (el.contains(top) || top.contains(el)))) found.push(`something lies on ${text(el)}: ${top?.className}`);
  }
  for (const el of seen('.play .btn, .play h1, .play h2, .segmented button')) if (el.scrollWidth > el.clientWidth + 1) found.push(`${text(el)} is ${el.scrollWidth - el.clientWidth} px wider than its place`);
  if (end) {
    const next = seen('.play-end .btn-primary, .hand-actions .btn-primary').at(-1);
    if (!next) found.push('there is no way on');
    return found;
  }
  const names = seen('.seat-name > span, .strip-seat, .plates .plate, .lamp span');
  for (const el of names) {
    if (outside(box(el))) found.push(`the name ${text(el)} is not on the screen`);
    const name = el.querySelector('i, .plate-name, span') ?? el;
    if (name.scrollWidth > name.clientWidth + 1 && name.clientWidth < 26) found.push(`of the name ${text(el)} only ${name.clientWidth} px are left`);
  }
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => over(box(a), box(b)) && found.push(`the names ${text(a)} and ${text(b)} lie on each other`)));
  const bar = seen('.play-bar button, .play-where > *, .play-bar .chips');
  for (const el of names) for (const other of bar) if (over(box(el), box(other))) found.push(`the name ${text(el)} lies on ${text(other)}`);
  const line = document.querySelector('.play-line');
  if (line && line.innerText.trim() && outside(box(line))) found.push('the line that says what to do is not on the screen');
  // This player's own cards, clear of the words below them.
  const { scene } = window;
  const cards = typeof scene.own === 'function' ? scene.own() : (scene.rects?.() ?? []);
  const foot = line ? box(line).top : innerHeight;
  for (const { card, tile, on, x, y, w, h } of cards) {
    const what = card ?? tile ?? on;
    if (x < -4 || x + w > width + 4 || y < 0) found.push(`${what} is not on the screen`);
    else if (y + h > foot + 14) found.push(`${what} goes ${Math.round(y + h - foot)} px under the words`);
  }
  if (!(window.stage?.cost.triangles > 500)) found.push('there is no table');
  return found;
};

export async function checkTables() {
  const browser = await launchChrome();
  const cloths = ITEMS.filter(({ kind }) => kind === 'cloth').map(({ id }) => id);
  await each(Object.entries(SIZES), 4, async ([name, [width, height, insets, locale]]) => {
    // Another cloth on every phone, and another back for every person at the table.
    const cloth = cloths[Object.keys(SIZES).indexOf(name) % cloths.length];
    const problems = [];
    const server = await standIn({ answersHello: false });
    server.player.name = WIDEST.name;
    const { page, context, errors } = await openPhone(browser, { base: server.base, size: [width, height], insets, query: '?look', locale });
    await page.waitForFunction(() => document.body.innerText.trim() !== '');
    // A finger that is just coming down on the table when the result comes up under it.
    await page.evaluate(() =>
      new MutationObserver(() => {
        const way = document.querySelector('.play-end .btn-primary, .hand-actions .btn-primary');
        if (!way || way.dataset.tapped) return;
        way.dataset.tapped = 'yes';
        way.click();
      }).observe(document.body, { childList: true, subtree: true }),
    );
    let seq = 1;
    for (const [id, game] of Object.entries(GAMES)) {
      const seats = Array.from({ length: game.seats.max }, (_, i) => (i % 3 === 1 ? { kind: 'bot', botNo: i } : { kind: 'human', name: WIDEST.name, connected: i !== 2, look: { ...lookOf(i), ...(i === 0 ? { cloth } : {}) } }));
      const room = { ...server.room, game: id, options: game.readOptions({}), phase: 'playing', yourSeat: 0, seats };
      server.send({ t: 'welcome', player: server.player });
      server.send({ t: 'room', room });
      for (const [when, wanted] of Object.entries(MOMENTS)) {
        const state = moment(id, wanted, 7 + when.length);
        const asked = !game.needsDeal(state) && !game.result(state) && game.waitingFor(state).includes(0);
        const commit = `${id}${when}`.padEnd(64, '-');
        const view = game.view(state, 0);
        const between = game.needsDeal(state);
        server.table(view, { game: id, seq: ++seq, commit, ask: asked ? seq : null, turn: game.turnOf(state), deadline: asked ? Date.now() + 20_000 : null, since: asked ? Date.now() : null, nextAt: between ? Date.now() + 9000 : null });
        const over = game.result(state);
        if (over) server.send({ t: 'tableOver', result: { game: id, seats, yourSeat: 0, round: 1, ...over, pool: 400, paid: over.places.map((place) => (place === 0 ? 400 : 0)), yourDelta: -100, view, seed: 'x', commit } });
        await page.waitForFunction((commit) => window.stage?.time > 60 && window.scene, commit);
        await sleep(over ? 420 : 260);
        // After mahjong it first says what the last hand was worth.
        if (over && !(await page.locator('.play-end, .hand-sheet').count())) problems.push(`${id}: a tap that was meant for the table took the result away`);
        if (server.got.splice(0).some(({ t }) => t === 'ready')) problems.push(`${id}: a tap that was meant for the table took away what the hand was worth`);
        for (const what of await page.evaluate(look, width)) problems.push(`${id}, ${when}: ${what}`);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${id}-${name.replace(/\W+/g, '-')}-${when.replace(/\W+/g, '-')}.png` });
      }
      // Back to the lobby, so that the next game starts with a table of its own.
      server.send({ t: 'room', room: null });
      await page.evaluate(() => delete window.stage);
      // Somebody without a seat still sees how it ended: the last hand of mahjong, a celebration, and the result.
      const hand = page.locator('.hand-actions .btn-primary');
      if (await hand.count()) {
        await glance();
        await hand.tap();
      }
      await page.waitForSelector('.play-end .btn-primary').catch(() => problems.push(`${id}: there is no result for somebody who has lost their seat`));
      await glance();
      await page.locator('.play-end .btn-primary').tap();
      await page.waitForSelector('.posters');
    }
    report(`tables, ${name} (${width}×${height})`, [...new Set([...problems, ...errors])]);
    await context.close();
    server.close();
  });
  await browser.close();
}
