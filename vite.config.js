import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    // main.js uses top-level await.
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        start: resolve(__dirname, 'start.html'),
        tutorial: resolve(__dirname, 'tutorial.html'),
      },
      output: {
        // three.js and socket.io rarely change, so keeping them in their own
        // files lets the browser cache them across game updates.
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/socket.io') || id.includes('node_modules/engine.io') || id.includes('node_modules/@socket.io')) return 'socket';
        },
      },
    },
  },
});
