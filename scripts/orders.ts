/**
 * What has been sold, for whoever runs the game:
 *
 *   node scripts/orders.ts                      every order that has been paid, and the money that has to go back by hand
 *   node scripts/orders.ts refunded <order>     that money has gone back now
 *
 * Players are shown by the first letters of their id only. Reads the same DATA_DIR as the server.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openWardrobe, type Order } from '../src/server/wardrobe.ts';
import { itemOf, priceText } from '../src/shared/shop.ts';

const file = join(resolve(process.env.DATA_DIR ?? 'data'), 'big2.db');
if (!existsSync(file)) {
  console.error(`There is no game data at ${file}. Set DATA_DIR if it is somewhere else.`);
  process.exit(1);
}
const wardrobe = openWardrobe(file);
const [what, id] = process.argv.slice(2);
const line = ({ id, player, item, amount, currency, status, method, payment, paidAt }: Order): string =>
  [new Date(paidAt ?? 0).toISOString().slice(0, 16).replace('T', ' '), id, player.slice(0, 8), itemOf(item)?.title ?? item, priceText(amount, currency), status, method, payment].join('  ');

if (what === 'refunded') {
  const order = wardrobe.owing().find((one) => one.id === id);
  if (!order) {
    console.error('No money is owed for such an order.');
    process.exitCode = 1;
  } else {
    wardrobe.refunded(order.id, 'by hand');
    console.log(`Done: ${line(order)}`);
  }
} else {
  const sold = wardrobe.all().filter(({ status }) => status !== 'open');
  console.log(sold.length > 0 ? sold.map(line).join('\n') : 'Nothing has been sold yet.');
  const owing = wardrobe.owing();
  if (owing.length > 0) console.log(`\nTo be sent back by hand, and then marked with "node scripts/orders.ts refunded <order>":\n${owing.map(line).join('\n')}`);
}
wardrobe.close();
