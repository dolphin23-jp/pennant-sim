import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import type { GameBoxScore, GamePlayLog, GameSummary, TeamKey } from '../../engine';
import { PlayByPlay } from './PlayByPlay';
import { Button, SegmentedControl, teamTextColor } from '../ui';
import { GameDetailView } from './GameDetailView';
import { useDialog } from './useDialog';

type GameDetailViewId = 'box' | 'playByPlay';

const VIEW_STORAGE_KEY = 'pennant-sim:gameDetailView';

const VIEW_OPTIONS: Array<{ id: GameDetailViewId; label: string }> = [
  { id: 'box', label: 'ボックススコア' },
  { id: 'playByPlay', label: 'プレイバイプレイ' },
];

function readStoredView(): GameDetailViewId {
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'playByPlay' ? 'playByPlay' : 'box';
  } catch {
    return 'box';
  }
}

function storeView(view: GameDetailViewId) {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Storage can be unavailable (private windows); the choice then lasts this session only.
  }
}

/** 延長・サヨナラ・完封・引分 for the header's meta line. */
function resultNotes(box: GameSummary | GameBoxScore): string[] {
  return [
    box.tie ? '引分' : null,
    box.extraInnings ? `延長${box.innings.length}回` : null,
    box.walkoff ? 'サヨナラ' : null,
    box.shutoutTeam ? `${TINFO[box.shutoutTeam].ab}完封` : null,
  ].filter((note): note is string => Boolean(note));
}

export function GameDetailModal({
  box,
  playLog,
  yielding = false,
  onSelectPlayer,
  onClose,
  onWatchLive,
}: {
  box: GameSummary | GameBoxScore | null;
  /** Play-by-play, kept for the user's most recent games. */
  playLog?: GamePlayLog | null;
  /** True while PlayerDetailModal is open above this modal. */
  yielding?: boolean;
  onSelectPlayer?(playerId: string, teamKey: TeamKey): void;
  onClose(): void;
  /** Replays the game in the live viewer, for games whose play-by-play is kept. */
  onWatchLive?: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<GameDetailViewId>(readStoredView);

  useEffect(() => {
    if (!box) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [box]);

  useEffect(() => {
    if (!box || yielding) return;
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [box, onClose, yielding]);

  useDialog(dialogRef, { open: Boolean(box), active: Boolean(box) && !yielding, onClose });

  if (!box) return null;

  const away = TINFO[box.awayKey];
  const home = TINFO[box.homeKey];
  const showPlayByPlay = Boolean(playLog) && view === 'playByPlay';
  const changeView = (next: GameDetailViewId) => {
    setView(next);
    storeView(next);
    bodyRef.current?.scrollTo?.({ top: 0 });
  };

  return (
    <div
      className="player-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-modal-title"
        tabIndex={-1}
      >
        <header className="player-modal__header">
          <div>
            <h1 className="player-modal__title game-modal__title" id="game-modal-title">
              <span
                className="game-modal__team"
                style={{ '--game-modal-team': teamTextColor(away.c) } as CSSProperties}
              >
                {away.ab}
              </span>
              <span className="game-modal__score">
                {box.awayScore}-{box.homeScore}
              </span>
              <span
                className="game-modal__team"
                style={{ '--game-modal-team': teamTextColor(home.c) } as CSSProperties}
              >
                {home.ab}
              </span>
            </h1>
            <div className="player-modal__meta">{[box.date, ...resultNotes(box)].join(' ・ ')}</div>
          </div>
          <div className="player-modal__actions">
            {onWatchLive && (
              <Button onClick={onWatchLive} ariaLabel="この試合をライブで見る">
                ライブで見る
              </Button>
            )}
            <Button
              onClick={onClose}
              color="var(--color-surface-muted)"
              ariaLabel="試合詳細を閉じる"
            >
              閉じる
            </Button>
          </div>
        </header>
        {playLog && (
          <div className="game-modal__views">
            <SegmentedControl
              options={VIEW_OPTIONS}
              value={view}
              onChange={changeView}
              ariaLabel="試合詳細の表示内容"
            />
          </div>
        )}
        <div className="player-modal__body" ref={bodyRef}>
          {showPlayByPlay && playLog ? (
            <PlayByPlay log={playLog} />
          ) : (
            <GameDetailView box={box} onSelectPlayer={onSelectPlayer} />
          )}
        </div>
      </div>
    </div>
  );
}
