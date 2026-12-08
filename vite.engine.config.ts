import { defineConfig } from 'vite';

// Builds the dependency-free engine bundle that users can download with
// their trained model. Output lives in public/engine and is copied by the
// main app build.
export default defineConfig({
  // The output lives inside public/, so the public directory itself must not
  // be copied into the bundle.
  publicDir: false,
  build: {
    outDir: 'public/engine',
    emptyOutDir: true,
    minify: 'esbuild',
    lib: {
      entry: 'src/standalone/engine.ts',
      name: 'NoughtmateEngine',
      formats: ['iife'],
      fileName: () => 'noughtmate-engine.js',
    },
  },
});
