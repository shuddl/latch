import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // In `vite dev` the API runs separately (`wrangler dev` on 8787); proxying /v1 keeps the
  // browser on one origin, exactly as in production where the Worker serves both.
  server: { port: 5173, proxy: { '/v1': 'http://127.0.0.1:8787' } },
});
