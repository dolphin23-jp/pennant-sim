import { useMemo, useState } from 'react';

import { displayOVR } from '../../engine';
import type { AccumulatedStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { AgePositionFilterBar } from './AgePositionFilterBar';
import { matchesAge, type AgeFilter } from './playerFilters';
import { availabilityFor, starterSeasonText } from './playerLines';
import { AvailabilityBadge, PlayerStatusBadges } from './PlayerStatusBadges';

export function RotationCandidatesList({
  pitchers,
  statsSource,
  restDate,
  onPromote,
  onSelectPlayer,
}: {
  pitchers: Player[];
  statsSource: AccumulatedStats;
  restDate: string | null;
  onPromote(pitcher: Player): void;
  onSelectPlayer(player: Player): void;
}) {
  const [ageFilter, setAgeFilter] = useState<AgeFilter>('all');
  const filteredPitchers = useMemo(
    () => pitchers.filter((pitcher) => matchesAge(pitcher, ageFilter)),
    [pitchers, ageFilter],
  );

  return (
    <Card ariaLabel="ローテーション候補の先発投手">
      <SectionTitle>先発候補</SectionTitle>
      <div className="pitching-card__lead">
        ローテーション外の先発投手です。「昇格」でローテーションの枠と入れ替えます。
      </div>
      {pitchers.length > 0 && (
        <AgePositionFilterBar
          ageFilter={ageFilter}
          onAgeFilterChange={setAgeFilter}
          matchCount={filteredPitchers.length}
          totalCount={pitchers.length}
          ariaLabelPrefix="ローテーション候補"
        />
      )}
      {!pitchers.length ? (
        <EmptyState>ローテーション外の先発投手はいません。</EmptyState>
      ) : !filteredPitchers.length ? (
        <EmptyState>条件に一致するローテーション外の先発投手がいません。</EmptyState>
      ) : (
        <div className="candidate-grid">
          {filteredPitchers.map((pitcher) => {
            const injured = (pitcher.injuryDays ?? 0) > 0;
            return (
              <div key={pitcher.id} className="candidate-card">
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
                    <AvailabilityBadge availability={availabilityFor(pitcher, restDate)} />
                    <PlayerStatusBadges player={pitcher} compact />
                  </div>
                  <div className="pitcher-line__meta">
                    OVR {displayOVR(pitcher)} ・ スタミナ {Math.round(pitcher.p.stam)}
                  </div>
                  <div className="pitcher-line__stats">
                    {starterSeasonText(pitcher, statsSource)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={injured}
                  aria-label={`${pitcher.name}をローテーションへ昇格`}
                  onClick={() => onPromote(pitcher)}
                  className="candidate-card__promote"
                >
                  昇格
                </button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
