/** Things that know where they belong and go there by themselves, unless something else has hold of them. */
import * as THREE from 'three';
import { clamp, ease, lerp, type Stage } from './stage.ts';

export interface Movable {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  scale: number;
}
/** Turned as a hand on a clock first, then leaning back or forward, then round. */
export interface Place {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry?: number;
  rz?: number;
  s: number;
}
const turn = new THREE.Euler();
export const turned = ({ rx, ry = 0, rz = 0 }: Pick<Place, 'rx' | 'ry' | 'rz'>): THREE.Quaternion => new THREE.Quaternion().setFromEuler(turn.set(rx, ry, rz, 'YXZ'));
/** The same place, seen from behind. */
const OVER = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));

/**
 * How far apart two ways of lying are: the angle one has to be turned by to lie like the other, 0 for the same.
 * An angle, so that it can be added to centimetres: whatever is nearer to its place than a hair in all, is there.
 */
export const between = (a: THREE.Quaternion, b: THREE.Quaternion): number => {
  const apart = 1 - Math.abs(a.dot(b));
  return apart < 1e-6 ? 0 : 2 * Math.acos(1 - apart);
};

export class Movers<T extends Movable> {
  private readonly stage: Stage;
  /** Called when something has moved. */
  private readonly touch: () => void;
  private readonly goals = new Map<T, { place: Place; q: THREE.Quaternion }>();
  private readonly held = new Set<T>();
  /** How eagerly things go where they belong. */
  haste = 14;

  constructor(stage: Stage, touch: () => void) {
    this.stage = stage;
    this.touch = touch;
  }
  /** `back`: what it is lies underneath. */
  send(thing: T, place: Place, { atOnce = false, back = false } = {}) {
    const q = turned(place);
    if (back) q.multiply(OVER);
    this.goals.set(thing, { place, q });
    if (atOnce && !this.held.has(thing)) this.put(thing, place, back);
  }
  put(thing: T, place: Place, back = false) {
    thing.p.set(place.x, place.y, place.z);
    thing.q.copy(turned(place));
    if (back) thing.q.multiply(OVER);
    thing.scale = place.s;
    this.touch();
  }
  forget(thing: T) {
    this.goals.delete(thing);
    this.held.delete(thing);
  }
  clear() {
    this.goals.clear();
    this.held.clear();
  }
  /** Nothing has hold of anything any more. */
  release() {
    this.held.clear();
  }
  /** Carries it to its place in a bow, instead of letting it slide there. */
  async fly(thing: T, ms: number, high = 2, curve: (t: number) => number = ease.out) {
    const { held, goals } = this;
    held.add(thing);
    const from = { p: thing.p.clone(), q: thing.q.clone(), s: thing.scale };
    await this.stage.tween(
      ms,
      (t) => {
        const goal = goals.get(thing);
        if (!goal) return;
        thing.p.lerpVectors(from.p, goal.place, t);
        thing.p.y += Math.sin(clamp(t, 0, 1) * Math.PI) * high;
        thing.q.slerpQuaternions(from.q, goal.q, clamp(t, 0, 1));
        thing.scale = lerp(from.s, goal.place.s, t);
        this.touch();
      },
      curve,
    );
    held.delete(thing);
  }
  /** True while something is on its way. */
  step(dt: number): boolean {
    const near = 1 - Math.exp(-dt * this.haste);
    let moving = false;
    for (const [thing, { place, q }] of this.goals) {
      if (this.held.has(thing)) continue;
      const { p } = thing;
      // Being turned over is a way to go as well.
      const far = Math.abs(p.x - place.x) + Math.abs(p.y - place.y) + Math.abs(p.z - place.z) + Math.abs(thing.scale - place.s) + between(thing.q, q);
      if (far === 0) continue;
      moving = true;
      if (far < 0.005) {
        p.set(place.x, place.y, place.z);
        thing.q.copy(q);
        thing.scale = place.s;
      } else {
        p.lerp(place, near);
        thing.q.slerp(q, near);
        thing.scale += (place.s - thing.scale) * near;
      }
    }
    if (moving) this.touch();
    return moving;
  }
}
