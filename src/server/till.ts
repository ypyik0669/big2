/**
 * Where money is taken: HitPay, for Malaysia and Singapore (https://docs.hitpayapp.com/, read on 23 December 2026).
 * It has been tried against a stand-in that answers as the documentation says, and not yet against HitPay itself.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { CURRENCIES, type Currency } from '../shared/shop.ts';
import type { Order } from './wardrobe.ts';

/** What the law here wants a seller on the internet to show. */
export interface Seller {
  name: string;
  email: string;
  phone: string;
  address: string;
}
/** This order has been paid, says the payment company. */
export interface Notice {
  order: string;
  amount: number;
  currency: Currency;
  payment: string;
  method: string;
}
export interface Till {
  seller: Seller;
  /** Opens a page on which this order can be paid. */
  open(order: Order, what: string): Promise<{ request: string; url: string }>;
  /** `undefined`: this is not from the payment company. `null`: it is, but nothing has been paid. */
  read(body: Buffer, headers: IncomingHttpHeaders): Notice | null | undefined;
  /** Asks what has become of a page, for when no notice has come. */
  ask(request: string): Promise<Notice | null>;
  /** Sends the money back. Null if that cannot be done from here. */
  refund(order: Order): Promise<string | null>;
}

const LIVE = 'https://api.hit-pay.com';
const WAIT_MS = 10_000;
/** The buyer's bank took these, and HitPay has no way to send them back. */
const ONE_WAY = new Set(['duitnow', 'wechat_pay', 'qrph_netbank']);

/** Null unless everything is there: the keys, the address of the game, and who is selling. */
export function tillFrom(env: Record<string, string | undefined>): Till | null {
  const { HITPAY_KEY: key, HITPAY_SALT: salt, PUBLIC_URL: home, SELLER_NAME: name, SELLER_EMAIL: email, SELLER_PHONE: phone, SELLER_ADDRESS: address } = env;
  if (!key || !salt || !home || !name || !email || !phone || !address) return null;
  const base = env.HITPAY_API || LIVE;

  async function call(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Record<string, unknown>> {
    const answer = await fetch(`${base}${path}`, {
      method,
      headers: { 'x-business-api-key': key!, 'x-requested-with': 'XMLHttpRequest', accept: 'application/json', ...headers },
      body,
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!answer.ok) throw new Error(`HitPay answered ${answer.status} to ${method} ${path.split('/').slice(0, 3).join('/')}`);
    return (await answer.json()) as Record<string, unknown>;
  }
  /** Out of what HitPay says about a page, in a notice or when asked. */
  function paidIn(said: Record<string, unknown>): Notice | null {
    const currency = CURRENCIES.find((one) => one === String(said.currency).toUpperCase());
    const payments = Array.isArray(said.payments) ? (said.payments as Record<string, unknown>[]) : [];
    const payment = payments.find(({ status }) => status === 'succeeded');
    if (said.status !== 'completed' || !payment || !currency || typeof said.reference_number !== 'string') return null;
    return { order: said.reference_number, amount: Math.round(Number(said.amount) * 100), currency, payment: String(payment.id), method: String(payment.payment_type) };
  }

  return {
    seller: { name, email, phone, address },
    async open(order, what) {
      const fields = new URLSearchParams({
        amount: (order.amount / 100).toFixed(2),
        currency: order.currency,
        purpose: what,
        reference_number: order.id,
        redirect_url: `${home.replace(/\/$/, '')}/?paid=${order.id}`,
        allow_repeated_payments: 'false',
        expires_after: '30 mins',
      });
      const { id, url } = await call('POST', '/v1/payment-requests', { 'content-type': 'application/x-www-form-urlencoded' }, fields.toString());
      if (typeof id !== 'string' || typeof url !== 'string' || !url.startsWith('https://')) throw new Error('HitPay gave no page to pay on');
      return { request: id, url };
    },
    read(body, headers) {
      // The signature is a number in hexadecimal. Its letters mean the same in capitals as in small ones.
      const given = Buffer.from(String(headers['hitpay-signature'] ?? '').toLowerCase());
      const right = Buffer.from(createHmac('sha256', salt).update(body).digest('hex'));
      if (given.length !== right.length || !timingSafeEqual(given, right)) return undefined;
      try {
        return paidIn(JSON.parse(body.toString()) as Record<string, unknown>);
      } catch {
        return null;
      }
    },
    ask: async (request) => paidIn(await call('GET', `/v1/payment-requests/${encodeURIComponent(request)}`)),
    async refund(order) {
      if (!order.payment || ONE_WAY.has(order.method ?? '')) return null;
      try {
        const { id } = await call('POST', '/v1/refund', { 'content-type': 'application/json', 'idempotency-key': order.id }, JSON.stringify({ amount: order.amount / 100, payment_id: order.payment }));
        return typeof id === 'string' ? id : null;
      } catch (error) {
        console.error('A refund has to be made by hand', error);
        return null;
      }
    },
  };
}
