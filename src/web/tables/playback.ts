import type { TableView } from '../../shared/protocol.ts';

export interface Shown {
  /** Shows what has happened, and leaves the table as `view` says. */
  play(table: TableView): Promise<void>;
  /** Puts the table as it is, at once. Whatever is under way stops. */
  stand(table: TableView): void;
  /** Nothing has happened at the table: only whose clock runs, or who wants to go on. */
  clock(table: TableView): void;
  report?(error: unknown): void;
}

/** With more than this still to be shown, the table is behind the game rather than telling it. */
const BEHIND = 4;

/** Shows the updates of a table one after the other, however fast they arrive. */
export class Playback {
  private readonly show: Shown;
  private queue: TableView[] = [];
  /** The last update that came in, and the one that is being played. */
  private last: TableView | null = null;
  private playing: TableView | null = null;
  /** What the table on the screen stands at. */
  private standing = -1;

  constructor(show: Shown) {
    this.show = show;
  }

  get busy(): boolean {
    return this.playing !== null;
  }

  push(table: TableView) {
    const before = this.last;
    this.last = table;
    if (before && before.commit !== table.commit) {
      // Another session. The end of the last one would go on moving things, and then put its own table back over the new one.
      if (this.playing) this.show.stand(before);
      this.drop();
    } else if (before && table.seq > before.seq + 1) return this.jump(table);
    this.queue.push(table);
    if (!this.playing) this.next();
  }

  /** The page was out of sight, and nothing has moved meanwhile. */
  catchUp() {
    if (this.playing) this.jump(this.last!);
  }

  private drop() {
    this.queue = [];
    this.playing = null;
    this.standing = -1;
  }
  private jump(table: TableView) {
    this.drop();
    this.standing = table.seq;
    this.show.stand(table);
  }
  private next() {
    if (this.queue.length > BEHIND) return this.jump(this.last!);
    for (;;) {
      const table = this.queue.shift();
      if (!table) return;
      if (table.events.length > 0) return void this.play(table);
      if (table.seq === this.standing) this.show.clock(table);
      else this.show.stand(table);
      this.standing = table.seq;
    }
  }
  private async play(table: TableView) {
    this.playing = table;
    this.standing = table.seq;
    try {
      await this.show.play(table);
    } catch (error) {
      this.show.report?.(error);
      if (this.playing === table) this.show.stand(table);
    }
    // Something else may have taken its place in the meantime.
    if (this.playing !== table) return;
    this.playing = null;
    this.next();
  }
}
