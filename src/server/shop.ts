/** Selling looks: what somebody wants, the page they pay on, and what the payment company says afterwards. */
import type { IncomingHttpHeaders } from 'node:http';
import { CURRENCIES, itemOf, type Currency } from '../shared/shop.ts';
import type { ErrorCode, WardrobeView } from '../shared/protocol.ts';
import type { Notice, Till } from './till.ts';
import type { Wardrobe } from './wardrobe.ts';

export interface Shop {
  /** Everything the page has to know about this player's looks, and who sells them. Without a seller nothing can be bought. */
  view(player: string): WardrobeView;
  buy(player: string, item: unknown, currency: unknown): Promise<{ url: string } | { error: ErrorCode }>;
  /** A notice from the payment company. False if it is not from them. */
  notice(body: Buffer, headers: IncomingHttpHeaders): Promise<boolean>;
  /** The player is back from the page where they pay. The notice may not have come yet. */
  back(player: string, order: unknown): Promise<void>;
  /**
   * The player is here again. Asks the payment company about what they wanted to pay for in the last day and has
   * not been heard of since: a notice can be lost, and a buyer who then closes the page would have paid for nothing.
   */
  lookAfter(player: string): Promise<void>;
  giveBack(player: string, item: unknown): Promise<'refunded' | 'by_hand' | 'not_returnable'>;
}
interface ShopDeps {
  wardrobe: Wardrobe;
  till: Till | null;
  now(): number;
  /** Something has changed for this player. `got`: this has just become theirs. */
  tell(player: string, got?: string[]): void;
}

/** How far back an order is still asked about, and how long until the same one is asked about again. */
const LOOK_BACK_MS = 24 * 3_600_000;
const ASK_AGAIN_MS = 60_000;

export function createShop({ wardrobe, till, now, tell }: ShopDeps): Shop {
  /** Pages that are being opened: a second tap waits for the same one. */
  const opening = new Map<string, Promise<{ url: string } | { error: ErrorCode }>>();
  /** When each open order was last asked about. */
  const askedAt = new Map<string, number>();

  async function sendBack(id: string): Promise<'refunded' | 'by_hand'> {
    const refund = await till?.refund(wardrobe.orderAt(id)!);
    if (!refund) return 'by_hand';
    wardrobe.refunded(id, refund);
    return 'refunded';
  }
  async function settle({ order: id, amount, currency, payment, method }: Notice) {
    const order = wardrobe.orderAt(id);
    if (!order) return console.error(`Paid for an order that nobody made: ${id}`);
    if (order.amount !== amount || order.currency !== currency) return console.error(`Order ${id} was paid with ${amount} ${currency} instead of ${order.amount} ${order.currency}`);
    const got = wardrobe.paid(id, { payment, method }, now());
    if (got === 'twice') await sendBack(id);
    if (got === 'given') tell(order.player, [order.item]);
  }

  return {
    view: (player) => ({ ...wardrobe.of(player, now()), seller: till?.seller ?? null }),
    async buy(player, item, wanted) {
      const currency = CURRENCIES.find((one) => one === wanted);
      if (!till) return { error: 'not_selling' };
      if (!currency) return { error: 'bad_message' };
      const order = wardrobe.order(player, item, currency satisfies Currency, now());
      if (typeof order === 'string') return { error: order === 'owned' ? 'already_owned' : 'bad_message' };
      if (order.url) return { url: order.url };
      let page = opening.get(order.id);
      if (!page) {
        // Whatever goes wrong, at HitPay or while writing down what it said, is an answer and never an error nobody hears.
        page = till
          .open(order, `Table look: ${itemOf(order.item)!.title}`)
          .then((made) => {
            wardrobe.opened(order.id, made);
            return { url: made.url };
          })
          .catch((error: unknown): { error: ErrorCode } => {
            console.error('No page to pay on', error);
            return { error: 'pay_unavailable' };
          })
          .finally(() => opening.delete(order.id));
        opening.set(order.id, page);
      }
      return page;
    },
    async notice(body, headers) {
      const said = till?.read(body, headers);
      if (said === undefined) return false;
      if (said) await settle(said);
      return true;
    },
    async back(player, id) {
      const order = typeof id === 'string' ? wardrobe.orderAt(id) : null;
      if (!till || !order?.request || order.player !== player || order.status !== 'open') return;
      try {
        const said = await till.ask(order.request);
        if (said?.order === order.id) await settle(said);
      } catch (error) {
        // The notice will come.
        console.error('HitPay could not be asked about an order', error);
      }
    },
    async lookAfter(player) {
      if (!till) return;
      const at = now();
      for (const [id, asked] of askedAt) if (at - asked >= ASK_AGAIN_MS) askedAt.delete(id);
      for (const order of wardrobe.waiting(player, at - LOOK_BACK_MS)) {
        if (askedAt.has(order.id)) continue;
        askedAt.set(order.id, at);
        try {
          const said = await till.ask(order.request!);
          if (said?.order === order.id) await settle(said);
        } catch (error) {
          // Next time, then. Or the notice comes after all.
          console.error('HitPay could not be asked about an order', error);
        }
      }
    },
    async giveBack(player, item) {
      const order = wardrobe.giveBack(player, item, now());
      if (typeof order === 'string') return order;
      try {
        return await sendBack(order.id);
      } catch (error) {
        // It has been taken back, and the money is still written down as owed.
        console.error('Money that has to go back could not be sent', error);
        return 'by_hand';
      }
    },
  };
}
