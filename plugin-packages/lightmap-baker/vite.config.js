import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    lib: {
      entry: 'src/index.ts',
      formats: ['es', 'cjs'],
      fileName: format => format === 'es' ? 'index.mjs' : 'index.js',
    },
    rollupOptions: {
      external: ['@galacean/effects', '@galacean/effects-plugin-model'],
    },
  },
});
