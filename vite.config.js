import { defineConfig } from 'vite';

// Relative base so the same build works inside the Android app and on GitHub Pages.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1500 },
});
