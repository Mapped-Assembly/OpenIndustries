import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { runtimeObserver } from './server/runtime-observer.mjs';

export default defineConfig({
  plugins: [react(), { name: 'runtime-observer', configureServer(server) { server.middlewares.use('/api/runtime-observer', runtimeObserver()); } }],
  // Keep wasm-bindgen's module-relative WASM URL beside the installed binary.
  optimizeDeps: { exclude: ['@forma/runtime'], entries: ['index.html'] },
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { chunkSizeWarningLimit: 650, rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
});
