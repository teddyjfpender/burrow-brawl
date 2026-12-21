import { defineConfig } from 'vite';

export default defineConfig({
  resolve: { conditions: ['source'] },
  build: { target: 'es2022', sourcemap: true },
  server: { port: 5173 },
});
