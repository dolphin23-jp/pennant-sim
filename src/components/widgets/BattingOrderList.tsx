import { useCallback, type CSSProperties } from 'react';

import { aptitudeFor, displayOVRBreakdown } from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { aptitudeToneColor } from './aptitudeDisplay';
import type { LineupAssignments, LineupSlot } from './FieldDiagram';
import { LINEUP_SLOT_ORDER } from './FieldDiagram';
import { batterSeasonText } from './playerLines';
import { PlayerStatusBadges } from './PlayerStatusBadges';
import { usePointerDrag } from './usePointerDrag';

function slotForPlayer(assignments: LineupAssignments, playerId: string): LineupSlot | null {
  return LINEUP_SLOT_ORDER.find((slot) => assignments[slot]?.id === playerId) ?? null;
}

export function BattingOrderList({
  players,
  assignments,
  accumulated,
  restDate = null,
  onMove,
  onReorder,
  onSelectPlayer,
}: {
  players: Player[];
  assignments: LineupAssignments;
  accumulated: AccumulatedStats;
  /** The next game's date, for 疲労 beside each player. */
  restDate?: string | null;
  onMove(index: number, direction: -1 | 1): void;
  onReorder(activeId: string, overId: string): void;
  onSelectPlayer(player: Player): void;
}) {
  const playerIds = players.map((player) => player.id);
  const handleDrop = useCallback(
    (activeId: string, overId: string) => {
      if (activeId !== overId && playerIds.includes(activeId) && playerIds.includes(overId)) {
        onReorder(activeId, overId);
      }
    },
    [onReorder, playerIds],
  );
  const drag = usePointerDrag(handleDrop);

  return (
    <Card ariaLabel="打順の編集">
      <SectionTitle>打順</SectionTitle>
      {!players.length ? (
        <EmptyState>打順に選手がいません。</EmptyState>
      ) : (
        <ol className="order-list">
          {players.map((player, index) => {
            const slot = slotForPlayer(assignments, player.id);
            const dragging = drag.activeId === player.id;
            const dropTarget =
              drag.activeId !== null && drag.overId === player.id && drag.activeId !== player.id;
            const aptitudeColor =
              slot && slot !== 'extra' ? aptitudeToneColor(aptitudeFor(player, slot)) : null;
            return (
              <li
                key={player.id}
                data-drop-id={player.id}
                className={`order-row order-row--batter${dropTarget ? ' order-row--drop' : ''}${dragging ? ' order-row--dragging' : ''}`}
              >
                <strong aria-label={`${index + 1}番`} className="order-row__index">
                  {index + 1}
                </strong>
                <button
                  type="button"
                  {...drag.handleProps(player.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowUp' && index > 0) {
                      event.preventDefault();
                      onMove(index, -1);
                    } else if (event.key === 'ArrowDown' && index < players.length - 1) {
                      event.preventDefault();
                      onMove(index, 1);
                    }
                  }}
                  aria-label={`${player.name}をドラッグまたは上下矢印キーで打順を変更`}
                  title="ドラッグまたは上下矢印キーで打順変更"
                  className="order-row__grip"
                >
                  ⠿
                </button>
                <div className="pitcher-line">
                  <div className="pitcher-line__head">
                    <button
                      type="button"
                      className="roster-player-button pitcher-line__name"
                      aria-label={`${player.name}の詳細を表示`}
                      onClick={() => onSelectPlayer(player)}
                    >
                      {player.name}
                    </button>
                    <span className="pitcher-line__age">
                      {player.age}歳{player.hand.bat ? ` ・ ${player.hand.bat}打` : ''}
                    </span>
                    <PlayerStatusBadges player={player} compact restDate={restDate} />
                  </div>
                  <div className="pitcher-line__meta">
                    <span
                      className="order-row__slot"
                      style={
                        aptitudeColor
                          ? ({ '--slot-color': aptitudeColor } as CSSProperties)
                          : undefined
                      }
                    >
                      {slot === 'extra' ? 'DH' : (slot ?? '未配置')}
                    </span>
                    {' ・ OVR '}
                    <strong className="order-row__ovr">
                      {
                        displayOVRBreakdown(
                          player,
                          slot === 'extra' ? undefined : (slot ?? undefined),
                        ).total
                      }
                    </strong>
                  </div>
                  <div className="pitcher-line__stats">{batterSeasonText(player, accumulated)}</div>
                </div>
                <div className="order-row__moves">
                  <button
                    type="button"
                    disabled={index === 0}
                    aria-label={`${player.name}を打順で1つ上へ移動`}
                    onClick={() => onMove(index, -1)}
                    className="order-row__move"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === players.length - 1}
                    aria-label={`${player.name}を打順で1つ下へ移動`}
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
        グリップを別の選手へドラッグするか、矢印ボタンで打順を変更できます。
      </div>
    </Card>
  );
}
