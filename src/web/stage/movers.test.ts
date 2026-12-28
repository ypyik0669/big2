import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { between, Movers, turned, type Movable } from './movers.ts';
import type { Stage } from './stage.ts';

const degrees = (radians: number): number => (radians * 180) / Math.PI;
const angle = (a: THREE.Quaternion, b: THREE.Quaternion): number => degrees(2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))));

test('how far apart two ways of lying are is an angle: nothing for the same, half a turn for upside down', () => {
  const flat = turned({ rx: -Math.PI / 2 });
  assert.equal(between(flat, flat.clone()), 0);
  assert.ok(Math.abs(between(flat, turned({ rx: -Math.PI / 2, ry: Math.PI })) - Math.PI) < 1e-6);
  assert.ok(Math.abs(between(flat, turned({ rx: -Math.PI / 2, rz: 0.1 })) - 0.1) < 1e-6);
  // The same way of lying can be written in two ways.
  const other = flat.clone();
  Object.assign(other, { x: -other.x, y: -other.y, z: -other.z, w: -other.w });
  assert.equal(between(flat, other), 0);
});

for (const fps of [30, 60, 120])
  test(`a card that turns over comes to rest without a last jerk, at ${fps} pictures a second`, () => {
    const movers = new Movers<Movable>({} as Stage, () => {});
    const card: Movable = { p: new THREE.Vector3(0, 0.05, 0), q: turned({ rx: -Math.PI / 2 }), scale: 1 };
    const goal = { x: 0, y: 0.05, z: 0, rx: -Math.PI / 2, rz: 2.4, s: 1 };
    movers.send(card, goal);
    const turns: number[] = [];
    let frames = 0;
    for (; frames < 600; frames++) {
      const before = card.q.clone();
      if (!movers.step(1 / fps)) break;
      turns.push(angle(before, card.q));
    }
    assert.ok(frames < 600, 'it comes to rest');
    assert.ok(angle(card.q, turned(goal)) < 0.2, 'where it belongs');
    const last = turns.at(-1)!;
    // The last step puts it exactly where it belongs: less than anybody can see.
    assert.ok(last < 0.3, `its last step is ${last.toFixed(2)} degrees`);
    // Until then each step is smaller than the one before: it slows down all the way.
    for (let i = 1; i < turns.length - 1; i++) assert.ok(turns[i]! <= turns[i - 1]! + 1e-6, `step ${i} of ${turns.length}: ${turns[i]!.toFixed(2)} degrees after ${turns[i - 1]!.toFixed(2)}`);
  });
