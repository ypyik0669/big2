/** A 3D table that nobody sees, laid over a flat page: only what comes down on it is there, and the shadow of that. */
import * as THREE from 'three';
import { Effects } from './effects.ts';
import { PARTIES, prepareParty } from './parties.ts';
import { prepareSlam, SLAMS } from './slams.ts';
import { clamp, ease, Stage } from './stage.ts';

/** How long what a celebration leaves lying about stays, over a page that somebody wants to read. */
const STAY_MS = 900;

export class Overlay {
  private readonly stage: Stage;
  private readonly fx: Effects;
  private under = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas, { clear: true });
    const table = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ transparent: true, opacity: 0.34 }));
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.stage.scene.add(table);
    const { clientWidth: w, clientHeight: h } = canvas;
    this.stage.frame({ eye: [0, 46, 40], look: [0, 0, -1.4], width: w > h ? 40 : 22.6, at: 46, minFov: w > h ? 24 : 34 });
    this.fx = new Effects(this.stage);
    canvas.hidden = true;
  }
  dispose() {
    this.fx.dispose();
    this.stage.dispose();
  }
  /** Told once when the graphics card has taken the picture away and not given it back: see `Stage.onGone`. */
  set onGone(tell: (() => void) | null) {
    this.stage.onGone = tell;
  }
  /** Draws only while there is something to be seen. */
  private async during(show: () => Promise<void>) {
    const { stage, fx } = this;
    this.under++;
    stage.canvas.hidden = false;
    stage.start();
    await show();
    while (fx.body.children.length > 0) await stage.wait(120);
    if (--this.under > 0) return;
    stage.stop();
    stage.canvas.hidden = true;
  }
  private get k(): number {
    return clamp((this.stage.width ?? 23) / 23, 0.9, 1.35);
  }
  /** Gets these ready while there is time. */
  async prepare(slams: Iterable<string>) {
    for (const id of new Set(slams)) await prepareSlam(this.stage, id);
  }
  slam(id: string, full: boolean, hit: (power: number) => void): Promise<void> {
    return this.during(() => SLAMS[id]!({ fx: this.fx, at: { x: 0, z: 0 }, k: this.k, full, side: Math.random() < 0.5 ? -1 : 1, hit }));
  }
  party(id: string, full: boolean): Promise<void> {
    const { stage, fx } = this;
    return this.during(async () => {
      await prepareParty(stage, id);
      await PARTIES[id]!({ fx, k: this.k, full });
      await stage.wait(STAY_MS);
      await stage.tween(420, (t) => fx.body.scale.setScalar(Math.max(0.001, 1 - t)), ease.in);
      fx.clear();
      fx.body.scale.setScalar(1);
    });
  }
}
