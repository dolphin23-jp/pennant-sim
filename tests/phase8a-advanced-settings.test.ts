// 8a: AI記事の設定 (a service address and its token, for those who run one) is not on the
// news screen any more but folded into 設定 → 詳細設定, with the debug mode; what is
// applied there is what the news screen uses.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { SettingsSheet } from '../src/components/widgets/SettingsSheet';
import {
  loadNarrativeConnection,
  saveNarrativeConnection,
  useNarrativeConnection,
} from '../src/narrative/connection';
import { SettingsProvider } from '../src/state/settings';

// The test runner compiles JSX to React.createElement (Vite uses the automatic runtime).
(globalThis as { React?: typeof React }).React = React;

test('詳細設定 holds the debug mode and the AI articles, folded away', () => {
  const html = renderToStaticMarkup(
    createElement(
      SettingsProvider,
      null,
      createElement(SettingsSheet, {
        debugMode: false,
        onToggleDebugMode: () => undefined,
        hasActiveGame: false,
        onActiveSlotCleared: () => undefined,
        onClose: () => undefined,
      }),
    ),
  );
  const advanced = html.indexOf('詳細設定（上級者向け）');
  assert.ok(advanced > 0, 'the advanced section is there');
  assert.match(html, /<details class="disclosure settings-sheet__advanced">/, 'closed at first');
  // Both live inside it, after the everyday settings.
  assert.ok(html.indexOf('デバッグモード') > advanced);
  assert.ok(html.indexOf('記事サービスURL') > advanced);
  assert.ok(html.indexOf('AI記事を使う') > advanced);
});

test('what is applied in the settings is what the news screen reads', () => {
  function Reader() {
    const connection = useNarrativeConnection();
    return createElement('span', null, `${connection.enabled}:${connection.url}`);
  }
  saveNarrativeConnection({ enabled: true, url: 'https://articles.example/', token: '' });
  assert.equal(
    renderToStaticMarkup(createElement(Reader)),
    '<span>true:https://articles.example/</span>',
  );
  assert.equal(loadNarrativeConnection().url, 'https://articles.example/');
  saveNarrativeConnection({ enabled: false, url: '', token: '' });
  assert.equal(renderToStaticMarkup(createElement(Reader)), '<span>false:</span>');
});
