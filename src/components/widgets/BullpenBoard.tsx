import { useMemo, useState } from 'react';

import { displayOVR } from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { AgePositionFilterBar } from './AgePositionFilterBar';
import { matchesAge, type AgeFilter } from './playerFilters';
import {
  availabilityFor,
  nextGameFatigueText as fatigueText,
  relieverSeasonText,
} from './playerLines';
import { AvailabilityBadge, PlayerStatusBadges } from './PlayerStatusBadges';

function PitcherSlot({
  label,
  pitcher,
  statsSource,
  restDate,
  editable = false,
  onSelectSlot,
  onSelectPlayer,
}: {
  label: string;
  pitcher: Player | null;
  statsSource: AccumulatedStats;
  restDate: string | null;
  editable?: boolean;
  onSelectSlot?(): void;
  onSelectPlayer(player: Player): void;
}) {
  return (
    <div className={`bullpen-slot${editable ? ' bullpen-slot--editable' : ''}`}>
      <div className="bullpen-slot__label">
        <span>{label}</span>
        {editable && (
          <button
            type="button"
            aria-label={`${label}の投手を変更`}
            onClick={onSelectSlot}
            className="bullpen-slot__change"
          >
            変更
          </button>
        )}
      </div>
      {pitcher ? (
        <div className="pitcher-line">
          <div className="pitcher-line__head">
            <button
              type="button"
              className="roster-player-button pitcher-line__name"
              aria-label={`${pitcher.name}の詳細を表示`}
              onClick={() => onSelectPlayer(pitcher)}
            >
              {pitcher.name}
            </button>
            <span className="pitcher-line__age">{pitcher.age}歳</span>
          </div>
          <div className="pitcher-line__head">
            <AvailabilityBadge availability={availabilityFor(pitcher, restDate)} />
            <PlayerStatusBadges player={pitcher} compact />
          </div>
          <div className="pitcher-line__meta">
            OVR {displayOVR(pitcher)}
            {fatigueText(pitcher, restDate)}
          </div>
          <div className="pitcher-line__stats">{relieverSeasonText(pitcher, statsSource)}</div>
        </div>
      ) : (
        <span className="bullpen-slot__empty">該当投手なし</span>
      )}
    </div>
  );
}

export function BullpenBoard({
  closers,
  relievers,
  statsSource,
  restDate,
  onSelectCloserSlot,
  onSelectPlayer,
}: {
  closers: Player[];
  relievers: Player[];
  /** This season's stats for the stat line under each name. */
  statsSource: AccumulatedStats;
  /** The next game's date, for 登板可 / 疲労 / 休養. */
  restDate: string | null;
  onSelectCloserSlot(index: number): void;
  onSelectPlayer(player: Player): void;
}) {
  const setupPitchers = relievers.slice(0, 2);
  const others = useMemo(() => [...closers.slice(2), ...relievers.slice(2)], [closers, relievers]);
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const filteredOthers = useMemo(
    () => others.filter((pitcher) => matchesAge(pitcher, ageFilter)),
    [others, ageFilter],
  );

  return (
    <Card ariaLabel="ブルペン編成">
      <SectionTitle>ブルペン</SectionTitle>
      <div className="pitching-card__lead">
        抑え枠をタップして優先順位を変更できます。中継ぎは、試合ごとに疲労・連投・能力からAIが選びます。「休養」の投手は次の試合で登板しません。
      </div>
      <div className="bullpen-slots">
        <PitcherSlot
          label="抑え（第1）"
          pitcher={closers[0] ?? null}
          statsSource={statsSource}
          restDate={restDate}
          editable={closers.length > 0}
          onSelectSlot={() => onSelectCloserSlot(0)}
          onSelectPlayer={onSelectPlayer}
        />
        <PitcherSlot
          label="抑え（第2）"
          pitcher={closers[1] ?? null}
          statsSource={statsSource}
          restDate={restDate}
          editable={closers.length > 1}
          onSelectSlot={() => onSelectCloserSlot(1)}
          onSelectPlayer={onSelectPlayer}
        />
        <PitcherSlot
          label="セットアップ①"
          pitcher={setupPitchers[0] ?? null}
          statsSource={statsSource}
          restDate={restDate}
          onSelectPlayer={onSelectPlayer}
        />
        <PitcherSlot
          label="セットアップ②"
          pitcher={setupPitchers[1] ?? null}
          statsSource={statsSource}
          restDate={restDate}
          onSelectPlayer={onSelectPlayer}
        />
      </div>

      <div className="bullpen-others">
        <div className="bullpen-others__title">その他</div>
        {others.length > 0 && (
          <AgePositionFilterBar
            ageFilter={ageFilter}
            onAgeFilterChange={setAgeFilter}
            matchCount={filteredOthers.length}
            totalCount={others.length}
            ariaLabelPrefix="その他のブルペン投手"
          />
        )}
        {!others.length ? (
          <EmptyState>その他のブルペン投手はいません。</EmptyState>
        ) : !filteredOthers.length ? (
          <EmptyState>条件に一致するブルペン投手がいません。</EmptyState>
        ) : (
          <div className="bullpen-others__grid">
            {filteredOthers.map((pitcher) => (
              <button
                key={pitcher.id}
                type="button"
                aria-label={`${pitcher.name}の詳細を表示`}
                onClick={() => onSelectPlayer(pitcher)}
                className="bullpen-other"
              >
                <span className="pitcher-line__head">
                  <strong>{pitcher.name}</strong>
                  <AvailabilityBadge availability={availabilityFor(pitcher, restDate)} />
                </span>
                <span className="pitcher-line__meta">
                  {pitcher.role} ・ {pitcher.age}歳 ・ OVR {displayOVR(pitcher)}
                  {fatigueText(pitcher, restDate)}
                </span>
                <span className="pitcher-line__stats">
                  {relieverSeasonText(pitcher, statsSource)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
