import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// Built into the MetaHuman viewer's site (docs/), served by its 127.0.0.1:8765
// server at /rooms/astra/; the character comes from /characters/ignis/.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      // one three for the app, R3F and the viewer's character code
      { find: /^three$/, replacement: here('./node_modules/three/build/three.module.js') },
      { find: /^three\/addons\/(.*)$/, replacement: here('./node_modules/three/examples/jsm/$1') },
      { find: '@viewer', replacement: here('../../../stages/04-webview-build/templates/viewer.js') },
    ],
  },
  server: { host: '127.0.0.1', fs: { allow: [here('../../..')] } },
  build: { outDir: here('../../../docs/rooms/astra'), emptyOutDir: true, chunkSizeWarningLimit: 4000 },
});
