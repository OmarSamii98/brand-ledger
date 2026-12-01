import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Two editions from one codebase:
 *   vite build                 → Node server edition (served by server/index.ts)
 *   vite build --mode github   → static GitHub Pages edition (data in a private GitHub repo)
 */
export default defineConfig(({ mode }) => {
  const github = mode === 'github';
  return {
    root: 'client',
    base: github ? process.env.PAGES_BASE || '/brand-ledger/' : '/',
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.VITE_BACKEND': JSON.stringify(github ? 'github' : 'server'),
    },
    server: {
      port: 5173,
      proxy: github ? undefined : { '/api': { target: 'http://localhost:4000', changeOrigin: false } },
    },
    build: {
      outDir: github ? 'dist-pages' : 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1600,
    },
  };
});
