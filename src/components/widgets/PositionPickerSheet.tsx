import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { FIELD_POSITIONS } from '../../data';
import { aptitudeFor, aptitudeRank, displayOVRBreakdown, effectiveOVR } from '../../engine';
import type { FieldPosition, Player } from '../../engine';
import { Button, EmptyState } from '../ui';
import { AgePositionFilterBar } from './AgePositionFilterBar';
import { aptitudeToneColor } from './aptitudeDisplay';
import type { LineupAssignments, LineupSlot } from './FieldDiagram';
import { LINEUP_SLOT_ORDER } from './FieldDiagram';
import { matchesAge, type AgeFilter } from './playerFilters';
import { PlayerStatusBadges } from './PlayerStatusBadges';
import { useFocusTrap } from './useFocusTrap';
import { OVR_DESCRIPTIONS, ovrKindClass, ovrLabelAt } from '../ovrLabels';

function bestPositionValue(player: Player): { position: FieldPosition; value: number } {
  return FIELD_POSITIONS.map((position) => ({
    position,
    value: effectiveOVR(player, position),
  })).sort((first, second) => second.value - first.value)[0] as {
    position: FieldPosition;
    value: number;
  };
}

function currentBreakdown(player: Player, slot: LineupSlot) {
  return displayOVRBreakdown(player, slot === 'extra' ? undefined : slot);
}

function assignedSlot(assignments: LineupAssignments, playerId: string): LineupSlot | null {
  return LINEUP_SLOT_ORDER.find((slot) => assignments[slot]?.id === playerId) ?? null;
}

export function PositionPickerSheet({
  slot,
  players,
  assignments,
  restDate = null,
  onSelect,
  onClose,
}: {
  slot: LineupSlot;
  players: Player[];
  assignments: LineupAssignments;
  /** The next game's date, for 疲労 beside each player. */
  restDate?: string | null;
  onSelect(player: Player): void;
  onClose(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  // The player currently holding this slot always stays visible even if they fall
  // outside the filter, so switching it on never makes the current assignment vanish
  // without explanation.
  const candidates = useMemo(
    () =>
      players
        .filter(
          (player) =>
            matchesAge(player, ageFilter) || assignedSlot(assignments, player.id) === slot,
        )
        .map((player) => {
          const best = bestPositionValue(player);
          const breakdown = currentBreakdown(player, slot);
          return {
            player,
            best,
            breakdown,
            aptitude: slot === 'extra' ? null : aptitudeFor(player, slot),
            currentSlot: assignedSlot(assignments, player.id),
          };
        })
        .sort((first, second) => {
          const valueDifference = second.breakdown.total - first.breakdown.total;
          return valueDifference || first.player.name.localeCompare(second.player.name, 'ja');
        }),
    [assignments, players, slot, ageFilter],
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useFocusTrap(dialogRef, true);

  const slotLabel = slot === 'extra' ? '追加打者' : slot;

  return (
    <div
      className="player-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal position-picker"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="position-picker-title"
        tabIndex={-1}
      >
        <header className="player-modal__header">
          <div>
            <h1 className="player-modal__title" id="position-picker-title">
              {slotLabel}の選手を選択
            </h1>
            <div className="player-modal__meta">
              {slot === 'extra'
                ? '守備につかない9人目の打者です。特殊能力込みの表示総合値順です。'
                : `${slot}での特殊能力込み表示総合値順です。基本総合値も併記します。`}
            </div>
          </div>
          <Button onClick={onClose} color="var(--color-surface-muted)" ariaLabel="選手選択を閉じる">
            閉じる
          </Button>
        </header>
        <div className="player-modal__body">
          {players.length > 0 && (
            <AgePositionFilterBar
              ageFilter={ageFilter}
              onAgeFilterChange={setAgeFilter}
              matchCount={candidates.length}
              totalCount={players.length}
              ariaLabelPrefix="選手候補"
            />
          )}
          {!candidates.length ? (
            <EmptyState>選択できる野手がいません。</EmptyState>
          ) : (
            <div className="position-picker__list">
              {candidates.map(({ player, best, breakdown, aptitude, currentSlot }) => {
                const injured = (player.injuryDays ?? 0) > 0;
                const current = currentSlot === slot;
                const difference = slot === 'extra' ? null : breakdown.base - best.value;
                const rank = aptitude === null ? null : aptitudeRank(aptitude);
                const ovrLabel = ovrLabelAt(player, slot === 'extra' ? null : slot);
                const aptitudeColor = aptitudeToneColor(aptitude);
                const borderColor =
                  aptitudeColor ?? (current ? 'var(--color-accent)' : 'var(--color-border)');
                const background = aptitudeColor
                  ? `color-mix(in srgb, ${aptitudeColor} ${current ? 16 : 8}%, ${current ? 'var(--color-accent-soft)' : 'var(--color-surface-raised)'})`
                  : current
                    ? 'var(--color-accent-soft)'
                    : 'var(--color-surface-raised)';
                return (
                  <button
                    key={player.id}
                    type="button"
                    disabled={injured}
                    className={`position-picker__row${current ? ' position-picker__row--current' : ''}`}
                    aria-label={`${player.name}を${slotLabel}に配置、${ovrLabel.label} ${breakdown.total}${aptitude === null ? '' : `、適性ランク${rank}、${aptitude}%`}${currentSlot && !current ? `、現在は${currentSlot === 'extra' ? '追加打者' : currentSlot}` : ''}`}
                    onClick={() => onSelect(player)}
                    style={
                      {
                        '--picker-border': borderColor,
                        '--picker-bg': background,
                      } as CSSProperties
                    }
                  >
                    <span className="position-picker__who">
                      <strong className="position-picker__name">{player.name}</strong>
                      <span className="position-picker__sub">
                        本職 {player.pos ?? '-'}
                        {currentSlot
                          ? ` / ${currentSlot === slot ? '現在配置' : `${currentSlot === 'extra' ? '追加打者' : currentSlot}から入替`}`
                          : ' / ベンチ'}
                      </span>
                      <span className="position-picker__badges">
                        <PlayerStatusBadges player={player} compact restDate={restDate} />
                      </span>
                    </span>
                    <span className="position-picker__metric">
                      <span
                        className={`position-picker__metric-label ${ovrKindClass(ovrLabel.kind)}`}
                        title={OVR_DESCRIPTIONS[ovrLabel.kind]}
                      >
                        {ovrLabel.label}
                      </span>
                      <strong className={breakdown.total >= 80 ? 'metric-highlight' : undefined}>
                        {breakdown.total}
                      </strong>
                    </span>
                    <span className="position-picker__metric">
                      <span className="position-picker__metric-label">適性</span>
                      <strong
                        className="position-picker__aptitude"
                        style={
                          aptitudeColor
                            ? ({ '--picker-apt-color': aptitudeColor } as CSSProperties)
                            : undefined
                        }
                      >
                        {aptitude === null ? '-' : `${rank} ${aptitude}%`}
                      </strong>
                    </span>
                    <span className="position-picker__metric">
                      <span className="position-picker__metric-label">最良位置比</span>
                      <strong
                        className={difference === 0 ? 'metric-highlight' : undefined}
                        title={`最良は${best.position}（基本総合値 ${best.value}）`}
                      >
                        {difference === null ? '-' : difference === 0 ? '±0' : String(difference)}
                      </strong>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
