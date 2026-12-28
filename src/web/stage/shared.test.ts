import { test } from 'node:test';
import assert from 'node:assert/strict';
import type * as THREE from 'three';
import { parseCards } from '../../engine/index.ts';
import { ITEMS } from '../../shared/shop.ts';
import { pretendBrowser, tidyUp } from './pretend.ts';

const room = pretendBrowser();
const { Stage, V } = await import('./stage.ts');
const { Band, CardThing, Heap, makeSlingshot, makeTable, makeTin, NumberThing, Seeds } = await import('./things.ts');
const { CardSet, PeelCard } = await import('./cards.ts');
const { TileSet } = await import('./tiles.ts');
const { Lantern, makeHome, makeOrange } = await import('./home.ts');
const { makeBowl } = await import('./china.ts');
const { Effects } = await import('./effects.ts');
const { SLAMS } = await import('./slams.ts');
const { PARTIES } = await import('./parties.ts');
const { CLOTHS } = await import('./cloths.ts');
const { sharedThings } = await import('./shared.ts');

const [ACE, KING] = parseCards('As Kh');
const BACKS = ITEMS.filter((item) => item.kind === 'back').map((item) => item.id);

/** A table with one of everything on it, where every slam comes down and every celebration is held. */
async function everything(stage: InstanceType<typeof Stage>) {
  const { scene } = stage;
  stage.frame({ eye: [0, 40, 41], look: [0, 0, -2], width: 23, at: 45, minFov: 23 });
  stage.start();
  for (const cloth of Object.keys(CLOTHS)) scene.add(makeTable(46, 74, cloth));
  const cards = new CardSet(12);
  cards.take(ACE!).p.set(-4, 1, 0);
  cards.take(null).p.set(4, 1, 0);
  cards.touch();
  const tiles = new TileSet(12, () => tiles.touch());
  tiles.take(3).p.set(0, 2, 6);
  tiles.touch();
  const seeds = new Seeds(40);
  for (let i = 0; i < 12; i++) seeds.fly(V(-6, 1, 0), V(6, 1, 0), { time: 0.5, delay: i * 0.02, high: 5 });
  const heap = new Heap(30, 3, 1.5);
  heap.set(30);
  const band = new Band();
  band.between(V(0, 1, 0), V(3, 2, 0), 0.2);
  const lantern = new Lantern(2);
  const home = makeHome();
  home.celebrate(2);
  const peel = new PeelCard(KING!, BACKS[1]!);
  scene.add(cards.mesh, tiles.mesh, seeds.mesh, heap.mesh, band.body, lantern.body, home.body, peel.body, makeTin(), makeSlingshot(), makeOrange(1.5), makeBowl());
  scene.add(new CardThing(ACE!).body, new CardThing(undefined, BACKS[0]!).body, new NumberThing('7', 3, 2.8).body);
  const step = (dt: number) => {
    seeds.step(dt);
    home.step(dt);
    lantern.step(stage.time, dt);
  };
  stage.frames.add(step);
  const fx = new Effects(stage);
  await room.run(100, 50);
  room.arrive();
  await room.run(100, 50);
  let over = 0;
  const shows = [...Object.values(SLAMS).map((slam) => slam({ fx, at: { x: 0, z: 0 }, k: 1, full: true, side: 1, hit() {} })), ...Object.values(PARTIES).map((party) => party({ fx, k: 1, full: true }))];
  for (const show of shows) void show.then(() => over++);
  for (let i = 0; i < 40 && over < shows.length; i++) await room.run(500, 50);
  assert.equal(over, shows.length, 'every slam and every celebration comes to an end');
  room.arrive();
  await room.run(4000, 50);
  fx.dispose();
}
const listeners = (thing: object): number => ((thing as { _listeners?: { dispose?: unknown[] } })._listeners?.dispose ?? []).length;

test('a table that has closed is let go of entirely, whatever was on it', { timeout: 110_000 }, async () => {
  let gone = 0;
  const watch = new FinalizationRegistry(() => gone++);
  const TABLES = 4;
  // In a function of its own: what a test still has in hand cannot be cleared away.
  const openAndClose = async () => {
    const canvas = room.canvas();
    watch.register(room.context(canvas), 'context');
    const stage = new Stage(canvas);
    await everything(stage);
    stage.dispose();
  };
  for (let i = 0; i < TABLES; i++) await openAndClose();
  // The frame that each had asked for before it closed comes, and finds nobody.
  await room.run(100, 50);
  const kept = sharedThings();
  assert.ok(kept.length > 20, `what tables share is known: ${kept.length} things`);
  const held = kept.filter((thing) => listeners(thing) > 0);
  assert.equal(held.length, 0, `${held.length} of ${kept.length} shared things still know a table that has closed`);
  await tidyUp();
  assert.equal(gone, TABLES, `${gone} of ${TABLES} tables could be cleared away`);
});

test('what tables share is still there for the next table, and is drawn there', async () => {
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  stage.frame({ eye: [0, 40, 41], look: [0, 0, -2], width: 23, at: 45, minFov: 23 });
  stage.start();
  const cards = new CardSet(4);
  cards.take(ACE!).p.set(0, 1, 0);
  cards.touch();
  stage.scene.add(cards.mesh, makeTable(46, 74), makeOrange(1.5));
  await room.run(100, 50);
  const { uploads } = room.counts(canvas);
  assert.ok(uploads >= 3, `the pictures are handed over again: ${uploads}`);
  const drawn = sharedThings().filter((thing) => listeners(thing) > 0).length;
  assert.ok(drawn >= 3, `${drawn} shared things are in use at this table`);
  stage.dispose();
});
