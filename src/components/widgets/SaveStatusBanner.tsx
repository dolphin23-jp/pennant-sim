import { useState } from 'react';

import { prepareForReload, useGameState } from '../../state/gameState';
import { Button } from '../ui';

const FAILURE_TEXT = {
  quota:
    'ブラウザの保存容量が足りないため、保存できませんでした。他のサイトのデータや不要なセーブ枠を削除してから「もう一度保存」を押すか、ファイルに書き出して進行を残してください。',
  unavailable:
    'このブラウザでは保存先が使えません（プライベートウィンドウやサイトデータのブロックなど）。進行を残すには、ファイルに書き出してください。',
  other:
    '保存中にエラーが起きました。「もう一度保存」を押すか、ファイルに書き出して進行を残してください。',
} as const;

/**
 * Stays on screen while the game is not being saved: a save that failed (and why, and what
 * to do), or a tab that is read-only because another tab of the game writes the saves.
 */
export function SaveStatusBanner() {
  const game = useGameState();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  if (!game.teams || !game.playerTeam) return null;

  const run = async (action: () => Promise<boolean>, done: string, failed: string) => {
    setBusy(true);
    try {
      setStatus((await action()) ? done : failed);
    } finally {
      setBusy(false);
    }
  };

  if (game.writeAccess === 'elsewhere' || game.writeAccess === 'lost') {
    return (
      <div className="save-status-banner save-status-banner--readonly" role="alert">
        <p className="save-status-banner__text">
          {game.writeAccess === 'elsewhere'
            ? 'このゲームは別のタブでも開かれています。このタブでの進行は保存されません。'
            : '別のタブがこのゲームの保存を引き継ぎました。このタブでの進行は保存されません。'}
        </p>
        <div className="save-status-banner__actions">
          {game.writeAccess === 'elsewhere' ? (
            <Button onClick={game.takeOverSaving} ariaLabel="このタブで保存を引き継いで続ける">
              このタブで続ける
            </Button>
          ) : (
            <Button
              onClick={() => {
                prepareForReload();
                window.location.reload();
              }}
              color="var(--color-surface-muted)"
            >
              再読み込み
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!game.saveFailure) return null;
  return (
    <div className="save-status-banner save-status-banner--failed" role="alert">
      <p className="save-status-banner__text">
        <strong>保存に失敗しました。</strong>
        {FAILURE_TEXT[game.saveFailure.kind]}
      </p>
      <div className="save-status-banner__actions">
        <Button
          disabled={busy}
          onClick={() => void run(game.retrySave, '保存しました', 'まだ保存できません')}
        >
          もう一度保存
        </Button>
        <Button
          disabled={busy}
          color="var(--color-surface-muted)"
          onClick={() => void run(game.exportCurrent, '書き出しました', '書き出せませんでした')}
          ariaLabel="いまの進行をセーブファイルに書き出す"
        >
          ファイルに書き出す
        </Button>
        <span className="inline-status" role="status" aria-live="polite">
          {status}
        </span>
      </div>
    </div>
  );
}
