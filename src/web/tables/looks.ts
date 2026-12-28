/** What everybody at the table has put on, where a scene needs it: backs, the cloth, slams and the celebration at the end. */
import type * as THREE from 'three';
import { slamsIn } from '../../games/slams.ts';
import type { GameId } from '../../games/game.ts';
import { PLAIN } from '../../shared/shop.ts';
import type { Dress } from '../looks.ts';
import type { Effects as Wanted } from '../prefs.ts';
import { backNo } from '../stage/backs.ts';
import { Effects, type At } from '../stage/effects.ts';
import type { Home } from '../stage/home.ts';
import { PARTIES, prepareParty } from '../stage/parties.ts';
import { prepareSlam, SLAMS } from '../stage/slams.ts';
import { clamp, type Stage } from '../stage/stage.ts';
import { layCloth, makeTable } from '../stage/things.ts';

export class Looks {
  private readonly stage: Stage;
  private readonly me: number;
  private readonly game: GameId;
  private readonly fx: Effects;
  private dress: Dress = { looks: [], cloth: PLAIN.cloth };
  private table: { mesh: THREE.Mesh<THREE.Material[]>; w: number; d: number } | null = null;
  /** Those whose slam has been seen in this session: the next one is short. */
  private readonly seen = new Set<number>();
  /** How much of other people's effects this player wants to see. */
  others: Wanted = 'full';
  /** The room, at a table from which one can see the window. */
  home: Home | undefined;
  /** Whose celebration it is, once the session is over. */
  winner: () => number | null = () => null;

  constructor(stage: Stage, game: GameId, me: number) {
    this.stage = stage;
    this.game = game;
    this.me = me;
    this.fx = new Effects(stage);
  }
  private gone = false;
  dispose() {
    this.gone = true;
    this.clear();
    this.fx.dispose();
  }
  /** Nothing is under way any more, and nothing lies about. */
  clear() {
    this.fx.clear();
    this.stage.canvas.parentElement?.removeAttribute('data-party');
  }
  /** Another session begins. */
  begin() {
    this.seen.clear();
  }
  /** Those that have been gone through already. */
  private readonly prepared = new Set<string>();
  /** Gets ready whatever may come down on this table: this player's own at once, and the others' bit by bit, for each holds up the picture. */
  async prepare() {
    const { looks } = this.dress;
    const seats = [this.me, ...looks.keys()].filter((seat) => looks[seat] && (seat === this.me || this.others !== 'off'));
    for (const seat of seats)
      for (const [id, get] of [[looks[seat]!.slam, prepareSlam], [looks[seat]!.party, prepareParty]] as const) {
        if (this.prepared.has(id)) continue;
        this.prepared.add(id);
        if (seat !== this.me) await new Promise((done) => setTimeout(done, 80));
        if (this.gone) return;
        await get(this.stage, id);
      }
  }
  wear(dress: Dress) {
    this.dress = dress;
    if (this.table) layCloth(this.table.mesh, dress.cloth, this.table.w, this.table.d);
    this.stage.wake();
  }

  makeTable(w: number, d: number): THREE.Mesh<THREE.Material[]> {
    const mesh = makeTable(w, d, this.dress.cloth);
    this.table = { mesh, w, d };
    return mesh;
  }
  /** Null: of something that belongs to nobody. */
  back(seat: number | null): string {
    return (seat === null ? undefined : this.dress.looks[seat]?.back) ?? PLAIN.back;
  }
  backNo(seat: number | null): number {
    return backNo(this.back(seat));
  }

  private get k(): number {
    return clamp((this.stage.width ?? 23) / 23, 0.9, 1.45);
  }
  /** Everything that somebody slams the table over, among what has just happened. */
  slammers(events: readonly unknown[]): Map<unknown, number> {
    return new Map(slamsIn(this.game, events).map(({ at, seat }) => [events[at], seat]));
  }
  slamOf(seat: number): string {
    return this.dress.looks[seat]?.slam ?? PLAIN.slam;
  }
  /** Resolves when the game may go on. `hit` is called whenever something comes down, unless this player wants none of it. */
  async slam(seat: number, at: At, hit: (power: number) => void) {
    const mine = seat === this.me;
    if (!mine && this.others === 'off') return;
    const full = !this.seen.has(seat) && (mine || this.others === 'full');
    this.seen.add(seat);
    await SLAMS[this.slamOf(seat)]!({ fx: this.fx, at, k: this.k, full, side: at.x < 0 ? -1 : 1, hit });
  }
  /** Resolves when the result may be shown. */
  async party() {
    const seat = this.winner();
    const mine = seat === this.me;
    const id = seat === null || (!mine && this.others === 'off') ? PLAIN.party : (this.dress.looks[seat]?.party ?? PLAIN.party);
    this.fx.clear();
    // Names and numbers would hang over it.
    this.stage.canvas.parentElement?.setAttribute('data-party', '');
    await PARTIES[id]!({ fx: this.fx, k: this.k, full: mine || this.others === 'full', home: this.home });
  }
}
