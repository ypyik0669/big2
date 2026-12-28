/**
 * The whole game in one page, for trying it out alone: the server's own code runs inside the page, and bots take the other seats.
 *
 *   npx vite build --config tools/trial/vite.config.ts      into dist-trial/
 *
 * It needs no server and no address, so it can be opened from anywhere that shows a page. Nobody else can join it.
 */
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** What only a real server has, and what stands in for it here. */
const INSTEAD: [RegExp, string][] = [
  [/^node:crypto$/, './crypto.ts'],
  [/^node:sqlite$/, './no-database.ts'],
  [/\/fresh\.ts$/, './no-fresh.ts'],
];
export default defineConfig({
  root: here('.'),
  base: './',
  define: { 'import.meta.env.VITE_TRIAL': JSON.stringify('1') },
  publicDir: here('../../public'),
  plugins: [
    react(),
    {
      name: 'server-in-the-page',
      enforce: 'pre',
      resolveId(source) {
        const found = INSTEAD.find(([what]) => what.test(source));
        return found ? here(found[1]) : null;
      },
    },
  ],
  build: { outDir: here('../../dist-trial'), emptyOutDir: true },
});
