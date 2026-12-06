import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/*
 * 8c: a box that scrolls sideways (a wide table on a phone) clips only what it is the
 * containing block for. The hidden label in a table header (.visually-hidden, absolutely
 * positioned) takes the nearest positioned ancestor as its containing block; when that is
 * outside the box, the label is not clipped, and at its place at the table's far edge it
 * widens the whole page. On a phone the page then zooms out and shifts sideways, and taps
 * land beside the button (the contract step's 「次へ：FA」 could not be pressed). So every
 * selector that scrolls sideways is also positioned.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const stylesheets = (): string[] => [
  'src/styles.css',
  ...readdirSync(join(root, 'src', 'styles'))
    .filter((name) => name.endsWith('.css'))
    .sort()
    .map((name) => `src/styles/${name}`),
];

/** Each innermost rule's selectors and declarations (rules inside @media included). */
function rules(css: string): Array<{ selectors: string[]; body: string }> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: match[1]
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean),
    body: match[2],
  }));
}

test('every box that scrolls sideways is the containing block of what it holds', () => {
  const scrolling = new Map<string, string>();
  const positioned = new Set<string>();
  for (const file of stylesheets()) {
    for (const rule of rules(readFileSync(join(root, file), 'utf8'))) {
      const scrolls = /(^|;|\s)overflow-x\s*:\s*(auto|scroll)\b/.test(rule.body);
      const placed = /(^|;|\s)position\s*:\s*(relative|absolute|fixed|sticky)\b/.test(rule.body);
      for (const selector of rule.selectors) {
        if (scrolls && !scrolling.has(selector)) scrolling.set(selector, file);
        if (placed) positioned.add(selector);
      }
    }
  }
  assert.ok(scrolling.size >= 5, 'the stylesheets were read');
  const loose = [...scrolling].filter(([selector]) => !positioned.has(selector));
  assert.deepEqual(
    loose.map(([selector, file]) => `${file}: ${selector}`),
    [],
    'add position: relative to these, so what they hold is clipped with them',
  );
});
