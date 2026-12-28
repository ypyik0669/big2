import type { Card } from '../engine/index.ts';
import type { ErrorCode, GameResult, GameView, PlayerInfo, RoomView, SeatView, ServerMsg, TableResult, TableView, WardrobeView } from '../shared/protocol.ts';

/** A finished game, with the seating as it was: bots give up their seats right after. */
export interface ResultView {
  data: GameResult;
  seats: SeatView[];
  yourSeat: number;
  /**
   * The deal commitment this client saw while the game was being played, and the
   * hand it was dealt (null if it arrived after play began). The deal check uses
   * these rather than what the server says at the end, so a seed swapped
   * afterwards cannot pass.
   */
  committed: string | null;
  dealtHand: Card[] | null;
}

/** A move the player has made and already sees on the table, though the server has not answered yet. No cards: a pass. */
export interface PendingMove {
  seq: number;
  cards: Card[];
}

export interface ClientState {
  /** 'replaced': this player signed in somewhere else, so this page stopped reconnecting. */
  status: 'connecting' | 'online' | 'offline' | 'replaced';
  /** True once the server has said who we are (or that we are new). */
  ready: boolean;
  token: string | null;
  player: PlayerInfo | null;
  room: RoomView | null;
  game: GameView | null;
  /** What this client saw of the current deal before anything could be changed. */
  deal: { commit: string; hand: Card[] | null } | null;
  pending: PendingMove | null;
  result: ResultView | null;
  /** The table of any game but Big 2. It stays while its result has not been seen. */
  table: TableView | null;
  /** The table has been told on this connection, so it is as far along as the server is. */
  tableHeard: boolean;
  /** How often a table was put there from a result alone. Whoever draws it has nothing to go on from then. */
  tableAnew: number;
  /** What the player has answered there, until that question is over. */
  answer: { ask: number; move: unknown } | null;
  tableResult: TableResult | null;
  error: ErrorCode | null;
  /** Their chips have been filled up again, and they have not been told yet. */
  refilled: boolean;
  /** What this player has to dress their table with. A server from before there were looks never says. */
  wardrobe: WardrobeView | null;
  /** Items that have become theirs, and that they have not been told of yet. */
  got: string[];
  /** For another phone that takes this player over. */
  moveCode: string | null;
  givenBack: { item: string; how: 'refunded' | 'by_hand' } | null;
  /** The table an invite link leads to, until the player sits at it or cannot. */
  invite: string | null;
  /** Local clock minus server clock, in ms, so deadlines can be shown in local time. */
  clockSkew: number;
  /** That was measured on an earlier connection: the clock may have been set since. */
  clockStale: boolean;
}

export function initialState(token: string | null, invite: string | null = null): ClientState {
  return {
    status: 'connecting',
    ready: false,
    token,
    player: null,
    room: null,
    game: null,
    deal: null,
    pending: null,
    result: null,
    table: null,
    tableHeard: false,
    tableAnew: 0,
    answer: null,
    tableResult: null,
    error: null,
    refilled: false,
    wardrobe: null,
    got: [],
    moveCode: null,
    givenBack: null,
    invite,
    clockSkew: 0,
    clockStale: true,
  };
}

/** A new connection is open. `stored` is the token this browser holds by now: the player may have signed up in another tab. */
export function connectionOpened(state: ClientState, stored: string | null): ClientState {
  return { ...state, status: 'online', token: state.token ?? stored, clockStale: true, tableHeard: false };
}

/** The player has read that their chips were filled up again. */
export function refilledSeen(state: ClientState): ClientState {
  return { ...state, refilled: false };
}

/** The player has made a move: show it now, and wait for the server to agree. */
export function moveMade(state: ClientState, cards: Card[]): ClientState {
  return state.game ? { ...state, pending: { seq: state.game.seq, cards } } : state;
}

/** The player has answered the question they were asked. Without one there is nothing to answer. */
export function answerMade(state: ClientState, move: unknown): ClientState {
  const ask = state.table?.ask ?? null;
  return ask === null || state.answer ? state : { ...state, answer: { ask, move } };
}

/** The player has seen how it ended. A table that has nothing more to show goes with the result. */
export function resultCleared(state: ClientState): ClientState {
  return { ...state, result: null, tableResult: null, table: state.tableResult ? null : state.table };
}

/** The player has been told of one thing that has become theirs: this one, or else the one that came first. */
export const gotSeen = (state: ClientState, item: string | undefined = state.got[0]): ClientState => ({ ...state, got: state.got.filter((one) => one !== item) });

/** The player has read what became of the thing they gave back. */
export const givenBackSeen = (state: ClientState): ClientState => ({ ...state, givenBack: null });

/**
 * Changes whenever the table is not the one before carried on: another game, where people may sit elsewhere and
 * be more or fewer, or the end of a game that this page did not see. What draws the table is built anew then.
 */
export const tableKey = ({ table, tableAnew }: ClientState): string => (table ? `${table.commit}.${tableAnew}` : '');
/**
 * The phone has taken the picture of the table away and not given it back: whoever draws the table puts it up afresh,
 * as it stands.
 */
export const tablePictureLost = (state: ClientState): ClientState => (state.table ? { ...state, tableAnew: state.tableAnew + 1 } : state);

/** The table as it was at the end, for a player who was not there to see it. */
const lastLook = ({ game, yourSeat, view, commit }: TableResult, serverNow: number): TableView => ({
  game, seq: 0, yourSeat, view, events: [], ask: null, turn: null, deadline: null, since: null, nextAt: null, ready: [], serverNow, commit,
});

/** A message that was held up on the way makes the clocks look further apart than they are, never nearer. */
const clockAt = ({ clockSkew, clockStale }: ClientState, nowMs: number, serverNow: number) => ({
  clockSkew: clockStale ? nowMs - serverNow : Math.min(clockSkew, nowMs - serverNow),
  clockStale: false,
});

/** Folds one server message into the client's picture of the world. */
export function applyServerMsg(state: ClientState, msg: ServerMsg, nowMs: number): ClientState {
  switch (msg.t) {
    case 'welcome':
      // A server that does not know the player may be running on the wrong data. The token stays until there is a new one.
      return { ...state, ready: true, player: msg.player };
    case 'registered':
      // Whoever it is now, none of what was said before is about them.
      return { ...state, ready: true, player: msg.player, token: msg.token, refilled: false, wardrobe: null, got: [], moveCode: null, givenBack: null };
    case 'player':
      return { ...state, player: msg.player, refilled: state.refilled || msg.refilled === true };
    case 'room': {
      // Between games there is no deal. One the player misses must not be checked against the one before it.
      const next =
        msg.room?.phase === 'playing'
          ? { ...state, room: msg.room }
          : { ...state, room: msg.room, game: null, deal: null, pending: null, answer: null, table: state.tableResult ? state.table : null };
      if (!msg.room || !state.invite) return next;
      return { ...next, invite: null, error: msg.room.code === state.invite ? state.error : 'already_in_room' };
    }
    case 'game': {
      const newDeal = state.deal?.commit !== msg.game.deckCommit;
      return {
        ...state,
        game: msg.game,
        ...clockAt(state, nowMs, msg.game.serverNow),
        // The same position can be sent again for other reasons, such as another player dropping off.
        pending: state.pending?.seq === msg.game.seq && !newDeal ? state.pending : null,
        // Only the very first view of a game shows the whole hand as dealt.
        deal: newDeal ? { commit: msg.game.deckCommit, hand: msg.game.seq === 0 ? msg.game.hand : null } : state.deal,
        // A new game has begun: the last result must not sit in front of it.
        result: state.result && state.result.data.deckCommit !== msg.game.deckCommit ? null : state.result,
      };
    }
    case 'gameOver': {
      // Told again: what it was checked against the first time is worth more than what is left of that by now.
      if (state.result?.data.deckCommit === msg.result.deckCommit) return state;
      // Someone who was away may have missed the deal of this game: what they saw of an earlier one says nothing about it.
      const deal = state.room?.round === msg.result.round ? state.deal : null;
      return {
        ...state,
        result: {
          data: msg.result,
          seats: msg.result.seats,
          yourSeat: msg.result.yourSeat,
          committed: deal?.commit ?? null,
          dealtHand: deal?.hand ?? null,
        },
      };
    }
    case 'table':
      return {
        ...state,
        table: msg.table,
        tableHeard: true,
        ...clockAt(state, nowMs, msg.table.serverNow),
        answer: state.answer?.ask === msg.table.ask ? state.answer : null,
        tableResult: state.tableResult?.commit === msg.table.commit ? state.tableResult : null,
      };
    case 'tableOver': {
      // Told again, because nobody could say yet that it had been seen: what was made of it the first time stands.
      if (state.tableResult?.commit === msg.result.commit) return state;
      // The last move comes just before its result, on the same connection. A page that was asleep or without signal
      // is told the result alone: the table it still holds stopped somewhere in the middle, or belongs to a game before.
      const whole = state.tableHeard && state.table?.commit === msg.result.commit;
      return { ...state, tableResult: msg.result, answer: null, table: whole ? state.table : lastLook(msg.result, nowMs), tableAnew: state.tableAnew + (whole ? 0 : 1) };
    }
    case 'wardrobe':
      return { ...state, wardrobe: msg.wardrobe, got: [...state.got, ...(msg.got ?? []).filter((one) => !state.got.includes(one))] };
    case 'moveCode':
      return { ...state, moveCode: msg.code };
    case 'givenBack':
      return { ...state, givenBack: { item: msg.item, how: msg.how } };
    case 'error':
      // Too late means the server had already moved on for the player, and has shown what it did: that took back
      // whatever was under way then. A move that is under way now was made since, and is not what came too late.
      if (msg.code === 'stale_seq') return state;
      return {
        ...state,
        error: msg.code,
        pending: null,
        answer: null,
        // A visitor has not been to the table yet: something was missing from their name or age, and they are still invited.
        invite: state.player ? null : state.invite,
      };
    default:
      // Something newer than this page. It renews itself when it is looked at again.
      return state;
  }
}

/** Where the other three seats sit on screen. Play runs clockwise, so the next to act is on the left. */
export function seatsAround(yourSeat: number): { left: number; top: number; right: number } {
  return { left: (yourSeat + 1) % 4, top: (yourSeat + 2) % 4, right: (yourSeat + 3) % 4 };
}
