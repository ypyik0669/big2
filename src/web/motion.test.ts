import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askSensors, asksFirst, createLeanMeter, createPushReader, createSway, createThrowDetector, upFrom, type Vector } from './motion.ts';

// --- A phone in a hand, as a rigid body: real turns and pushes in, what the browser reports out ---

type Matrix = number[][];
const RAD = Math.PI / 180;
const times = (a: Matrix, b: Matrix): Matrix => a.map((row) => b[0]!.map((_, j) => row.reduce((sum, value, k) => sum + value * b[k]![j]!, 0)));
const chain = (...all: Matrix[]): Matrix => all.reduce(times);
const turnX = (deg: number): Matrix => [[1, 0, 0], [0, Math.cos(deg * RAD), -Math.sin(deg * RAD)], [0, Math.sin(deg * RAD), Math.cos(deg * RAD)]];
const turnY = (deg: number): Matrix => [[Math.cos(deg * RAD), 0, Math.sin(deg * RAD)], [0, 1, 0], [-Math.sin(deg * RAD), 0, Math.cos(deg * RAD)]];
const turnZ = (deg: number): Matrix => [[Math.cos(deg * RAD), -Math.sin(deg * RAD), 0], [Math.sin(deg * RAD), Math.cos(deg * RAD), 0], [0, 0, 1]];
/** A direction in the room, as the device sees it. */
const seenFrom = (pose: Matrix, v: Vector): Vector => {
  const [x, y, z] = [0, 1, 2].map((j) => pose[0]![j]! * v.x + pose[1]![j]! * v.y + pose[2]![j]! * v.z);
  return { x: x!, y: y!, z: z! };
};
/** The angles a browser gives for a pose, worked out the way WebKit does it. */
const angles = (pose: Matrix): [number, number] => {
  const [a, b, c] = pose[2]! as [number, number, number];
  if (c > 0) return [Math.asin(b) / RAD, Math.atan2(-a, c) / RAD];
  const x = -Math.asin(b);
  return [(x + (x >= 0 ? -Math.PI : Math.PI)) / RAD, Math.atan2(a, -c) / RAD];
};
const upOf = (pose: Matrix, screenAngle = 0): Vector => upFrom(...angles(pose), screenAngle)!;
/** Leans a device from one pose to another in small steps and says how far the meter went, in degrees to the right. */
const measure = (pose: (share: number) => Matrix, screenAngle = 0): number => {
  const meter = createLeanMeter();
  let total = 0;
  for (let i = 0; i <= 40; i++) total += meter(upOf(pose(i / 40), screenAngle));
  return total;
};
const POSES: [string, number][] = [['on the lap', 25], ['as usual', 50], ['nearly upright', 80], ['past upright', 100], ['above the face, lying down', 160]];

test('leaning to the right counts to the right, in every position a phone is held', () => {
  for (const [name, pitch] of POSES) {
    // Two natural ways to lean: rolling the device about its long side, or turning it like a wheel. One of them always shows.
    const rolled = measure((share) => times(turnX(pitch), turnY(16 * share)));
    const turned = measure((share) => times(turnX(pitch), turnZ(-16 * share)));
    assert.ok(Math.max(rolled, turned) > 12, `${name}: rolled ${rolled.toFixed(1)}, turned ${turned.toFixed(1)}`);
    assert.ok(Math.min(rolled, turned) > -4.5, `${name}: the other way never works against it: ${rolled.toFixed(1)}, ${turned.toFixed(1)}`);
    const left = Math.min(measure((share) => times(turnX(pitch), turnY(-16 * share))), measure((share) => times(turnX(pitch), turnZ(16 * share))));
    assert.ok(left < -12, `${name}: and to the left ${left.toFixed(1)}`);
  }
});

test('leaning works the same with the device on its side', () => {
  // Turned a quarter to the left the browser says 90, a quarter to the right 270. (Checked in Safari.)
  assert.ok(measure((share) => chain(turnX(50), turnY(16 * share), turnZ(90)), 90) > 10);
  assert.ok(measure((share) => chain(turnX(50), turnY(16 * share), turnZ(-90)), 270) > 10);
  assert.ok(measure((share) => chain(turnX(50), turnY(16 * share), turnZ(180)), 180) > 10);
});

test('a hand that trembles while holding the device still does not move the cards', () => {
  for (const [name, pitch] of POSES) {
    const meter = createLeanMeter();
    let moved = 0;
    for (let i = 0; i < 900; i++) {
      const shake = (speed: number, phase: number) => 0.45 * Math.sin(i / speed + phase) + 0.35 * Math.sin(i / 2.1 + phase * 3);
      moved += Math.abs(meter(upOf(chain(turnX(pitch), turnX(shake(9, 0)), turnY(shake(13, 1)), turnZ(shake(11, 2))))));
    }
    assert.ok(moved < 0.6, `${name}: the cards moved ${moved.toFixed(2)} degrees by themselves`);
  }
});

test('turning round, or riding in a bus that turns, does not move the cards', () => {
  for (const [name, pitch] of POSES) {
    const moved = measure((share) => times(turnZ(120 * share), turnX(pitch)));
    assert.ok(Math.abs(moved) < 0.5, `${name}: ${moved.toFixed(2)}`);
  }
});

test('tipping the device towards or away from the player does not move the cards', () => {
  assert.ok(Math.abs(measure((share) => turnX(30 + 70 * share))) < 0.5);
});

test('no reading gives no direction', () => {
  assert.equal(upFrom(null, 12, 0), null);
  assert.equal(upFrom(40, null, 0), null);
});

test('the table shifts as the device leans, never past its limit, and settles again when it is held there', () => {
  const sway = createSway();
  assert.equal(sway(0, 0), 0);
  assert.ok(sway(12, 16) > 0.4);
  assert.equal(sway(90, 32), 1);
  let last = 1;
  for (let ms = 48; ms < 12000; ms += 16) last = sway(0, ms);
  assert.ok(Math.abs(last) < 0.1, `still ${last}`);
  assert.equal(createSway()(-90, 0), -1);
});

// --- Throwing ---

/** Phones disagree about signs: an iPhone reports every acceleration the other way round. Some devices only give it with gravity in it. */
type Maker = 'standard' | 'iPhone' | 'gravity only';
/** What pushes the device, in the room: x to the right, y away from the player, z up. In m/s², over time in ms. */
type Push = (ms: number) => Vector;
const pulse = (ms: number, from: number, length: number, peak: number) => (ms > from && ms < from + length ? peak * Math.sin(((ms - from) / length) * Math.PI) : 0);
/** A push in one direction and the stop that ends it. */
const shove = (direction: Vector, peak: number, length: number, from = 400): Push => (ms) => {
  const size = pulse(ms, from, length, peak) - pulse(ms, from + length, length, peak);
  return { x: direction.x * size, y: direction.y * size, z: direction.z * size };
};
const FORWARD: Vector = { x: 0, y: 1, z: 0 };

/** Feeds a movement through everything between the sensor and the game. Returns the moments that counted as a throw. */
function throwsIn(push: Push, { pitch = 50, maker = 'standard' as Maker, ms: length = 1600 } = {}): number[] {
  const read = createPushReader();
  const thrown = createThrowDetector();
  const pose = turnX(pitch);
  const up = upOf(pose);
  const found: number[] = [];
  for (let ms = 0; ms < length; ms += 1000 / 60) {
    const moving = push(ms);
    const sign = maker === 'iPhone' ? -1 : 1;
    const scaled = (v: Vector): Vector => ({ x: v.x * sign, y: v.y * sign, z: v.z * sign });
    const clean = scaled(seenFrom(pose, moving));
    const raw = scaled(seenFrom(pose, { ...moving, z: moving.z + 9.81 }));
    const reading = read(maker === 'gravity only' ? null : clean, raw, up);
    if (reading && thrown(reading, up, ms)) found.push(ms);
  }
  return found;
}

test('pushing the device forward throws, softly or hard, however it is held and whoever made it', () => {
  for (const maker of ['standard', 'iPhone', 'gravity only'] as const) {
    for (const pitch of [20, 50, 80]) {
      for (const [peak, ms] of [[11, 130], [22, 110]] as const) {
        const found = throwsIn(shove(FORWARD, peak, ms), { pitch, maker });
        assert.equal(found.length, 1, `${maker} at ${pitch} degrees, peak ${peak}: ${found.length} throws`);
        assert.ok(found[0]! < 400 + 1.2 * ms, `${maker} at ${pitch}, peak ${peak}: seen ${(found[0]! - 400).toFixed(0)} ms after it began`);
      }
    }
  }
});

test('a throw that also goes up or down a little, or starts with a small swing back, is still one throw', () => {
  assert.equal(throwsIn(shove({ x: 0.2, y: 0.85, z: 0.45 }, 14, 130)).length, 1);
  assert.equal(throwsIn(shove({ x: -0.2, y: 0.85, z: -0.45 }, 14, 130)).length, 1);
  const swing: Push = (ms) => ({ x: 0, y: -pulse(ms, 300, 120, 6) + pulse(ms, 420, 150, 17) - pulse(ms, 570, 130, 13), z: 0 });
  assert.equal(throwsIn(swing).length, 1);
});

test('lying down with the device above the face, pushing it away throws', () => {
  assert.equal(throwsIn(shove({ x: 0, y: 0.34, z: 0.94 }, 13, 130), { pitch: 160 }).length, 1);
});

test('the same throw is not counted twice, and the next one counts', () => {
  const back: Push = (ms) => ({ x: 0, y: shove(FORWARD, 18, 120)(ms).y - pulse(ms, 700, 130, 12) + pulse(ms, 830, 130, 12), z: 0 });
  assert.equal(throwsIn(back).length, 1);
  const two: Push = (ms) => ({ x: 0, y: shove(FORWARD, 18, 120)(ms).y + shove(FORWARD, 18, 120, 1900)(ms).y, z: 0 });
  assert.equal(throwsIn(two, { ms: 2600 }).length, 2);
});

test('nothing a player does with the device while playing counts as a throw', () => {
  const wave = (ms: number, hertz: number, phase = 0) => Math.sin((ms / 1000) * hertz * 2 * Math.PI + phase);
  const everyday: [string, Push, { pitch?: number; ms?: number }?][] = [
    ['putting it down with a knock', (ms) => ({ x: 1, y: 2, z: ms > 500 && ms < 520 ? 25 : 0.3 }), { pitch: 5 }],
    ['lowering it onto a table', shove({ x: 0, y: 0.2, z: -1 }, 9, 180), { pitch: 15 }],
    ['lifting it from the lap to look', shove({ x: 0, y: -0.2, z: 1 }, 10, 240), { pitch: 60 }],
    ['pulling it back towards the chest', shove({ x: 0, y: -1, z: 0.2 }, 13, 160)],
    ['pulling it back hard', shove({ x: 0, y: -1, z: 0 }, 20, 160)],
    ['shaking it sideways', (ms) => ({ x: 24 * wave(ms, 4), y: 5 * wave(ms, 4), z: 3 }), { ms: 3000 }],
    ['tapping the glass hard', (ms) => (ms > 500 && ms < 520 ? { x: 0, y: 6, z: -5 } : { x: 0, y: 0, z: 0 })],
    ['walking', (ms) => ({ x: 2 * wave(ms, 1), y: 2.4 * wave(ms, 2, 1), z: 5 * wave(ms, 2) }), { ms: 8000 }],
    ['a car pulling away', (ms) => ({ x: 0.4 * wave(ms, 9), y: ms > 300 ? 4 : 0, z: 0.8 * wave(ms, 11) }), { ms: 4000 }],
    ['moving it forward slowly', shove(FORWARD, 3, 500)],
  ];
  for (const [name, push, options] of everyday) {
    for (const maker of ['standard', 'iPhone', 'gravity only'] as const) {
      assert.deepEqual(throwsIn(push, { ...options, maker }), [], `${name} (${maker})`);
    }
  }
});

// --- Asking for the sensors ---

const says = (answer: 'granted' | 'denied') => ({ requestPermission: async () => answer });
/** What Safari does when the question is not asked from inside a tap, for example at the end of a slide. */
const notATap = { requestPermission: () => Promise.reject(new Error('NotAllowedError')) };

test('a question the browser never put to the player is not a refusal', async () => {
  assert.equal(await askSensors([notATap, notATap]), 'notAsked');
  assert.equal(await askSensors([says('granted'), notATap]), 'notAsked');
});

test('only the player saying no is a refusal', async () => {
  assert.equal(await askSensors([says('denied'), says('granted')]), 'denied');
  assert.equal(await askSensors([says('denied'), notATap]), 'denied');
});

test('devices that do not ask are allowed straight away', async () => {
  assert.equal(await askSensors([{}, undefined]), 'granted');
  assert.equal(await askSensors([says('granted'), says('granted')]), 'granted');
});

test('a phone that puts a question to its owner before it hands out readings is known for one', () => {
  // An iPhone or iPad. It forgets the answer whenever its browser is closed, so it is only asked at the table.
  assert.equal(asksFirst({ DeviceOrientationEvent: { requestPermission: async () => 'granted' } }), true);
  assert.equal(asksFirst({ DeviceOrientationEvent: function DeviceOrientationEvent() {} }), false);
  assert.equal(asksFirst({}), false);
});
