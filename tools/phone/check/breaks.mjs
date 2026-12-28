// A phone that is put away, or loses touch, in the middle of any movement at the table: once it is looked at again, the
// table has to be exactly as somebody sees it who has just opened the page. Nothing may be left lying about, and the camera
// has to be back in its place.
import { GAMES } from '../../../src/games/index.ts';
import { slamsIn } from '../../../src/games/slams.ts';
import { ITEMS } from '../../../src/shared/shop.ts';
import { each, launchChrome, openPhone, report, sleep } from './browser.mjs';
import { lookOf, standIn } from './stand-in.mjs';

/** After so many milliseconds something else happens. The pictures move four times as fast. */
const BREAKS_MS = [40, 110, 200, 320, 480, 700];
const FASTER = 4;

function dice(seed) {
  let at = seed;
  return () => (at = (at * 48271) % 2147483647) / 2147483647;
}
/** Steps of a session played by bots, those with the most to show first. */
function steps(id, seed) {
  const game = GAMES[id];
  const random = dice(seed);
  let state = game.create(game.readOptions({}), Math.min(5, game.seats.max));
  const all = [];
  while (!game.result(state) && all.length < 900) {
    const before = game.view(state, 0);
    if (game.needsDeal(state)) state = game.deal(state, () => Math.floor(random() * 256));
    else {
      const [seat] = game.waitingFor(state);
      state = game.apply(state, seat, game.bot(state, seat, random)).state;
    }
    const over = game.result(state);
    // What is worth a slam, and the end with its celebration, come first.
    const loud = slamsIn(id, state.happened).length > 0 || over !== null;
    all.push({ before, view: game.view(state, 0), events: state.happened, shows: game.shows(state) + (loud ? 100 : 0), over });
  }
  // One of every kind of happening.
  const kinds = new Map();
  for (const step of all) {
    const kind = step.events.map(({ type }) => type).filter((type, i, types) => types.indexOf(type) === i).join('+');
    if (step.shows > 0.2 && (!kinds.has(kind) || kinds.get(kind).shows < step.shows)) kinds.set(kind, step);
  }
  return [...kinds].map(([kind, step]) => ({ kind, ...step })).sort((a, b) => b.shows - a.shows).slice(0, 7);
}

/** Runs in the page: everything that can be seen on the table, and where the camera is. */
const inventory = () => {
  const { scene, stage } = window;
  const round = (n) => Math.round(n * 10) / 10 + 0;
  const things = [];
  const visit = (thing) => {
    if (!thing.visible) return;
    if (thing.isInstancedMesh) return;
    if (thing.isMesh) {
      thing.updateWorldMatrix(true, false);
      const { elements: e } = thing.matrixWorld;
      // Lanterns swing.
      if (e[14] === -24 || (e[13] > 9 && e[14] === -20)) return;
      things.push([thing.geometry.type, round(e[12]), round(e[13]), round(e[14])].join(' '));
    }
    thing.children.forEach(visit);
  };
  visit(stage.scene);
  const { fx } = scene.looks;
  const lying = (set) => (set ? set.all.filter((one) => one.on).length : 0);
  return {
    cards: lying(scene.cards), tiles: lying(scene.tiles), effects: fx.body.children.length, party: document.querySelectorAll('[data-party]').length, heap: scene.heap?.mesh?.count ?? 0,
    eye: [stage.eye.x, stage.eye.y, stage.eye.z].map(round).join(' '), look: [stage.look.x, stage.look.y, stage.look.z].map(round).join(' '), speed: stage.speed,
    things: things.sort(),
  };
};
const settledInventory = async (page) => {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = JSON.stringify(await page.evaluate(inventory));
    if (now === last) return JSON.parse(now);
    last = now;
    await sleep(60);
  }
  return JSON.parse(last);
};

export async function checkBreaks(only) {
  const browser = await launchChrome();
  await each(Object.keys(GAMES).filter((id) => !only || only.includes(id)), 4, async (id) => {
    const problems = [];
    const phones = await Promise.all(
      ['broken off', 'just opened'].map(async () => {
        const server = await standIn({ answersHello: false });
        const { page, context, errors } = await openPhone(browser, { base: server.base, size: [393, 700], query: '?look' });
        await context.addInitScript(() => {});
        await page.evaluate((faster) => setInterval(() => window.stage?.speed === 1 && window.hurry && (window.stage.speed = faster), 20), FASTER);
        return { server, page, context, errors };
      }),
    );
    const game = GAMES[id];
    const people = Math.min(5, game.seats.max);
    const kinds = (kind) => ITEMS.filter((item) => item.kind === kind).map(({ id }) => id);
    const [slams, parties] = [kinds('slam'), kinds('party')];
    /** Everybody slams and celebrates in the same way, and in another way every time. */
    const dress = (nth) => {
      const at = Object.keys(GAMES).indexOf(id) + nth;
      const seats = Array.from({ length: people }, (_, i) => ({ kind: 'human', name: i ? `友${i}` : '阿明', connected: true, look: { ...lookOf(i), slam: slams[at % slams.length], party: parties[at % parties.length] } }));
      for (const { server } of phones) server.send({ t: 'room', room: { ...server.room, game: id, options: game.readOptions({}), phase: 'playing', yourSeat: 0, seats } });
      return seats;
    };
    for (const { server } of phones) server.send({ t: 'welcome', player: server.player });
    dress(0);
    let seq = 1;
    const [broken, opened] = phones;
    let nth = 0;
    for (const { kind, before, view, events, over } of steps(id, 41)) {
      const commit = kind.padEnd(64, '-');
      // Somebody who opens the page now.
      opened.server.table(view, { game: id, seq: ++seq, commit });
      const showing = (page) => page.waitForFunction(() => window.stage?.time > 30 && window.scene);
      await showing(opened.page);
      const want = await settledInventory(opened.page);
      for (const after of [BREAKS_MS[nth % BREAKS_MS.length], BREAKS_MS[(nth + 3) % BREAKS_MS.length]]) {
        nth++;
        const seats = dress(nth);
        broken.server.table(before, { game: id, seq: ++seq, commit: `${after}${commit}`.slice(0, 64) });
        await showing(broken.page);
        broken.server.table(view, { game: id, seq: ++seq, commit: `${after}${commit}`.slice(0, 64), events });
        // Who has won, for the celebration. The page does not show it before that is over.
        if (over) await broken.page.evaluate((winner) => (window.scene.looks.winner = () => winner), over.places.indexOf(0) % seats.length);
        await broken.page.evaluate(() => (window.hurry = true));
        await sleep(after);
        await broken.page.evaluate(() => (window.hurry = false));
        // Something has been missed: the table is put as it is now.
        broken.server.table(view, { game: id, seq: (seq += 3), commit: `${after}${commit}`.slice(0, 64) });
        await sleep(60);
        const have = await settledInventory(broken.page);
        const where = `${kind}, broken off after ${after * FASTER} ms`;
        for (const what of ['cards', 'tiles', 'effects', 'party', 'heap', 'eye', 'look', 'speed']) if (have[what] !== want[what]) problems.push(`${where}: ${what} ${have[what]} instead of ${want[what]}`);
        const more = have.things.filter((thing) => !want.things.includes(thing));
        const less = want.things.filter((thing) => !have.things.includes(thing));
        if (more.length + less.length > 0) problems.push(`${where}: there is ${more.slice(0, 3).join(', ') || 'nothing'} instead of ${less.slice(0, 3).join(', ') || 'nothing'}`);
      }
    }
    report(`breaks, ${id}`, [...new Set([...problems, ...phones.flatMap(({ errors }) => errors)])].slice(0, 12));
    for (const { context, server } of phones) {
      await context.close();
      server.close();
    }
  });
  await browser.close();
}
