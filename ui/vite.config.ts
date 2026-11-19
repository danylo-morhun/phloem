import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:' + (process.env.PHLOEM_PORT || 4317);
const proxy = Object.fromEntries(['/api', '/stage', '/runtime', '/core', '/templates', '/assets', '/media'].map((p) => [p, api]));

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { port: 5317, proxy },
  build: { outDir: 'dist', emptyOutDir: true, assetsDir: '_app' }, // /assets is the image library
});
