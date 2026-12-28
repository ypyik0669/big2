import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, capOf, create, deal, isPair, sideToCall, STEP, view, type GateEvent, type GateState } from '../../games/gate/gate.ts';
import { pretendBrowser } from '../stage/pretend.ts';
import type { GateHud } from './gate-scene.ts';

const room = pretendBrowser();
const { Stage } = await import('../stage/stage.ts');
const { GateScene, pullFor, stakeAt, stakeBeside, stakesFor } = await import('./gate-scene.ts');

/** A game of three in which somebody stands before a gate. Always the same cards. */
function game(seedFrom = 11): GateState {
  let seed = seedFrom;
  const nextByte = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) & 255;
  return deal(create({ pairs: 'call', seconds: 15 }, 3), nextByte);
}
/** The table as the seat after the shooter's sees it, with all that has been shouted. */
async function table(state: GateState, { calm = false } = {}) {
  room.calm = calm;
  const me = (state.turn + 1) % 3;
  const canvas = room.canvas();
  const stage = new Stage(canvas);
  const shouts: string[] = [];
  const hud: Partial<GateHud> = {};
  const scene = new GateScene(stage, { seats: 3, me }, (change) => {
    Object.assign(hud, change);
    if (change.shout) shouts.push(change.shout.key);
  });
  stage.start();
  const play = async (events: GateEvent[], after: GateState) => {
    let over = false;
    const from = room.now();
    void scene.play(events, view(after, me)).then(() => (over = true));
    for (let i = 0; i < 400 && !over; i++) await room.run(50);
    assert.ok(over, 'it comes to an end');
    return room.now() - from;
  };
  await play(state.happened, state);
  return { canvas, stage, scene, shouts, hud, play, counts: room.counts(canvas) };
}
const shoot = (state: GateState, stake: number) => {
  const side = isPair(state.gate!) ? sideToCall(state) : undefined;
  const done = apply(state, state.turn, side ? { t: 'shoot', stake, side } : { t: 'shoot', stake });
  assert.ok(done.ok);
  return done as Extract<typeof done, { ok: true }> & { events: GateEvent[] };
};

test('when somebody shoots for everything in the tin, the whole table is told', async () => {
  const state = game();
  assert.ok(capOf(state) > STEP, 'there is more in the tin than the least one can risk');
  const { stage, shouts, play } = await table(state);
  shouts.length = 0;
  const done = shoot(state, capOf(state));
  await play(done.events, done.state);
  assert.equal(shouts[0], 'gate.all', `shouted: ${shouts.join(', ')}`);
  assert.ok(shouts.length >= 2, 'and then how it went');
  stage.dispose();
  room.calm = false;
});

test('a shot for less than the whole tin is a shot like any other', async () => {
  const state = game();
  const { stage, shouts, play } = await table(state);
  shouts.length = 0;
  const done = shoot(state, STEP);
  await play(done.events, done.state);
  assert.equal(shouts.includes('gate.all'), false, `shouted: ${shouts.join(', ')}`);
  stage.dispose();
});

test('for those who have asked for less movement the camera stays where it is and time does not slow down, and a shot takes as long as for everybody', async () => {
  const took: number[] = [];
  for (const calm of [false, true]) {
    const state = game();
    const { stage, play } = await table(state, { calm });
    const done = shoot(state, STEP);
    const eye = stage.eye.clone();
    let [moved, slowest] = [0, 1];
    const watch = () => {
      moved = Math.max(moved, stage.eye.distanceTo(eye));
      slowest = Math.min(slowest, stage.speed);
    };
    stage.frames.add(watch);
    took.push(await play(done.events, done.state));
    if (calm) assert.deepEqual([moved, slowest], [0, 1]);
    else assert.ok(moved > 3 && slowest < 0.5, `otherwise the camera flies ${moved.toFixed(1)} cm, and time slows to ${slowest}`);
    stage.dispose();
  }
  room.calm = false;
  assert.ok(Math.abs(took[0]! - took[1]!) <= 150, `${took[0]} ms with all the movement, ${took[1]} ms without`);
});

test('what a gate was made of is given back when the next one stands', async () => {
  let state = game();
  const { stage, play, counts } = await table(state);
  const held: number[] = [];
  let seed = 5;
  for (let turn = 0; turn < 9 && state.phase !== 'over'; turn++) {
    if (state.phase === 'deal') state = deal(state, () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) & 255);
    else {
      const done = apply(state, state.turn, { t: 'pass' });
      assert.ok(done.ok);
      state = done.state;
    }
    await play(state.happened, state);
    await room.run(300);
    held.push(counts.buffers);
  }
  assert.ok(held.length >= 6, `${held.length} gates have stood`);
  const [early, late] = [Math.max(...held.slice(0, 3)), Math.max(...held.slice(-3))];
  assert.ok(late <= early, `the graphics card holds ${held.join(', ')} lists of points, gate after gate`);
  stage.dispose();
});

test('before a gate the table is drawn often enough to see the banner stir, and no more', async () => {
  const state = game();
  const { stage } = await table(state);
  await room.run(4000);
  const before = stage.cost.drawn;
  await room.run(2000);
  const drawn = stage.cost.drawn - before;
  assert.ok(drawn >= 36 && drawn <= 50, `${drawn} pictures in two seconds`);
  stage.dispose();
});

/** How a shot went. */
const outcomeOf = (events: GateEvent[]) => events.flatMap((event) => (event.type === 'shot' ? [event.outcome] : []))[0];
/** Counts the slams at a table. */
function slamsAt(scene: InstanceType<typeof GateScene>): { n: number } {
  const count = { n: 0 };
  const looks = (scene as unknown as { looks: { slam(...all: unknown[]): Promise<void> } }).looks;
  const slam = looks.slam.bind(looks);
  looks.slam = (...all) => {
    count.n++;
    return slam(...all);
  };
  return count;
}

test('a goal for little is cheered and no more: nobody slams the table over it', async () => {
  for (let seed = 1; seed < 200; seed++) {
    const state = game(seed);
    if (state.phase !== 'aim') continue;
    const done = shoot(state, STEP);
    if (outcomeOf(done.events) !== 'goal') continue;
    const { stage, scene, shouts, play } = await table(state);
    const slams = slamsAt(scene);
    shouts.length = 0;
    await play(done.events, done.state);
    assert.ok(shouts.includes('gate.goal'), `shouted: ${shouts.join(', ')}`);
    assert.equal(slams.n, 0);
    stage.dispose();
    return;
  }
  assert.fail('no such game found');
});

test('a goal for a lot is worth a slam', async () => {
  for (let seed = 1; seed < 2000; seed++) {
    const state = game(seed);
    if (state.phase !== 'aim') continue;
    // Somebody misses with all there is, and the tin has twice as much for the next.
    const missed = shoot(state, capOf(state));
    if (outcomeOf(missed.events) === 'goal' || missed.state.phase !== 'aim' || capOf(missed.state) < 50) continue;
    const done = shoot(missed.state, 50);
    if (outcomeOf(done.events) !== 'goal') continue;
    const { stage, scene, play } = await table(state);
    await play(missed.events, missed.state);
    const slams = slamsAt(scene);
    await play(done.events, done.state);
    assert.equal(slams.n, 1);
    stage.dispose();
    return;
  }
  assert.fail('no such game found');
});

test('with little in the tin the sling stops at every ten', () => {
  assert.deepEqual(stakesFor(30), [10, 20, 30]);
  assert.deepEqual(stakesFor(120), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
  assert.deepEqual(stakesFor(0), []);
});

test('with a lot in the tin the sling stops at round figures, and at all of it', () => {
  assert.deepEqual(stakesFor(300), [10, 20, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300]);
  assert.deepEqual(stakesFor(370).slice(-3), [250, 300, 370]);
  assert.deepEqual(stakesFor(130).slice(-3), [100, 120, 130]);
  for (const cap of [130, 240, 500, 1000, 2400, 5000]) {
    const stops = stakesFor(cap);
    assert.equal(stops.at(-1), cap, 'all of it');
    // A pull is some 185 pixels long on a tall phone and 125 on a short one. Ten more stops for every nought on the tin.
    assert.ok(stops.length <= (cap <= 1000 ? 18 : 25), `${stops.length} stops for ${cap}: a thumb has to tell them apart`);
    assert.ok(stops.every((stop, i) => stop % STEP === 0 && stop > (stops[i - 1] ?? 0)), `in order, in tens: ${stops.join(' ')}`);
  }
});

test('every stop has the same share of the pull, the first comes after the slack and the last is all there is', () => {
  for (const cap of [10, 30, 120, 300, 370, 1000]) {
    const stops = stakesFor(cap);
    assert.equal(stakeAt(0.05, cap), 0, 'not pulled far enough for anything');
    assert.equal(stakeAt(0.13, cap), STEP);
    assert.equal(stakeAt(1, cap), cap);
    for (const stop of stops) assert.equal(stakeAt(pullFor(stop, cap), cap), stop, `${stop} of ${cap}`);
    const pulls = stops.map((stop) => pullFor(stop, cap));
    const gaps = pulls.slice(1).map((pull, i) => pull - pulls[i]!);
    assert.ok(gaps.every((gap) => Math.abs(gap - gaps[0]!) < 1e-9), `evenly: ${gaps.map((gap) => gap.toFixed(3)).join(' ')}`);
  }
  assert.equal(pullFor(0, 300), 0);
});

test('a stake between two stops, as a bot may choose it, is shown between them', () => {
  const [below, between, above] = [pullFor(60, 300), pullFor(70, 300), pullFor(80, 300)];
  assert.ok(below < between && between < above, `${below} ${between} ${above}`);
});

test('the buttons go from stop to stop', () => {
  assert.equal(stakeBeside(60, 300, 1), 80);
  assert.equal(stakeBeside(80, 300, -1), 60);
  assert.equal(stakeBeside(70, 300, 1), 80);
  assert.equal(stakeBeside(70, 300, -1), 60);
  assert.equal(stakeBeside(300, 300, 1), 300);
  assert.equal(stakeBeside(10, 300, -1), 10);
  assert.equal(stakeBeside(20, 30, 1), 30);
});

test('with only a little left in the tin, a shot for all of it is a shot like any other', async () => {
  for (let seed = 1; seed < 400; seed++) {
    const state = game(seed);
    if (state.phase !== 'aim' || capOf(state) !== 30) continue;
    // Somebody takes twenty of the thirty, and ten are left for the next.
    const taken = shoot(state, 20);
    if (outcomeOf(taken.events) !== 'goal' || taken.state.phase !== 'aim' || capOf(taken.state) !== 10) continue;
    const { stage, shouts, play } = await table(state);
    await play(taken.events, taken.state);
    shouts.length = 0;
    const done = shoot(taken.state, 10);
    await play(done.events, done.state);
    assert.equal(shouts.includes('gate.all'), false, `shouted: ${shouts.join(', ')}`);
    stage.dispose();
    return;
  }
  assert.fail('no such game found');
});
