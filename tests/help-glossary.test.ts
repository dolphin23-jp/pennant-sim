import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { GLOSSARY, glossaryEntry, searchGlossary } from '../src/data/glossary';

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });

test('every glossary entry has a unique id, a term, a summary and a note', () => {
  const ids = GLOSSARY.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of GLOSSARY) {
    assert.ok(entry.term.trim(), entry.id);
    assert.ok(entry.summary.trim().endsWith('。'), `${entry.id} summary`);
    assert.ok(entry.detail.length > entry.summary.length, `${entry.id} detail`);
  }
});

test('every <Term id> on a screen names a glossary entry', () => {
  const used = new Set<string>();
  for (const file of sourceFiles(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components'),
  )) {
    for (const match of readFileSync(file, 'utf8').matchAll(/<Term id="([^"]+)"/g))
      used.add(match[1]!);
  }
  assert.ok(used.size >= 5, `only ${used.size} terms used`);
  for (const id of used) assert.ok(glossaryEntry(id), `missing glossary entry: ${id}`);
});

test('the glossary search finds a term by name, alias or full-width spelling', () => {
  assert.ok(searchGlossary('war').some((entry) => entry.id === 'war'));
  assert.ok(searchGlossary('ＷＡＲ').some((entry) => entry.id === 'war'));
  assert.ok(searchGlossary('抹消').some((entry) => entry.id === 'activeRoster'));
  assert.equal(searchGlossary('').length, GLOSSARY.length);
  assert.equal(searchGlossary('存在しない用語xyz').length, 0);
});
