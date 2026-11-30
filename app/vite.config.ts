import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_UI_ROOT = path.resolve(HERE, '..', 'studio-ui');

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  base: './',
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      react: path.resolve(HERE, 'node_modules/react'),
      'react-dom': path.resolve(HERE, 'node_modules/react-dom'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    fs: {
      allow: [HERE, STUDIO_UI_ROOT],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          tauri: ['@tauri-apps/api', '@tauri-apps/plugin-dialog'],
        },
      },
    },
  },
});
