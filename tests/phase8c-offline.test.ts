// 8c オフライン (7.3 #5): the service worker the build writes keeps every file of the build,
// names its cache after the build, and is a script the browser can run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  OFFLINE_CACHE_PREFIX,
  buildVersion,
  offlineFiles,
  serviceWorkerSource,
} from '../src/pwa/serviceWorker';

const FILES = [
  'index.html',
  'assets/index-AbC123.js',
  'assets/index-AbC123.js.map',
  'assets/SeasonScreen-Xy9.js',
  'assets/generate-Q1.js',
  'assets/index-Z9.css',
  'icons/icon-192.png',
  'manifest.webmanifest',
  'sw.js',
];

test('the worker keeps every file of the build but the maps and itself', () => {
  const kept = offlineFiles(FILES);
  assert.ok(!kept.includes('sw.js'));
  assert.ok(!kept.some((file) => file.endsWith('.map')));
  for (const file of ['index.html', 'assets/generate-Q1.js', 'icons/icon-192.png']) {
    assert.ok(kept.includes(file), file);
  }
  const source = serviceWorkerSource('/pennant-sim/', kept);
  for (const file of kept) assert.ok(source.includes(`"/pennant-sim/${file}"`), file);
  assert.ok(source.includes('"/pennant-sim/"'), 'the page itself, for opening offline');
  // A script the browser can compile (it runs only inside the worker).
  assert.doesNotThrow(() => new Function(source));
});

test('a new build gets a new cache; the same build keeps its own', () => {
  const kept = offlineFiles(FILES);
  assert.equal(buildVersion(kept, '<html>'), buildVersion([...kept].reverse(), '<html>'));
  assert.notEqual(
    buildVersion(kept, '<html>'),
    buildVersion([...kept, 'assets/new-1.js'], '<html>'),
  );
  // The page has no hash in its name; a change to it alone still makes a new cache.
  assert.notEqual(buildVersion(kept, '<html>a'), buildVersion(kept, '<html>b'));
  const source = serviceWorkerSource('/pennant-sim/', kept, '<html>');
  assert.ok(source.includes(`${OFFLINE_CACHE_PREFIX}${buildVersion(kept, '<html>')}`));
});

test('the page describes the game and links the manifest; the manifest can install it', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /migration workspace/);
  assert.match(page, /<meta\s+name="description"\s+content="[^"]*野球シミュレーション/);
  assert.match(page, /rel="manifest" href="%BASE_URL%manifest\.webmanifest"/);
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  ) as { start_url: string; display: string; icons: Array<{ src: string; sizes: string }> };
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find((candidate) => candidate.sizes === size);
    assert.ok(icon, size);
    assert.ok(readFileSync(new URL(`../public/${icon.src}`, import.meta.url)).length > 0, size);
  }
});
