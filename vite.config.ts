import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Set VITE_BASE=/<repo-name>/ when building for a GitHub Pages project site.
// The GitHub Actions workflow sets it automatically from the repository name.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
  server: {
    // The Cloud preview hostname is supplied per process; it is never committed.
    allowedHosts: process.env.VITE_PREVIEW_HOST ? [process.env.VITE_PREVIEW_HOST] : undefined,
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
  worker: {
    format: 'es',
  },
});
