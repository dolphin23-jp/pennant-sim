import { useCallback, type CSSProperties } from 'react';

import {
  aptitudeFor,
  aptitudeRank,
  calcOVR,
  displayOVRBreakdown,
  effectiveOVR,
} from '../../engine';
import type { Player } from '../../engine';
import type { FieldPosition } from '../../presentation/prose';
import { Card, LampFigure, SectionTitle, TermTooltip } from '../ui';
import { aptitudeToneColor } from './aptitudeDisplay';
import { OVR_DESCRIPTIONS, ovrKindClass, ovrLabelAt } from '../ovrLabels';
import type { PointerDragHandleProps } from './usePointerDrag';
import { usePointerDrag } from './usePointerDrag';

export type LineupSlot = FieldPosition | 'extra';
export type LineupAssignments = Record<LineupSlot, Player | null>;

export const POSITION_LAYOUT: Record<FieldPosition, { left: string; top: string }> = {
  捕手: { left: '50%', top: '86%' },
  一塁手: { left: '78%', top: '64%' },
  二塁手: { left: '63%', top: '47%' },
  三塁手: { left: '22%', top: '64%' },
  遊撃手: { left: '37%', top: '47%' },
  左翼手: { left: '20%', top: '24%' },
  中堅手: { left: '50%', top: '12%' },
  右翼手: { left: '80%', top: '24%' },
};

export const FIELD_SLOT_ORDER = Object.keys(POSITION_LAYOUT) as FieldPosition[];
export const LINEUP_SLOT_ORDER: LineupSlot[] = [...FIELD_SLOT_ORDER, 'extra'];

export function slotEffectiveOVR(slot: LineupSlot, player: Player | null): number | null {
  if (!player) return null;
  return slot === 'extra' ? calcOVR(player) : effectiveOVR(player, slot);
}

export function slotDisplayOVR(slot: LineupSlot, player: Player | null): number | null {
  if (!player) return null;
  const position = slot === 'extra' ? undefined : slot;
  return displayOVRBreakdown(player, position).total;
}

export function slotAptitude(slot: LineupSlot, player: Player | null): number | null {
  if (!player || slot === 'extra') return null;
  return aptitudeFor(player, slot);
}

export function averageLineupOVR(assignments: LineupAssignments): number {
  const values = LINEUP_SLOT_ORDER.map((slot) => slotDisplayOVR(slot, assignments[slot])).filter(
    (value): value is number => value !== null,
  );
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function SlotButton({
  slot,
  player,
  selected,
  dragging,
  dropTarget,
  armedHint,
  dragHandleProps,
  onSelect,
}: {
  slot: LineupSlot;
  player: Player | null;
  selected: boolean;
  dragging: boolean;
  dropTarget: boolean;
  armedHint: string | null;
  dragHandleProps: PointerDragHandleProps;
  onSelect(slot: LineupSlot): void;
}) {
  const position = slot === 'extra' ? undefined : slot;
  const breakdown = player ? displayOVRBreakdown(player, position) : null;
  const aptitude = slotAptitude(slot, player);
  const rank = aptitude === null ? null : aptitudeRank(aptitude);
  const ovrLabel = ovrLabelAt(player, position);
  const aptitudeColor = aptitudeToneColor(aptitude);
  const label = slot === 'extra' ? 'DH' : slot;
  const armedTarget = Boolean(armedHint) && !dropTarget;
  const borderColor = dropTarget
    ? 'var(--color-accent)'
    : armedTarget
      ? 'var(--color-accent)'
      : (aptitudeColor ?? (selected ? 'var(--color-accent)' : 'var(--color-border-strong)'));
  const background = armedTarget
    ? 'color-mix(in srgb, var(--color-accent) 14%, var(--color-surface-raised))'
    : aptitudeColor
      ? `color-mix(in srgb, ${aptitudeColor} ${selected ? 18 : 10}%, ${selected ? 'var(--color-accent-soft)' : 'var(--color-surface-raised)'})`
      : selected
        ? 'var(--color-accent-soft)'
        : 'var(--color-surface-raised)';
  const slotClass = [
    'field-slot',
    dragging && 'field-slot--dragging',
    dropTarget && 'field-slot--drop',
    armedTarget && 'field-slot--armed',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      data-drop-id={slot}
      className={slotClass}
      style={{ '--slot-border': borderColor, '--slot-bg': background } as CSSProperties}
    >
      <button
        type="button"
        className="field-slot__card"
        aria-label={`${label}${player ? `、${player.name}、${ovrLabel.label} ${breakdown?.total}${aptitude === null ? '' : `、適性ランク${rank}、${aptitude}%`}${player.activeRoster === false ? '、二軍登録中' : ''}` : '、未選択'}を変更${armedHint ? `。${armedHint}をここに配置` : ''}`}
        aria-pressed={selected}
        onClick={() => onSelect(slot)}
      >
        <span className="field-slot__label">
          {label}
          {player?.activeRoster === false && (
            <span className="field-slot__farm" title="二軍に登録されています">
              二軍
            </span>
          )}
        </span>
        <strong className="field-slot__name">{player?.name ?? '選手を選択'}</strong>
        <span className="field-slot__ovr">
          {breakdown === null ? (
            'OVR -'
          ) : (
            <>
              <span className={ovrKindClass(ovrLabel.kind)} title={OVR_DESCRIPTIONS[ovrLabel.kind]}>
                {ovrLabel.label}
              </span>{' '}
              <strong className={breakdown.total >= 80 ? 'metric-highlight' : undefined}>
                {breakdown.total}
              </strong>
            </>
          )}
          {aptitude !== null && (
            <span className="field-slot__apt">
              適性{' '}
              <strong
                style={
                  aptitudeColor
                    ? ({ '--slot-apt-color': aptitudeColor } as CSSProperties)
                    : undefined
                }
              >
                {rank} {aptitude}%
              </strong>
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="field-slot__handle"
        {...dragHandleProps}
        onClick={() => onSelect(slot)}
        aria-label={`${label}${player ? `の${player.name}` : ''}を別の守備枠へドラッグ、またはEnterで選択して入れ替え`}
        title="ドラッグ、またはEnterで選択して入れ替え"
      >
        ⠿
      </button>
    </div>
  );
}

export function FieldDiagram({
  assignments,
  selectedSlot,
  armedPlayerName = null,
  onSelectSlot,
  onSwapSlots,
}: {
  assignments: LineupAssignments;
  selectedSlot: LineupSlot | null;
  armedPlayerName?: string | null;
  onSelectSlot(slot: LineupSlot): void;
  onSwapSlots(first: LineupSlot, second: LineupSlot): void;
}) {
  const average = averageLineupOVR(assignments);
  const handleDrop = useCallback(
    (activeId: string, overId: string) => {
      if (
        activeId !== overId &&
        LINEUP_SLOT_ORDER.includes(activeId as LineupSlot) &&
        LINEUP_SLOT_ORDER.includes(overId as LineupSlot)
      ) {
        onSwapSlots(activeId as LineupSlot, overId as LineupSlot);
      }
    },
    [onSwapSlots],
  );
  const drag = usePointerDrag(handleDrop);
  const renderSlot = (slot: LineupSlot) => (
    <SlotButton
      slot={slot}
      player={assignments[slot]}
      selected={selectedSlot === slot}
      dragging={drag.activeId === slot}
      dropTarget={drag.activeId !== null && drag.overId === slot && drag.activeId !== slot}
      armedHint={armedPlayerName}
      dragHandleProps={drag.handleProps(slot)}
      onSelect={onSelectSlot}
    />
  );

  return (
    <Card ariaLabel="守備位置の編成">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <SectionTitle>守備位置</SectionTitle>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <TermTooltip term="平均OVR" description="各守備位置に配置された選手のOVR平均値です。" />
          <LampFigure
            label="Avg OVR"
            value={average.toFixed(1)}
            elite={average >= 75}
            ariaLabel={`平均OVR ${average.toFixed(1)}`}
            compact
          />
        </div>
      </div>
      {armedPlayerName && (
        <div
          role="status"
          style={{
            marginTop: 8,
            padding: '7px 10px',
            border: '1px dashed var(--color-accent)',
            borderRadius: 8,
            color: 'var(--color-accent)',
            background: 'var(--color-accent-soft)',
            fontSize: 'var(--text-sm)',
            fontWeight: 700,
          }}
        >
          {armedPlayerName}を配置します。守備位置をタップしてください。
        </div>
      )}

      {/* The field is a size container: the slot cards and the field's height follow its
          width, so the cards never overlap however narrow the column gets. */}
      <div className="field-diagram">
        <div className="field-diagram__field">
          <svg
            className="field-diagram__turf"
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern
                id="fd-mow"
                width="9"
                height="9"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(28)"
              >
                <rect width="9" height="9" fill="transparent" />
                <rect width="4.5" height="9" fill="var(--field-mow-line)" />
              </pattern>
            </defs>
            <rect width="100" height="100" fill="url(#fd-mow)" />
            <polygon
              points="50,88 74,65 50,49 26,65"
              fill="var(--field-dirt)"
              stroke="var(--field-dirt-line)"
              strokeWidth="0.4"
            />
            <circle
              cx="50"
              cy="71"
              r="4"
              fill="var(--field-dirt)"
              stroke="var(--field-dirt-line)"
              strokeWidth="0.3"
            />
            <line x1="50" y1="88" x2="3" y2="4" stroke="var(--field-chalk)" strokeWidth="0.5" />
            <line x1="50" y1="88" x2="97" y2="4" stroke="var(--field-chalk)" strokeWidth="0.5" />
            <polygon
              points="50,88 74,65 50,49 26,65"
              fill="none"
              stroke="var(--field-chalk-strong)"
              strokeWidth="0.55"
              strokeDasharray="1.6 1.6"
            />
          </svg>
          {FIELD_SLOT_ORDER.map((position) => {
            const coordinates = POSITION_LAYOUT[position];
            return (
              <div
                key={position}
                className="field-diagram__spot"
                style={
                  {
                    '--spot-left': coordinates.left,
                    '--spot-top': coordinates.top,
                  } as CSSProperties
                }
              >
                {renderSlot(position)}
              </div>
            );
          })}
        </div>

        <div className="field-diagram__extra">
          {renderSlot('extra')}
          <div className="field-diagram__note">
            9人目は守備につかない追加打者枠です。グリップを別の枠へドラッグすると選手を入れ替えます。
          </div>
        </div>
      </div>
    </Card>
  );
}
