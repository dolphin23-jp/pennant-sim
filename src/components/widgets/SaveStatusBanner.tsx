import { useState } from 'react';

import { prepareForReload, useGameActions, useGameSelector } from '../../state/gameState';
import type { SaveFailureKind } from '../../state/storage';
import type { WriteAccess } from '../../state/tabLock';
import { useConfirm } from '../ConfirmDialog';
import { Button } from '../ui';

const FAILURE_TEXT = {
  quota:
    'ブラウザの保存容量が足りないため、保存できませんでした。他のサイトのデータや不要なセーブ枠を削除してから「もう一度保存」を押すか、ファイルに書き出して進行を残してください。',
  unavailable:
    'このブラウザでは保存先が使えません（プライベートウィンドウやサイトデータのブロックなど）。進行を残すには、ファイルに書き出してください。',
  other:
    '保存中にエラーが起きました。「もう一度保存」を押すか、ファイルに書き出して進行を残してください。',
} as const;

// Read through selectors: the banner sits on every screen and changes only with these.
const selectInGame = (game: { teams: unknown; playerTeam: unknown }) =>
  Boolean(game.teams && game.playerTeam);
const selectWriteAccess = (game: { writeAccess: WriteAccess }) => game.writeAccess;
// Something in this tab that is not in the saves (a takeover reloads from them).
const selectAtRisk = (game: { progressAtRisk: string | null }) => game.progressAtRisk !== null;
const selectSaveFailure = (game: {
  saveFailure: { kind: SaveFailureKind; message: string } | null;
}) => game.saveFailure;

/**
 * Stays on screen while the game is not being saved: a save that failed (and why, and what
 * to do), or a tab that is read-only because another tab of the game writes the saves.
 */
export function SaveStatusBanner() {
  const inGame = useGameSelector(selectInGame);
  const writeAccess = useGameSelector(selectWriteAccess);
  const saveFailure = useGameSelector(selectSaveFailure);
  const atRisk = useGameSelector(selectAtRisk);
  const game = useGameActions();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  if (!inGame) return null;

  const run = async (action: () => Promise<boolean>, done: string, failed: string) => {
    setBusy(true);
    try {
      setStatus((await action()) ? done : failed);
    } finally {
      setBusy(false);
    }
  };

  if (writeAccess === 'elsewhere' || writeAccess === 'lost') {
    return (
      <div className="save-status-banner save-status-banner--readonly" role="alert">
        <p className="save-status-banner__text">
          {writeAccess === 'elsewhere'
            ? 'このゲームは別のタブでも開かれています。このタブでは見ることだけができ、試合やオフシーズンは進められません。'
            : '別のタブがこのゲームの保存を引き継ぎました。このタブでは見ることだけができます。続けるには再読み込みしてください。'}
        </p>
        <div className="save-status-banner__actions">
          {writeAccess === 'elsewhere' ? (
            <Button
              onClick={() => {
                void (async () => {
                  // The takeover starts again from the saves: say what that drops here.
                  if (
                    atRisk &&
                    !(await confirm({
                      title: 'このタブで続けますか？',
                      message:
                        '保存されている最新の進行を読み込み直して、このタブで続けます。このタブで行った変更（打順や編成など）は保存されていないため、なくなります。',
                      confirmLabel: 'このタブで続ける',
                      danger: true,
                    }))
                  )
                    return;
                  game.takeOverSaving();
                })();
              }}
              ariaLabel="このタブで保存を引き継いで続ける"
            >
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

  if (!saveFailure) return null;
  return (
    <div className="save-status-banner save-status-banner--failed" role="alert">
      <p className="save-status-banner__text">
        <strong>保存に失敗しました。</strong>
        {FAILURE_TEXT[saveFailure.kind]}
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
