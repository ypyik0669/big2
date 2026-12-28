// Checks the built client at the sizes and in the situations a phone meets. Needs no server: it brings its own.
//
//   npm run check:phone              everything, in under two minutes
//   npm run check:phone -- table     only one part: table, screens, fingers, motion, signal, friends, tables, breaks, evenings, shop or sound
import { checkBreaks } from './check/breaks.mjs';
import { ENGINE } from './check/browser.mjs';
import { checkEvenings } from './check/evenings.mjs';
import { checkFingers } from './check/fingers.mjs';
import { checkFriends } from './check/friends.mjs';
import { checkMotion } from './check/motion.mjs';
import { checkScreens } from './check/screens.mjs';
import { checkShop } from './check/shop.mjs';
import { checkSignal } from './check/signal.mjs';
import { checkSound } from './check/sound.mjs';
import { checkTable } from './check/table.mjs';
import { checkTables } from './check/tables.mjs';

const PARTS = { table: checkTable, screens: checkScreens, fingers: checkFingers, motion: checkMotion, signal: checkSignal, friends: checkFriends, tables: checkTables, breaks: checkBreaks, evenings: checkEvenings, shop: checkShop, sound: checkSound };
const wanted = process.argv.slice(2);
const unknown = wanted.find((part) => !(part in PARTS));
if (unknown) {
  console.error(`There is no part called "${unknown}". Choose from: ${Object.keys(PARTS).join(', ')}.`);
  process.exit(2);
}
const parts = wanted.length > 0 ? wanted : Object.keys(PARTS);
if (parts.includes('table') || parts.includes('screens')) console.log(`The table and the screens are checked in ${ENGINE}.`);
// What mostly waits goes side by side. The rest would slow each other down and see things that no player would.
for (const round of [['table'], ['screens'], ['tables'], ['breaks'], ['evenings'], ['fingers', 'motion'], ['signal', 'friends', 'shop'], ['sound']]) {
  await Promise.all(round.filter((part) => parts.includes(part)).map((part) => PARTS[part]()));
}
