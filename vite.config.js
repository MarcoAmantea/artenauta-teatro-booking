import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        boxOffice: fileURLToPath(new URL('./botteghino/index.html', import.meta.url)),
      },
    },
  },
  plugins: [react(), viteStaticCopy({
    targets: ['cmaps', 'standard_fonts', 'iccs', 'wasm'].map(folder => ({
      src: 'node_modules/pdfjs-dist/' + folder,
      dest: 'pdfjs',
    })),
  })],
});
