import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readdirSync, readFileSync, writeFileSync} from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/** Writes the names of the built files and the map data into sw.js. Languages and towns are left out: each is kept once it is used. */
const filesForWorker = (): Plugin => ({
  name: 'files-for-worker',
  apply: 'build',
  writeBundle({dir}, bundle) {
    const files = Object.values(bundle)
      .filter((file) => /\.(m?js|css)$/.test(file.fileName) && !(file.type === 'chunk' && /\/src\/(lang|towns)\//.test(file.facadeModuleId ?? '')))
      .map((file) => file.fileName)
      .concat(readdirSync(path.join(dir!, 'data')).map((name) => `data/${name}`));
    const worker = path.join(dir!, 'sw.js');
    const code = readFileSync(worker, 'utf8');
    const filled = code.replace('const FILES = [];', `const FILES = ${JSON.stringify(files)};`);
    if (filled === code) this.error('sw.js has no empty FILES list to fill');
    writeFileSync(worker, filled);
  },
});

export default defineConfig(() => {
  return {
    // Relative base so the built app works from any subpath (e.g. GitHub Pages).
    base: './',
    plugins: [react(), tailwindcss(), filesForWorker()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    worker: { format: 'es' as const },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
