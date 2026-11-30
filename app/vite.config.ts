import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const STUDIO_UI_ROOT = path.resolve(REPO_ROOT, 'studio-ui');
const SHIMS_DIR = path.resolve(HERE, 'src/shims');

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  base: './',
  resolve: {
    dedupe: ['react', 'react-dom', 'yaml'],
    alias: {
      react: path.resolve(HERE, 'node_modules/react'),
      'react-dom': path.resolve(HERE, 'node_modules/react-dom'),
      yaml: path.resolve(HERE, 'node_modules/yaml'),
      'node:path': path.resolve(SHIMS_DIR, 'path.ts'),
      'node:crypto': path.resolve(SHIMS_DIR, 'crypto.ts'),
      'node:zlib': path.resolve(SHIMS_DIR, 'zlib.ts'),
      'node:buffer': path.resolve(SHIMS_DIR, 'buffer.ts'),
      'node:url': path.resolve(SHIMS_DIR, 'url.ts'),
      'node:util': path.resolve(SHIMS_DIR, 'util.ts'),
      'node:fs/promises': path.resolve(SHIMS_DIR, 'fs-promises.ts'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    fs: {
      allow: [HERE, STUDIO_UI_ROOT, REPO_ROOT],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.endsWith('/app/src/engine/program-assets.generated.json')) {
            return 'ygg-pack-assets';
          }
          if (norm.includes('/node_modules/esbuild-wasm/')) {
            return 'esbuild-wasm';
          }
          if (
            norm.includes('/node_modules/react/') ||
            norm.includes('/node_modules/react-dom/') ||
            norm.includes('/node_modules/scheduler/')
          ) {
            return 'react';
          }
          if (norm.includes('/node_modules/@tauri-apps/')) {
            return 'tauri';
          }
          if (
            norm.includes('/node_modules/@codemirror/') ||
            norm.includes('/node_modules/codemirror/') ||
            norm.includes('/node_modules/@lezer/') ||
            norm.includes('/node_modules/style-mod/') ||
            norm.includes('/node_modules/w3c-keyname/') ||
            norm.includes('/node_modules/crelt/')
          ) {
            return 'codemirror';
          }
          if (norm.includes('/node_modules/@xterm/')) {
            return 'xterm';
          }
          if (norm.includes('/node_modules/lucide-react/')) {
            return 'icons';
          }
          if (
            norm.includes('/core/') ||
            norm.includes('/checker/') ||
            norm.includes('/view/data.mjs') ||
            norm.includes('/adapter/') ||
            norm.includes('/app/src/shims/') ||
            norm.includes('/app/src/engine/') ||
            norm.includes('/node_modules/@noble/hashes/') ||
            norm.includes('/node_modules/fflate/') ||
            norm.includes('/node_modules/yaml/')
          ) {
            return 'ygg-engine';
          }
          return undefined;
        },
      },
    },
  },
});
