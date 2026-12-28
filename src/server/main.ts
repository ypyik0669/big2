import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { tillFrom } from './till.ts';

const port = Number(process.env.PORT ?? 8722);
const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const staticDir = resolve(process.env.STATIC_DIR ?? 'dist');
mkdirSync(dataDir, { recursive: true });

const hasClient = existsSync(join(staticDir, 'index.html'));
const till = tillFrom(process.env);
const app = createApp({ dbPath: join(dataDir, 'big2.db'), staticDir: hasClient ? staticDir : undefined, till });
const bound = await app.listen(port).catch((error: unknown) => {
  // Another server on this data, or the port taken: said in a line, without the path through the code.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

console.log(`Big 2 game server listening on http://localhost:${bound}`);
console.log(till ? `Looks are for sale, by ${till.seller.name}.` : 'Looks can be tried but not bought: see "Selling looks" in the README.');
if (!hasClient) console.log('No built client found (run "npm run build"); serving the game API only.');

// Something that failed with nobody waiting for it. Every table would end with the process, so it is written down instead.
process.on('unhandledRejection', (reason) => console.error('A promise failed and nobody was listening', reason));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}
