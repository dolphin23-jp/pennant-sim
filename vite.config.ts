import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { offlineFiles, serviceWorkerSource } from './src/pwa/serviceWorker';

/** Every file under a directory, as paths relative to it with forward slashes. */
function filesUnder(root: string, dir = root): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? filesUnder(root, path)
      : [relative(root, path).split(sep).join('/')];
  });
}

/**
 * 7.3 オフライン: after the build is written, write `sw.js` listing every file of it (the
 * page, the scripts, the styles, the worker, the icons), so the game opens offline.
 */
function offlineShell(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'pennant-offline-shell',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    closeBundle() {
      const outDir = resolve(config.root, config.build.outDir);
      const files = offlineFiles(filesUnder(outDir));
      const page = readFileSync(join(outDir, 'index.html'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), serviceWorkerSource(config.base, files, page));
    },
  };
}

export default defineConfig({
  base: '/pennant-sim/',
  plugins: [react(), offlineShell()],
});
