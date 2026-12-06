import { useState } from 'react';

import { saveNarrativeConnection, useNarrativeConnection } from '../../narrative/connection';
import { narrativeArticleService, validProxyUrl } from '../../narrative/service';
import { Button } from '../ui';

/**
 * AI記事の設定: the article service's address and its token, for those who run one. 8a: in
 * 設定 → 詳細設定 rather than on the news screen, since most players have no such service.
 */
export function AiArticleSettings() {
  const connection = useNarrativeConnection();
  const [draft, setDraft] = useState(connection);
  const [status, setStatus] = useState('');

  const apply = () => {
    const url = draft.url.trim().replace(/\/$/, '') + '/';
    if (draft.enabled && !validProxyUrl(url)) {
      setStatus('HTTPSのサービスURLを入力してください。');
      return;
    }
    if (draft.token && (/^sk-/.test(draft.token) || !/^[A-Za-z0-9_-]{32,256}$/.test(draft.token))) {
      setStatus('記事サービス用のトークンを確認してください。');
      return;
    }
    narrativeArticleService.cancelQueued();
    saveNarrativeConnection({ ...draft, url });
    setStatus('設定を適用しました。');
  };

  return (
    <div className="ai-settings">
      <p>
        日本一、大記録、引退、大型移籍など、過去のキャリアや球団史と結びつける価値がある出来事だけをOpenAIで特集化します。試合記事は常に標準記事で、AIトークンを使いません。
      </p>
      <label className="ui-check">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
        />
        AI記事を使う
      </label>
      <label className="ui-field">
        記事サービスURL
        <input
          type="url"
          className="ui-input"
          value={draft.url}
          placeholder="https://your-worker.workers.dev/"
          onChange={(event) => setDraft({ ...draft, url: event.target.value })}
        />
      </label>
      <label className="ui-field">
        記事サービス利用トークン
        <input
          type="password"
          className="ui-input"
          autoComplete="off"
          value={draft.token}
          onChange={(event) => setDraft({ ...draft, token: event.target.value })}
        />
      </label>
      <small>
        OpenAI API
        keyではありません。利用トークンはこのタブを再読み込みすると消去されます。生成済み記事はセーブに残ります。
      </small>
      <div className="ai-settings__actions">
        <Button onClick={apply}>設定を適用</Button>
        <span role="status">{status}</span>
      </div>
    </div>
  );
}
