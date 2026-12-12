import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    __ASSET_VER__: JSON.stringify(Date.now().toString(36)),
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    chunkSizeWarningLimit: 1800,
  },
});
