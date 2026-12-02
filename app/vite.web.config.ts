import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const STUDIO_UI_ROOT = path.resolve(REPO_ROOT, 'studio-ui');
const SHIMS_DIR = path.resolve(HERE, 'src/shims');
const TERMINAL_STUB = path.resolve(SHIMS_DIR, 'webTerminalStub.tsx');

// 纯静态 Web 体验版剥离底部终端空桩插件：彻底移除 @xterm/*，且不破坏 studio-ui 既有守卫。
function stripWebTerminalPlugin(): Plugin {
  return {
    name: 'ygg-web-strip-terminal',
    enforce: 'pre',
    resolveId(source, importer) {
      if (
        source === './components/BottomTerminalPanel' ||
        source.endsWith('/BottomTerminalPanel') ||
        source.endsWith('/BottomTerminalPanel.tsx')
      ) {
        if (!importer || importer.replace(/\\/g, '/').includes('/studio-ui/')) {
          return TERMINAL_STUB;
        }
      }
      return null;
    },
  };
}

// 将构建入口 app/web.html 在开发期映射为根路径 /，在构建产物中标准输出为 dist-web/index.html。
function webHtmlEntryPlugin(): Plugin {
  return {
    name: 'ygg-web-html-entry',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html') {
          req.url = '/web.html';
        }
        next();
      });
    },
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['web.html'];
      if (htmlAsset && htmlAsset.type === 'asset') {
        this.emitFile({
          type: 'asset',
          fileName: 'index.html',
          source: htmlAsset.source,
        });
        delete bundle['web.html'];
      }
    },
  };
}

export default defineConfig({
  plugins: [stripWebTerminalPlugin(), webHtmlEntryPlugin(), react()],
  clearScreen: false,
  base: './',
  publicDir: path.resolve(HERE, 'public-web'),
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
    port: 1421,
    strictPort: true,
    fs: {
      allow: [HERE, STUDIO_UI_ROOT, REPO_ROOT],
    },
  },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      input: path.resolve(HERE, 'web.html'),
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.endsWith('/app/src/engine/program-assets.generated.json')) {
            return 'ygg-pack-assets';
          }
          if (norm.endsWith('/app/src/engine/wasmPack.ts')) {
            return 'ygg-wasm-pack';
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
