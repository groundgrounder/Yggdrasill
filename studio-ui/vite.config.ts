import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const env = (globalThis as {process?: {env?: Record<string, string | undefined>}}).process?.env;
const bridgeTarget = env?.YGG_STUDIO_BRIDGE_URL || 'http://127.0.0.1:4321';

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: bridgeTarget,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          codemirror: [
            'codemirror',
            '@codemirror/state',
            '@codemirror/view',
            '@codemirror/language',
            '@codemirror/lang-yaml',
            '@codemirror/lint',
            '@codemirror/search',
            '@codemirror/commands',
            '@codemirror/theme-one-dark',
          ],
          xterm: ['@xterm/xterm', '@xterm/addon-fit'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
