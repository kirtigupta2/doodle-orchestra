import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), ar: resolve(__dirname, 'ar.html'), frame: resolve(__dirname, 'frame.html') },
    },
  },
});
