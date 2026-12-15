import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { copyFileSync, mkdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { offlineStudio } from './offlineBuild';

// Serve the same pinned local runtime in dev, the installable PWA and Tauri.
// MediaPipe's WASM loader needs a classic worker with importScripts.
const vision = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'));
const runtime = resolve(import.meta.dirname, 'public/face/runtime');
mkdirSync(runtime, {recursive:true});
copyFileSync(resolve(vision,'vision_bundle.cjs'),resolve(runtime,'vision.js'));
for (const variant of ['internal','nosimd_internal']) {
  for (const ext of ['js','wasm']) {
    const name = 'vision_wasm_'+variant+'.'+ext;
    copyFileSync(resolve(vision,'wasm',name),resolve(runtime,name));
  }
}

const gemmaPort = Number(process.env.VIGIL_ENGINE_PORT || 8787);
if (!Number.isInteger(gemmaPort) || gemmaPort < 1 || gemmaPort > 65535) throw Error('Invalid VIGIL_ENGINE_PORT');
export default defineConfig({
  define: { __VIGIL_GEMMA_PORT__: JSON.stringify(gemmaPort) },
  plugins: [react(), tailwindcss(), offlineStudio()],
  server: {
    port: 5190,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
