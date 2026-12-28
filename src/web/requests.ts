import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { itemOf } from '../shared/shop.ts';
import type { ClientState } from './state.ts';

/** How long after the tap a request may still be carried out. Later than that, the player has given up on it. */
const GOOD_FOR_MS = 20_000;

/** Whether what was asked for has still to be done, going by where the new connection says things stand. */
function isWanted(msg: ClientMsg, { player, room, wardrobe }: ClientState): boolean {
  switch (msg.t) {
    case 'register':
      return player === null;
    case 'claimDaily':
      return player?.dailyAvailable === true;
    case 'createRoom':
    case 'joinRoom':
      return player !== null && room === null;
    case 'start':
      return room?.phase === 'waiting';
    case 'leaveRoom':
      return room?.phase === (msg.waiting ? 'waiting' : 'playing');
    case 'wear': {
      const kind = itemOf(msg.item)?.kind;
      return kind !== undefined && wardrobe?.worn[kind] !== msg.item;
    }
    case 'buy':
      // Asked twice, the server gives the same page to pay on.
      return wardrobe?.owned.includes(msg.item) === false;
    case 'giveBack':
      return wardrobe?.returnable.includes(msg.item) === true;
    case 'paidFor':
    case 'moveOut':
      return player !== null;
    case 'moveIn':
      return player === null;
    default:
      return false;
  }
}

/** The server has to ask the payment company before it can answer these, and that can take ten seconds. */
const SLOW: ReadonlySet<ClientMsg['t']> = new Set(['buy', 'giveBack']);
/** These are about what the player has. On a new connection they wait until the server has said what that is by now. */
const OF_THE_WARDROBE: ReadonlySet<ClientMsg['t']> = new Set(['wear', 'buy', 'giveBack']);

/** Whether this is the server's answer to that, where nothing in the page's picture of the world would show it. */
function answers(heard: ServerMsg, asked: ClientMsg): boolean {
  switch (heard.t) {
    case 'payAt':
      return asked.t === 'buy';
    case 'givenBack':
      return asked.t === 'giveBack' && asked.item === heard.item;
    case 'moveCode':
      return asked.t === 'moveOut';
    default:
      return false;
  }
}

/**
 * What the player has asked for and the server has not answered yet. A phone can hold a connection that looks
 * open and is dead, and a tap would then vanish into it. So a request is kept until its own answer has come, and
 * asked again on the next connection. Something else that is heard meanwhile says nothing: it may have been on
 * its way before the line went.
 */
export function createRequests(now: () => number = Date.now) {
  /** `sent`: how many hellos had gone out on this connection before it. Null: it has not gone out on this one. */
  let unanswered: { msg: ClientMsg; text: string; at: number; sent: number | null }[] = [];
  const forgetOld = () => {
    unanswered = unanswered.filter(({ at }) => now() - at <= GOOD_FOR_MS);
  };
  const find = (msg: ClientMsg) => {
    const text = JSON.stringify(msg);
    return unanswered.find((asked) => asked.text === text);
  };
  return {
    /** False for an impatient second tap: the same thing has just been asked for, and the answer is on its way. */
    add(msg: ClientMsg): boolean {
      forgetOld();
      if (find(msg)) return false;
      unanswered.push({ msg, text: JSON.stringify(msg), at: now(), sent: null });
      return true;
    },
    /** It has gone out on this connection, after so many hellos. */
    sent(msg: ClientMsg, hellos: number): void {
      const asked = find(msg);
      if (asked) asked.sent = hellos;
    },
    /** The connection is gone: whatever went out on it may never have arrived. */
    connectionLost(): void {
      for (const asked of unanswered) asked.sent = null;
    },
    /**
     * The server has said something, and this is how things stand with it. That settles a request if it is a no, if
     * it is the answer, or if what was asked for has plainly been done. `welcomes` counts the hellos answered on this
     * connection: a connection keeps its order, so the answer to a hello that went out later shows that the server
     * has had the request, whatever it made of it.
     */
    heard(msg: ServerMsg, state: ClientState, welcomes: number): void {
      unanswered = unanswered.filter((asked) => {
        if (asked.sent === null) return true;
        if (msg.t === 'error' || answers(msg, asked.msg) || !isWanted(asked.msg, state)) return false;
        return !(msg.t === 'welcome' && asked.sent < welcomes && !SLOW.has(asked.msg.t));
      });
    },
    /** Has gone out on this connection, and its answer has not come. */
    waiting(msg: ClientMsg): boolean {
      return (find(msg)?.sent ?? null) !== null;
    },
    /** Something of this kind is still wanted, sent or not. */
    open(kind: ClientMsg['t']): boolean {
      forgetOld();
      return unanswered.some(({ msg }) => msg.t === kind);
    },
    /** The player has thought better of it. */
    withdraw(kind: ClientMsg['t']): void {
      unanswered = unanswered.filter(({ msg }) => msg.t !== kind);
    },
    /** Its answer may take as long as the payment company does. */
    slow: (msg: ClientMsg): boolean => SLOW.has(msg.t),
    /** The server may have nothing to say about an order. */
    expectsAnswer: (msg: ClientMsg): boolean => msg.t !== 'paidFor',
    /**
     * What has to be asked on this connection, and has not been yet. Without `wardrobeKnown` the server has not said
     * on this connection what the player has, and whatever depends on that goes on waiting.
     */
    stillWanted(state: ClientState, wardrobeKnown = true): ClientMsg[] {
      forgetOld();
      unanswered = unanswered.filter((asked) => asked.sent !== null || (!wardrobeKnown && OF_THE_WARDROBE.has(asked.msg.t)) || isWanted(asked.msg, state));
      return unanswered.filter(({ msg, sent }) => sent === null && (wardrobeKnown || !OF_THE_WARDROBE.has(msg.t))).map(({ msg }) => msg);
    },
  };
}
