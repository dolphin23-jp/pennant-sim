import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/*
 * Colours belong in the design tokens: the custom properties on :root and its theme variants
 * (--color-*, --lamp-*, ... in src/styles.css), and the --color-* that a scoped block re-themes
 * for a dark panel. Any other #hex, or rgb()/hsl() with literal channels, is a colour the
 * light and dark themes cannot reach. A ratchet instead of a linter: each stylesheet may keep
 * the raw colours it has but never gain one, and a new stylesheet starts with none. When a
 * file sheds some, lower its allowance.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Raw colour literals each stylesheet may hold; a file not listed may hold none. */
const ALLOWANCE: Record<string, number> = {
  'src/styles.css': 19,
  'src/styles/collection.css': 4,
  'src/styles/confirm-dialog.css': 1,
  'src/styles/draft-scouting.css': 4,
  'src/styles/draft.css': 2,
  'src/styles/graphics-upgrade.css': 174,
  'src/styles/help.css': 1,
  'src/styles/jerseys-retirement.css': 8,
  'src/styles/live.css': 104,
  'src/styles/manager.css': 4,
  'src/styles/market.css': 2,
  'src/styles/newspaper.css': 30,
  'src/styles/offseason.css': 1,
  'src/styles/player-career.css': 14,
  'src/styles/postseason.css': 2,
  'src/styles/presentation.css': 104,
  'src/styles/prose.css': 7,
  'src/styles/race.css': 1,
  'src/styles/roster.css': 1,
  'src/styles/save-status.css': 4,
  'src/styles/scoreboard.css': 11,
  'src/styles/season-flow.css': 6,
  'src/styles/season-ux.css': 1,
  'src/styles/team-select.css': 3,
  'src/styles/title.css': 16,
};

const stylesheets = (): string[] => [
  'src/styles.css',
  ...readdirSync(join(root, 'src', 'styles'))
    .filter((name) => name.endsWith('.css'))
    .sort()
    .map((name) => `src/styles/${name}`),
];

interface Declaration {
  selector: string;
  prop: string;
  value: string;
  line: number;
}

/** Every declaration with the selector (or at-rule) of the block that holds it. */
function declarations(css: string): Declaration[] {
  // Comments turn into spaces, so offsets and line numbers still match the file.
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const lineAt = (offset: number): number => {
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1]! <= offset) line++;
    return line + 1;
  };

  const found: Declaration[] = [];
  const blocks: string[] = [];
  let start = 0;
  let parens = 0;
  const take = (end: number) => {
    const segment = text.slice(start, end);
    const colon = segment.indexOf(':');
    if (blocks.length === 0 || colon <= 0) return;
    found.push({
      selector: blocks[blocks.length - 1]!,
      prop: segment.slice(0, colon).trim(),
      value: segment.slice(colon + 1).trim(),
      line: lineAt(start + segment.search(/\S/)),
    });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const close = text.indexOf(ch, i + 1);
      i = close < 0 ? text.length : close;
    } else if (ch === '(') parens++;
    else if (ch === ')') parens--;
    else if (parens > 0) continue;
    else if (ch === '{') {
      blocks.push(text.slice(start, i).trim());
      start = i + 1;
    } else if (ch === ';' || ch === '}') {
      take(i);
      if (ch === '}') blocks.pop();
      start = i + 1;
    }
  }
  return found;
}

const THEME_ROOT = /^:root(?:\[[^\]]*\]|:not\(\[[^\]]*\]\))*$/;

/** A token definition: a custom property on a theme root, or a --color-* re-themed in a block. */
const definesToken = ({ selector, prop }: Declaration): boolean =>
  prop.startsWith('--') &&
  (prop.startsWith('--color-') || selector.split(',').every((s) => THEME_ROOT.test(s.trim())));

const RAW_COLOR =
  /(?<![\w-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\(\s*[-+.\d][^)]*\)?/gi;

/** The raw colour literals of a stylesheet, outside its token definitions. */
function rawColors(css: string): { line: number; literal: string }[] {
  return declarations(css)
    .filter((declaration) => !definesToken(declaration))
    .flatMap(({ value, line }) =>
      [...value.replace(/(['"]).*?\1|url\([^)]*\)/gi, '').matchAll(RAW_COLOR)].map((match) => ({
        line,
        literal: match[0],
      })),
    );
}

const counts = (): Record<string, number> =>
  Object.fromEntries(
    stylesheets().map((file) => [file, rawColors(readFileSync(join(root, file), 'utf8')).length]),
  );

test('the counter finds raw colours outside token definitions only', () => {
  const css = `
    :root { --color-bg: #070c09; --lamp-bg: #0b0f0a; color-scheme: dark; }
    :root[data-theme='light'] { --color-bg: #f3f6f1; }
    .panel { --color-surface: #142019; --tone: #123; }
    /* #f59e0b in a comment */
    .a { color: #fff; background: rgb(255 255 255 / 18%), url(#mask); content: '#abc'; }
    @media (max-width: 640px) {
      .b:not(.c) { border: 1px solid rgba(0, 0, 0, 0.2); fill: color-mix(in srgb, #f59e0b 20%, transparent); }
    }
    .d { color: var(--color-text); background: rgb(var(--rgb) / 50%); }
  `;
  assert.deepEqual(
    rawColors(css).map(({ literal }) => literal),
    ['#123', '#fff', 'rgb(255 255 255 / 18%)', 'rgba(0, 0, 0, 0.2)', '#f59e0b'],
  );
  assert.deepEqual(
    rawColors(css).map(({ line }) => line),
    [4, 6, 6, 8, 8],
  );
});

test('no stylesheet holds more raw colours than its allowance', () => {
  const over = Object.entries(counts())
    .filter(([file, count]) => count > (ALLOWANCE[file] ?? 0))
    .map(([file, count]) => {
      const literals = rawColors(readFileSync(join(root, file), 'utf8'))
        .map(({ line, literal }) => `    ${file}:${line} ${literal}`)
        .join('\n');
      const allowed = ALLOWANCE[file] ?? 0;
      return `${file}: ${count} raw colour(s), ${allowed} allowed. Use a var(--color-*) token.\n${literals}`;
    });
  assert.deepEqual(over, []);
});

test('allowances follow the stylesheets down', () => {
  const now = counts();
  const stale = Object.entries(ALLOWANCE)
    .filter(([file, allowed]) => !existsSync(join(root, file)) || (now[file] ?? 0) < allowed)
    .map(([file, allowed]) =>
      existsSync(join(root, file))
        ? `${file}: lower the allowance from ${allowed} to ${now[file]}`
        : `${file}: the file is gone; drop its allowance`,
    );
  assert.deepEqual(stale, []);
});
