import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const gameServer = `localhost:${process.env.PORT ?? 8722}`;

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    // In development the page comes from Vite and the game connection is passed through to the server.
    proxy: { '/ws': { target: `ws://${gameServer}`, ws: true } },
  },
});
