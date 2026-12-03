import { useMemo, useState } from 'react';

import { buildProspectEpithet, type Player } from '../../../engine';
import {
  filterProspects,
  potentialOverall,
  sortProspects,
  type OriginFilter,
  type ProspectSort,
} from '../../../state/draftBoard';
import {
  playerOverall,
  POSITION_GROUP_LABEL,
  roleLabel,
  type PositionGroup,
} from '../../../state/offseasonView';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl } from '../../ui';
import { DraftNarrativeProfile } from '../../widgets/DraftNarrativeProfile';
import { FilterGroup } from '../offseason/FilterGroup';

const SORT_OPTIONS: Array<{ id: ProspectSort; label: string; ariaLabel: string }> = [
  { id: 'overall', label: '総合', ariaLabel: '総合力の高い順に並べる' },
  { id: 'potential', label: '潜在', ariaLabel: '潜在能力の高い順に並べる' },
  { id: 'age', label: '年齢', ariaLabel: '年齢の若い順に並べる' },
];

const POSITION_FILTERS: PositionGroup[] = ['all', 'pitcher', 'catcher', 'infield', 'outfield'];
const ORIGIN_FILTERS: OriginFilter[] = ['all', '高卒', '大卒', '社会人'];

function ProspectCard({
  player,
  active,
  round,
  onToggle,
}: {
  player: Player;
  active: boolean;
  round: number;
  onToggle(): void;
}) {
  const overall = playerOverall(player);
  const potential = potentialOverall(player);
  const epithet = useMemo(() => buildProspectEpithet(player), [player]);
  return (
    <button
      className="selection-button draft-prospect"
      type="button"
      role="option"
      aria-selected={active}
      aria-pressed={active}
      aria-label={`${player.name}、${roleLabel(player)}、${player.age}歳、${player.draftOrigin ?? ''}、総合${overall}、潜在${potential}を第${round}巡の指名候補に選択`}
      onClick={onToggle}
    >
      <span className="draft-prospect__head">
        <strong className="draft-prospect__name">{player.name}</strong>
        <span className="draft-prospect__ratings">
          <span className="draft-prospect__overall">{overall}</span>
          <span className="draft-prospect__potential">潜在 {potential}</span>
        </span>
      </span>
      <span className="prose-prospect-epithet">《{epithet}》</span>
      <span className="draft-prospect__meta">
        <span>{roleLabel(player)}</span>
        <span>{player.age}歳</span>
        {player.note && <span>{player.note}</span>}
      </span>
      {player.preProHistory?.highlights[0] && (
        <span className="draft-prospect__highlight">{player.preProHistory.highlights[0].text}</span>
      )}
    </button>
  );
}

/** 候補選手: every prospect left, sorted and filtered, with the pick bar under the list. */
export function ProspectPanel({
  prospects,
  pool,
  round,
  narrativeYear,
  selectedId,
  onSelect,
  onPick,
  onDetail,
  accent,
}: {
  prospects: Player[];
  /** The whole class as it was before the first pick, for the scouting profile. */
  pool: readonly Player[];
  round: number;
  narrativeYear?: number;
  selectedId: string | null;
  onSelect(playerId: string | null): void;
  onPick(): void;
  onDetail(player: Player): void;
  accent: string;
}) {
  const [sort, setSort] = useState<ProspectSort>('overall');
  const [position, setPosition] = useState<PositionGroup>('all');
  const [origin, setOrigin] = useState<OriginFilter>('all');
  const shown = useMemo(
    () => sortProspects(filterProspects(prospects, position, origin), sort),
    [prospects, position, origin, sort],
  );
  const selected = prospects.find((player) => player.id === selectedId) ?? null;
  const origins = ORIGIN_FILTERS.filter(
    (id) => id === 'all' || prospects.some((player) => player.draftOrigin === id),
  );

  return (
    <Card ariaLabel="ドラフト候補選手" className="draft-prospects-card">
      <SectionTitle>
        候補選手（{shown.length}
        {shown.length !== prospects.length ? `／${prospects.length}` : ''}人）
      </SectionTitle>
      <div className="draft-controls">
        <FilterGroup label="並び替え">
          <SegmentedControl<ProspectSort>
            ariaLabel="並び順"
            options={SORT_OPTIONS}
            value={sort}
            onChange={setSort}
          />
        </FilterGroup>
        <FilterGroup label="守備">
          <SegmentedControl<PositionGroup>
            ariaLabel="ポジションで絞り込む"
            options={POSITION_FILTERS.map((id) => ({
              id,
              label: POSITION_GROUP_LABEL[id],
              ariaLabel: `${POSITION_GROUP_LABEL[id]}を表示`,
            }))}
            value={position}
            onChange={setPosition}
          />
        </FilterGroup>
        {origins.length > 2 && (
          <FilterGroup label="経歴">
            <SegmentedControl<OriginFilter>
              ariaLabel="経歴で絞り込む"
              options={origins.map((id) => ({
                id,
                label: id === 'all' ? 'すべて' : id,
                ariaLabel: id === 'all' ? 'すべての経歴を表示' : `${id}を表示`,
              }))}
              value={origin}
              onChange={setOrigin}
            />
          </FilterGroup>
        )}
      </div>
      {!prospects.length ? (
        <EmptyState>候補選手がいません。</EmptyState>
      ) : !shown.length ? (
        <EmptyState>条件に合う候補はいません。</EmptyState>
      ) : (
        <div role="listbox" aria-label={`ドラフト第${round}巡候補`} className="draft-prospects">
          {shown.map((player) => (
            <ProspectCard
              key={player.id}
              player={player}
              active={player.id === selectedId}
              round={round}
              onToggle={() => onSelect(player.id === selectedId ? null : player.id)}
            />
          ))}
        </div>
      )}
      {selected && narrativeYear != null && (
        <DraftNarrativeProfile player={selected} prospects={pool} year={narrativeYear} />
      )}
      <div className="draft-pick-bar" role="region" aria-label="指名の操作">
        <div className="draft-pick-bar__selection" aria-live="polite">
          {selected ? (
            <>
              <span className="draft-pick-bar__label">選択中</span>
              <strong className="draft-pick-bar__name">{selected.name}</strong>
              <span className="draft-pick-bar__meta">
                {[selected.draftOrigin, roleLabel(selected), `${selected.age}歳`]
                  .filter(Boolean)
                  .join('・')}
                ・総合{playerOverall(selected)}・潜在{potentialOverall(selected)}
              </span>
            </>
          ) : (
            <span className="draft-pick-bar__hint">候補を選ぶと、ここから指名できます。</span>
          )}
        </div>
        <div className="draft-pick-bar__actions">
          {selected && (
            <Button
              onClick={() => onDetail(selected)}
              color="var(--color-surface-muted)"
              ariaLabel={`${selected.name}の詳細を表示`}
            >
              詳細
            </Button>
          )}
          <Button
            onClick={onPick}
            disabled={!selected}
            color={accent}
            ariaLabel={selected ? `${selected.name}を第${round}巡で指名` : '指名する選手を選択'}
          >
            {selected ? `第${round}巡で指名` : '候補を選んでください'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
