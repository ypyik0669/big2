/**
 * What is made once and used at every table: pictures, shapes and paints that would be a waste to make again.
 *
 * three.js writes on everything it draws which renderer has drawn it, and wipes that off only when the thing itself is
 * thrown away. So the first card a table showed would hold that table for ever: renderer, canvas and all the memory of
 * its graphics, long after it has closed. Whoever keeps something beyond the life of one table therefore hands it over
 * here, and a table that closes (`Stage.dispose()`) has all of it forgotten. Nothing is lost by that: the next table
 * has a graphics card of its own, which has to be given every picture again anyway.
 *
 * Should two tables ever be open at once, the one that stays is given its pictures again at its next frame.
 */
import type * as THREE from 'three';

interface Kept {
  dispose(): void;
}
const kept = new Set<Kept>();
const tidying = new Set<() => void>();

/** This is kept for every table to come. */
export function share<T extends Kept>(thing: T): T {
  kept.add(thing);
  return thing;
}
/** It is not kept any more, and nothing of it is left on a graphics card. */
export function unshare(thing: Kept) {
  kept.delete(thing);
  thing.dispose();
}
/** Whoever takes a thing off a table throws away what it was drawn with, unless that is kept for other tables. */
export const isShared = (thing: object): boolean => kept.has(thing as Kept);
/** Called whenever a table closes: for what one table has collected and the next will not need. */
export function atClose(tidy: () => void) {
  tidying.add(tidy);
}
/** A table has closed. */
export function letGo() {
  for (const tidy of tidying) tidy();
  for (const thing of kept) thing.dispose();
}
/** For checks: everything that is kept at this moment. */
export const sharedThings = (): readonly object[] => [...kept];

/**
 * A shelf for what takes a moment to make and may be wanted again: a printed card, a painted cloth. Only so many have
 * room on it. When one more comes, the one that has not been asked for the longest is thrown away, and is made again
 * should anybody want it after all. Something that is still on a table when it goes stays there; it only is not kept.
 */
export class Shelf<K, T> {
  private readonly made = new Map<K, T>();
  private readonly room: number;
  private readonly parts: (one: T) => readonly Kept[];
  /** `parts`: what one of them is made of, for the graphics card. `forOneTable`: emptied whenever a table closes. */
  constructor(room: number, parts: (one: T) => readonly Kept[], { forOneTable = false } = {}) {
    this.room = room;
    this.parts = parts;
    if (forOneTable) atClose(() => this.clear());
  }
  get(key: K, make: () => T): T {
    let one = this.made.get(key);
    if (one === undefined) {
      one = make();
      for (const part of this.parts(one)) share(part);
    }
    // The one asked for last is the last to go.
    this.made.delete(key);
    this.made.set(key, one);
    for (const [old, gone] of this.made) {
      if (this.made.size <= this.room) break;
      this.made.delete(old);
      for (const part of this.parts(gone)) unshare(part);
    }
    return one;
  }
  clear() {
    for (const gone of this.made.values()) for (const part of this.parts(gone)) unshare(part);
    this.made.clear();
  }
  /** For checks: what is on it, the one asked for last at the end. */
  keys(): K[] {
    return [...this.made.keys()];
  }
}

/**
 * Throws away what a thing was drawn with: its shapes, its paints and their pictures, so that the graphics card has
 * room again. What is kept for other tables stays. `paints: false` keeps the paints: with them the table remembers how
 * such a thing is drawn, though the thing is gone.
 */
export function discard(thing: THREE.Object3D, { paints = true } = {}) {
  thing.traverse((each) => {
    const { geometry, material } = each as THREE.Mesh<THREE.Material | THREE.Material[]>;
    if (geometry && !isShared(geometry)) geometry.dispose();
    for (const one of material ? [material].flat() : []) {
      if (isShared(one)) continue;
      for (const picture of Object.values(one)) if ((picture as THREE.Texture | null)?.isTexture && !isShared(picture as THREE.Texture)) (picture as THREE.Texture).dispose();
      if (paints) one.dispose();
    }
    // Many of the same in one go keep a list of their places with the graphics card.
    if ((each as { isInstancedMesh?: boolean }).isInstancedMesh) (each as THREE.InstancedMesh).dispose();
  });
}
/** Takes everything out of a group, and throws it away. */
export function empty(group: THREE.Object3D) {
  for (const thing of [...group.children]) {
    group.remove(thing);
    discard(thing);
  }
}
