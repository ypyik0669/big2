import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pretendBrowser } from './pretend.ts';

const room = pretendBrowser();
const { sound } = await import('../sound.ts');
const { sfx } = await import('./sfx.ts');
sound.unlock();
room.soundParts();

/** Every sound of the 3D tables, as large as it is ever asked for. */
const SOUNDS: Record<string, () => void> = {
  creak: () => sfx.creak(0.8), snap: () => sfx.snap(), hold: () => sfx.hold(), goal: () => sfx.goal(), post: () => sfx.post(), wide: () => sfx.wide(), 'seeds 24': () => sfx.seeds(24, 0.4),
  'seeds 60': () => sfx.seeds(60, 0.9), card: () => sfx.card(1), peel: () => sfx.peel(0.5), rattle: () => sfx.rattle(0.9), china: () => sfx.china(), cloth: () => sfx.cloth(), shuffle: () => sfx.shuffle(),
  shut: () => sfx.shut(), clack: () => sfx.clack(1), feel: () => sfx.feel(), wash: () => sfx.wash(0.95), 'wash, longest': () => sfx.wash(), slam: () => sfx.slam(), durian: () => sfx.durian(1), crackers: () => sfx.crackers(1.1),
  shatter: () => sfx.shatter(), mend: () => sfx.mend(), cup: () => sfx.cup(0.45), fruit: () => sfx.fruit(0.9), toss: () => sfx.toss(2), drum: () => sfx.drum('xoxoxx*', 0.12), slipper: () => sfx.slipper(),
  win: () => sfx.win(), rockets: () => sfx.rockets(7), count: () => sfx.count(6), tick: () => sfx.tick(),
};
const partsOf = (make: () => void): number => {
  room.soundParts();
  make();
  return room.soundParts();
};

test('tiles being washed, and a table that is hit, are a handful of parts: they come at the start of every hand', async () => {
  sfx.warm();
  await new Promise((done) => setTimeout(done, 20));
  assert.ok(partsOf(SOUNDS.wash!) <= 8, 'a wash');
  assert.ok(partsOf(SOUNDS['wash, longest']!) <= 8, 'the longest wash');
  assert.ok(partsOf(SOUNDS.slam!) <= 20, 'a slam');
  assert.ok(partsOf(SOUNDS.slipper!) <= 30, 'a slipper');
  assert.ok(partsOf(SOUNDS.durian!) <= 60, 'a durian');
});

test('no sound of the tables is put together from more than 150 parts in one go, but a pour of sixty seeds, firecrackers, a bowl that breaks and seven rockets', () => {
  const many = Object.entries(SOUNDS).map(([name, make]) => [name, partsOf(make)] as const);
  const over = many.filter(([, parts]) => parts > 150).map(([name]) => name);
  assert.deepEqual(over, ['seeds 60', 'crackers', 'shatter', 'rockets'], many.map(([name, parts]) => `${name} ${parts}`).join(', '));
  // And those four are what they were: nothing has crept in.
  for (const [name, parts] of many) assert.ok(parts <= 300, `${name}: ${parts} parts`);
});

test('the stretch of knocking tiles is worked out once, not for every sound', () => {
  const engine = sound as unknown as { record(samples: Float32Array): AudioBuffer | null };
  const { record } = engine;
  let recorded = 0;
  engine.record = function (this: unknown, samples: Float32Array) {
    recorded++;
    return record.call(this, samples);
  };
  try {
    sfx.wash(0.95);
    sfx.slam();
    sfx.warm();
    sfx.wash();
  } finally {
    engine.record = record;
  }
  assert.equal(recorded, 0, 'it was there from the first time anybody asked');
});

test('a sound that goes wrong while it is put together does not send the sounds after it into the hall', () => {
  const engine = sound as unknown as { bus: object; out: object; hall: object };
  assert.equal(engine.bus, engine.out);
  assert.throws(() => sound.make(() => {
    assert.equal(engine.bus, engine.hall, 'the sounds of the 3D tables are made in the hall');
    throw new Error('a recipe gone wrong');
  }));
  assert.equal(engine.bus, engine.out, 'and afterwards the flat table has its own again');
});

test('nothing is put together while a rehearsal is on, or with sound switched off', () => {
  sound.hush = true;
  assert.equal(partsOf(SOUNDS.slam!), 0);
  sound.hush = false;
  sound.enabled = false;
  assert.equal(partsOf(SOUNDS.wash!), 0);
  sound.enabled = true;
});

test('the first wash of a page does not work the stretch out in the moment it is asked for: that moment belongs to the table that is opening', async () => {
  // A page of its own: nothing has been washed on it yet.
  const elsewhere = './sfx.ts?a-page-of-its-own';
  const { sfx: first } = (await import(elsewhere)) as typeof import('./sfx.ts');
  const engine = sound as unknown as { record(samples: Float32Array): AudioBuffer | null };
  const { record } = engine;
  let recorded = 0;
  engine.record = function (this: unknown, samples: Float32Array) {
    recorded++;
    return record.call(this, samples);
  };
  try {
    room.soundParts();
    first.wash(0.95);
    assert.equal(recorded, 0, 'not now');
    const atOnce = room.soundParts();
    assert.ok(atOnce > 0 && atOnce <= 4, `what is under the knocking is heard at once: ${atOnce} parts`);
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(recorded, 1, 'a moment later');
    assert.ok(room.soundParts() >= 2, 'and the knocking with it');
    // From then on it is there.
    first.slam();
    assert.equal(recorded, 1);
  } finally {
    engine.record = record;
  }
});
