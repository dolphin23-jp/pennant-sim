/*
 * A contact sheet of a play on the broadcast, as a PNG (dev only):
 *
 *   node scripts/broadcast-contact-sheet.mjs out.png "seed=7&games=3&game=0&frame=14"
 *
 * Starts the dev server (or uses BASE_URL when one is running), opens
 * lab/broadcast.html with the parameters, and screenshots the sheet. Needs Playwright's
 * Chromium.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';

// Playwright is not a dependency of the game: a global or local install will do.
const { chromium } = createRequire(import.meta.url)('playwright');

const [out = 'contact-sheet.png', query = 'seed=7&games=3&game=0&frame=14'] = process.argv.slice(2);
const port = 5199;
let server = null;
let base = process.env.BASE_URL;
if (!base) {
  server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  base = `http://localhost:${port}/pennant-sim/`;
  for (let tries = 0; tries < 60; tries++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {
      // not up yet
    }
    await wait(500);
  }
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1960, height: 1200 } });
  await page.goto(`${base}lab/broadcast.html?${query}`);
  await page.waitForFunction(() => globalThis.document.body.dataset.ready === '1', null, {
    timeout: 120_000,
  });
  await page.locator('#sheet').screenshot({ path: out });
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
  server?.kill();
}
