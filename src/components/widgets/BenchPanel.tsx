import { useMemo, useState, type CSSProperties } from 'react';

import { displayOVRBreakdown } from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { AgePositionFilterBar } from './AgePositionFilterBar';
import { aptitudeToneColor } from './aptitudeDisplay';
import {
  LINEUP_SLOT_ORDER,
  slotAptitude,
  slotDisplayOVR,
  type LineupAssignments,
  type LineupSlot,
} from './FieldDiagram';
import { batterSeasonText } from './playerLines';
import {
  matchesAge,
  matchesPositionFilter,
  type AgeFilter,
  type PositionFilter,
} from './playerFilters';
import { PlayerStatusBadges } from './PlayerStatusBadges';

const SLOT_SHORT: Record<LineupSlot, string> = {
  捕手: '捕',
  一塁手: '一',
  二塁手: '二',
  三塁手: '三',
  遊撃手: '遊',
  左翼手: '左',
  中堅手: '中',
  右翼手: '右',
  extra: 'DH',
};

/**
 * Where a selected bench player can go, right on his card: each place with the OVR he
 * would have there (against the starter he would replace), so he is placed in one tap
 * without scrolling back up to the field.
 */
function PlacementChips({
  player,
  assignments,
  onPlace,
}: {
  player: Player;
  assignments: LineupAssignments;
  onPlace(slot: LineupSlot): void;
}) {
  return (
    <div className="bench-chips" role="group" aria-label={`${player.name}の配置先`}>
      {LINEUP_SLOT_ORDER.map((slot) => {
        const value = slotDisplayOVR(slot, player) ?? 0;
        const occupant = assignments[slot];
        const occupantValue = slotDisplayOVR(slot, occupant);
        const delta = occupantValue === null ? null : value - occupantValue;
        const color = aptitudeToneColor(slotAptitude(slot, player));
        const label = slot === 'extra' ? 'DH' : slot;
        return (
          <button
            key={slot}
            type="button"
            className="bench-chip"
            style={color ? ({ '--chip-color': color } as CSSProperties) : undefined}
            aria-label={`${player.name}を${label}に配置、OVR${value}${occupant ? `、現在は${occupant.name}（${occupantValue}）` : ''}`}
            title={occupant ? `${label}：${occupant.name}（${occupantValue}）と入れ替え` : label}
            onClick={() => onPlace(slot)}
          >
            <span className="bench-chip__slot">{SLOT_SHORT[slot]}</span>
            <strong>{value}</strong>
            {delta !== null && (
              <span
                className={`bench-chip__delta${delta > 0 ? ' bench-chip__delta--up' : delta < 0 ? ' bench-chip__delta--down' : ''}`}
              >
                {delta > 0 ? `+${delta}` : delta === 0 ? '±0' : `−${-delta}`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function BenchPanel({
  players,
  accumulated,
  restDate = null,
  armedPlayerId,
  assignments,
  onToggleArm,
  onPlace,
  onSelectPlayer,
}: {
  players: Player[];
  accumulated: AccumulatedStats;
  /** The next game's date, for 疲労 beside each player. */
  restDate?: string | null;
  armedPlayerId: string | null;
  /** The current lineup, for what a placement would replace. */
  assignments: LineupAssignments;
  onToggleArm(player: Player): void;
  /** Put the selected (armed) bench player straight into a place. */
  onPlace(slot: LineupSlot): void;
  onSelectPlayer(player: Player): void;
}) {
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const [positionFilter, setPositionFilter] = useState<PositionFilter>('all');
  const filteredPlayers = useMemo(
    () =>
      players.filter(
        (player) => matchesAge(player, ageFilter) && matchesPositionFilter(player, positionFilter),
      ),
    [players, ageFilter, positionFilter],
  );

  return (
    <Card ariaLabel="ベンチの野手一覧">
      <SectionTitle>控え</SectionTitle>
      <div className="pitching-card__lead">
        「配置する」を押すと、守備位置ごとのOVRが出ます。押した位置へそのまま入れ替えます（上の守備位置図をタップしても配置できます）。
      </div>
      {players.length > 0 && (
        <AgePositionFilterBar
          ageFilter={ageFilter}
          onAgeFilterChange={setAgeFilter}
          positionFilter={positionFilter}
          onPositionFilterChange={setPositionFilter}
          matchCount={filteredPlayers.length}
          totalCount={players.length}
          ariaLabelPrefix="ベンチの野手"
        />
      )}
      {!players.length ? (
        <EmptyState>ベンチの野手はいません。</EmptyState>
      ) : !filteredPlayers.length ? (
        <EmptyState>条件に一致するベンチの野手がいません。</EmptyState>
      ) : (
        <div role="list" aria-label="ベンチの野手" className="bench-grid">
          {filteredPlayers.map((player) => {
            const armed = armedPlayerId === player.id;
            const injured = (player.injuryDays ?? 0) > 0;
            const breakdown = displayOVRBreakdown(player, player.pos);
            return (
              <div
                role="listitem"
                key={player.id}
                className={`bench-card${armed ? ' bench-card--armed' : ''}`}
              >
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
                    {player.pos ?? '-'} ・ OVR <strong>{breakdown.total}</strong>
                    {breakdown.specialAdjustment !== 0 &&
                      `（うち特殊能力 ${breakdown.specialAdjustment > 0 ? '+' : ''}${Math.round(breakdown.specialAdjustment)}）`}
                  </div>
                  <div className="pitcher-line__stats">{batterSeasonText(player, accumulated)}</div>
                </div>
                <button
                  type="button"
                  disabled={injured}
                  aria-pressed={armed}
                  aria-label={
                    armed
                      ? `${player.name}の配置選択を解除`
                      : `${player.name}を配置対象に選択、続けて配置先を選ぶ`
                  }
                  onClick={() => onToggleArm(player)}
                  className="bench-card__arm"
                >
                  {armed ? '選択中（解除）' : '配置する'}
                </button>
                {armed && (
                  <PlacementChips player={player} assignments={assignments} onPlace={onPlace} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
