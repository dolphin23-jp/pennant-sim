import { useCallback } from 'react';

import { displayOVR } from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { availabilityFor, lastStartText, starterSeasonText } from './playerLines';
import { AvailabilityBadge, PlayerStatusBadges } from './PlayerStatusBadges';
import { usePointerDrag } from './usePointerDrag';

export function RotationOrderList({
  pitchers,
  slotCount,
  statsSource,
  restDate,
  onMove,
  onReorder,
  onSelectPlayer,
}: {
  pitchers: Player[];
  slotCount: number;
  /** This season's stats for the stat line under each name. */
  statsSource: AccumulatedStats;
  /** The next game's date, for 登板可 / 疲労 / 休養 and days of rest. */
  restDate: string | null;
  onMove(index: number, direction: -1 | 1): void;
  onReorder(activeId: string, overId: string): void;
  onSelectPlayer(player: Player): void;
}) {
  const pitcherIds = pitchers.map((pitcher) => pitcher.id);
  const handleDrop = useCallback(
    (activeId: string, overId: string) => {
      if (activeId !== overId && pitcherIds.includes(activeId) && pitcherIds.includes(overId)) {
        onReorder(activeId, overId);
      }
    },
    [onReorder, pitcherIds],
  );
  const drag = usePointerDrag(handleDrop);

  return (
    <Card ariaLabel="先発ローテーションの編集">
      <div className="pitching-card__head">
        <SectionTitle>先発ローテーション</SectionTitle>
        <span className="pitching-card__count">
          <strong>{pitchers.length}</strong>
          {' / '}
          {slotCount}枠
        </span>
      </div>
      {!pitchers.length ? (
        <EmptyState>先発ロールの投手がいません。</EmptyState>
      ) : (
        <ol className="order-list">
          {pitchers.map((pitcher, index) => {
            const dragging = drag.activeId === pitcher.id;
            const dropTarget =
              drag.activeId !== null && drag.overId === pitcher.id && drag.activeId !== pitcher.id;
            const lastStart = lastStartText(pitcher, restDate);
            return (
              <li
                key={pitcher.id}
                data-drop-id={pitcher.id}
                className={`order-row${dropTarget ? ' order-row--drop' : ''}${dragging ? ' order-row--dragging' : ''}`}
              >
                <strong aria-label={`ローテーション${index + 1}番手`} className="order-row__index">
                  {index + 1}
                </strong>
                <button
                  type="button"
                  {...drag.handleProps(pitcher.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp' && index > 0) {
                      event.preventDefault();
                      onMove(index, -1);
                    } else if (event.key === 'ArrowDown' && index < pitchers.length - 1) {
                      event.preventDefault();
                      onMove(index, 1);
                    }
                  }}
                  aria-label={`${pitcher.name}をドラッグまたは上下矢印キーでローテーション順を変更`}
                  title="ドラッグまたは上下矢印キーで登板順変更"
                  className="order-row__grip"
                >
                  ⠿
                </button>
                <div className="pitcher-line">
                  <div className="pitcher-line__head">
                    <button
                      type="button"
                      className="roster-player-button pitcher-line__name"
                      aria-label={`${pitcher.name}の詳細を表示${pitcher.activeRoster === false ? '、二軍登録中' : ''}`}
                      onClick={() => onSelectPlayer(pitcher)}
                    >
                      {pitcher.name}
                    </button>
                    <span className="pitcher-line__age">{pitcher.age}歳</span>
                    {pitcher.activeRoster === false && (
                      <span title="二軍に登録されています" className="farm-tag">
                        二軍
                      </span>
                    )}
                    <AvailabilityBadge availability={availabilityFor(pitcher, restDate)} />
                    <PlayerStatusBadges player={pitcher} compact />
                  </div>
                  <div className="pitcher-line__meta">
                    OVR {displayOVR(pitcher)} ・ スタミナ {Math.round(pitcher.p.stam)}
                    {lastStart && (
                      <>
                        {' ・ '}
                        <span className="pitcher-line__keep">{lastStart}</span>
                      </>
                    )}
                  </div>
                  <div className="pitcher-line__stats">
                    {starterSeasonText(pitcher, statsSource)}
                  </div>
                </div>
                <div className="order-row__moves">
                  <button
                    type="button"
                    disabled={index === 0}
                    aria-label={`${pitcher.name}をローテーションで1つ上へ移動`}
                    onClick={() => onMove(index, -1)}
                    className="order-row__move"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === pitchers.length - 1}
                    aria-label={`${pitcher.name}をローテーションで1つ下へ移動`}
                    onClick={() => onMove(index, 1)}
                    className="order-row__move"
                  >
                    ↓
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="pitching-card__note">
        グリップを別の投手へドラッグするか、矢印で登板順を変更できます。故障時は自動選出へフォールバックします。
      </div>
    </Card>
  );
}
