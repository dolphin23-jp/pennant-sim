import { Fragment, useMemo, useState } from 'react';

import { SPECIAL_INDEX } from '../../../data';
import {
  SCOUT_VISIT_BALANCE,
  scoutProspectForClub,
  type ClubProspectScoutView,
  type Player,
  type TeamKey,
} from '../../../engine';
import { buildProspectEpithet, describeScoutUncertaintyNote } from '../../../presentation/prose';
import {
  filterProspects,
  scoutedPotentialText,
  scoutVisitBlocker,
  scoutVisitsLeft,
  type OriginFilter,
  type ProspectSort,
} from '../../../state/draftBoard';
import { POSITION_GROUP_LABEL, roleLabel, type PositionGroup } from '../../../state/offseasonView';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl } from '../../ui';
import { ShowMoreRows } from '../../widgets/CompactPlayerRow';
import { DraftNarrativeProfile } from '../../widgets/DraftNarrativeProfile';
import { useMediaQuery, usePaged } from '../../widgets/useMediaQuery';
import { FilterGroup } from '../offseason/FilterGroup';

const SORT_OPTIONS: Array<{ id: ProspectSort; label: string; ariaLabel: string }> = [
  { id: 'overall', label: '推定OVR', ariaLabel: 'スカウト推定OVRの高い順に並べる' },
  { id: 'potential', label: '推定潜在', ariaLabel: 'スカウト推定潜在能力の高い順に並べる' },
  { id: 'age', label: '年齢', ariaLabel: '年齢の若い順に並べる' },
];

const POSITION_FILTERS: PositionGroup[] = ['all', 'pitcher', 'catcher', 'infield', 'outfield'];
const ORIGIN_FILTERS: OriginFilter[] = ['all', '高卒', '大卒', '社会人'];

const formatPotRange = scoutedPotentialText;
const NO_VISITS: Readonly<Record<string, number>> = {};
/** The width at which the draft stacks its columns (draft.css). */
const DRAFT_NARROW_QUERY = '(max-width: 760px)';
/** Cards a narrow screen shows at a time. */
const DRAFT_PAGE_SIZE = 12;

/** 8b スカウト派遣: send the scouts to watch the selected prospect again. Each visit halves
 * the width of the estimates (and brings them closer to the player as he is). */
function ScoutVisitRow({
  player,
  visits,
  onScout,
}: {
  player: Player;
  visits: Readonly<Record<string, number>>;
  onScout(): void;
}) {
  const made = visits[player.id] ?? 0;
  const left = scoutVisitsLeft(visits);
  const blocker = scoutVisitBlocker(visits, player.id);
  return (
    <div className="draft-scout-visit">
      <Button
        onClick={onScout}
        disabled={Boolean(blocker)}
        color="var(--color-surface-muted)"
        ariaLabel={`${player.name}にスカウトを派遣する（今年の残り${left}回）`}
      >
        スカウトを派遣（残り{left}回）
      </Button>
      <span className="draft-scout-visit__note" aria-live="polite">
        {blocker ??
          (made
            ? `派遣${made}回：推定の幅を狭めました。もう${SCOUT_VISIT_BALANCE.perProspect - made}回派遣できます。`
            : `派遣すると、この選手の推定の幅が半分になります（1回のドラフトで${SCOUT_VISIT_BALANCE.perDraft}回、1人に${SCOUT_VISIT_BALANCE.perProspect}回まで）。`)}
        {blocker && made > 0 && ` この選手には${made}回派遣済みです。`}
      </span>
    </div>
  );
}

function ProspectCard({
  player,
  view,
  visits,
  active,
  round,
  onToggle,
}: {
  player: Player;
  view: ClubProspectScoutView;
  /** 8b: how often the user's scouts were sent to watch him this draft. */
  visits: number;
  active: boolean;
  round: number;
  onToggle(): void;
}) {
  const epithet = useMemo(() => buildProspectEpithet(player), [player]);
  const potText = formatPotRange(view);
  return (
    <button
      className="selection-button draft-prospect"
      type="button"
      aria-pressed={active}
      aria-label={`${player.name}、${roleLabel(player)}、${player.age}歳、${player.draftOrigin ?? ''}、推定OVR${view.estimatedOvr}、推定潜在${potText}、確度${view.confidenceTier}${visits ? `、スカウト派遣${visits}回` : ''}を第${round}巡の指名候補に選択`}
      onClick={onToggle}
    >
      <span className="draft-prospect__head">
        <strong className="draft-prospect__name">{player.name}</strong>
        <span className="draft-prospect__ratings">
          <span className="draft-prospect__overall">OVR {view.estimatedOvr}</span>
          <span className="draft-prospect__potential">潜在 {potText}</span>
          <span
            className={`scout-conf-pill scout-conf-pill--${view.confidenceTier.toLowerCase()}`}
            title={view.confidenceLabel}
          >
            確度{view.confidenceTier}
          </span>
          {visits > 0 && (
            <span
              className="draft-prospect__visited"
              title="スカウトを派遣して推定の幅を狭めた選手"
            >
              派遣{visits}
            </span>
          )}
        </span>
      </span>
      <span className="prose-prospect-epithet">《{epithet}》</span>
      <span className="draft-prospect__meta">
        <span>{roleLabel(player)}</span>
        <span>{player.age}歳</span>
        {player.hand?.th && (
          <span>
            {player.hand.th}投{player.hand.bat ? `${player.hand.bat}打` : ''}
          </span>
        )}
        {player.note && <span>{player.note}</span>}
      </span>
      <span className="draft-prospect__abilities" aria-label="スカウト推定能力">
        {view.abilityEstimates.slice(0, 5).map((ab) => (
          <span key={ab.key} className="draft-ability-chip">
            <span className="draft-ability-chip__label">{ab.shortLabel}</span>
            <strong
              className={`draft-ability-chip__grade draft-ability-chip__grade--${ab.grade.toLowerCase()}`}
            >
              {ab.isVelocity ? ab.displayText.replace('前後', '') : ab.grade}
            </strong>
          </span>
        ))}
      </span>
      {player.preProHistory?.highlights[0] && (
        <span className="draft-prospect__highlight">{player.preProHistory.highlights[0].text}</span>
      )}
    </button>
  );
}

/** 候補選手: every prospect left, sorted and filtered by club scouting perception, with full scouted breakdown. */
export function ProspectPanel({
  prospects,
  pool,
  round,
  narrativeYear,
  playerTeam = 'giants',
  scoutingPower = 68,
  selectedId,
  onSelect,
  onPick,
  onDetail,
  accent,
  scoutVisits = NO_VISITS,
  onScout,
}: {
  prospects: Player[];
  /** The whole class as it was before the first pick, for the scouting profile. */
  pool: readonly Player[];
  round: number;
  narrativeYear?: number;
  playerTeam?: TeamKey;
  scoutingPower?: number;
  selectedId: string | null;
  onSelect(playerId: string | null): void;
  onPick(): void;
  onDetail(player: Player): void;
  accent: string;
  /** 8b スカウト派遣: visits made this draft, per prospect. */
  scoutVisits?: Readonly<Record<string, number>>;
  /** Sends the scouts to watch a prospect again (absent: the button is not shown). */
  onScout?(playerId: string): void;
}) {
  const [sort, setSort] = useState<ProspectSort>('overall');
  const [position, setPosition] = useState<PositionGroup>('all');
  const [origin, setOrigin] = useState<OriginFilter>('all');
  const year = narrativeYear ?? 2026;

  const scoutViews = useMemo(() => {
    const map = new Map<string, ClubProspectScoutView>();
    for (const p of prospects) {
      map.set(
        p.id,
        scoutProspectForClub(p, playerTeam, scoutingPower, year, undefined, scoutVisits[p.id] ?? 0),
      );
    }
    return map;
  }, [prospects, playerTeam, scoutingPower, year, scoutVisits]);

  const shown = useMemo(() => {
    const filtered = filterProspects(prospects, position, origin);
    return [...filtered].sort((a, b) => {
      const va = scoutViews.get(a.id)!;
      const vb = scoutViews.get(b.id)!;
      if (sort === 'age') {
        return a.age - b.age || vb.estimatedPotOvr - va.estimatedPotOvr;
      }
      if (sort === 'potential') {
        return vb.estimatedPotOvr - va.estimatedPotOvr || vb.estimatedOvr - va.estimatedOvr;
      }
      return vb.estimatedOvr - va.estimatedOvr || vb.estimatedPotOvr - va.estimatedPotOvr;
    });
  }, [prospects, position, origin, sort, scoutViews]);

  const selected = prospects.find((player) => player.id === selectedId) ?? null;
  const selectedView = selected ? (scoutViews.get(selected.id) ?? null) : null;
  const origins = ORIGIN_FILTERS.filter(
    (id) => id === 'all' || prospects.some((player) => player.draftOrigin === id),
  );

  // 8c: on a narrow screen the list is part of the page (no scroll box inside the page), so it
  // shows a page of cards at a time, and the scouting sheet opens under the card tapped.
  const narrow = useMediaQuery(DRAFT_NARROW_QUERY);
  const paged = usePaged(shown, `${round}:${position}:${origin}:${sort}`, DRAFT_PAGE_SIZE);
  const listed = narrow ? paged.shown : shown;

  const scoutSheet =
    selected && selectedView ? (
      <div className="draft-scout-detail-sheet" aria-label={`${selected.name}のスカウト能力調査票`}>
        <div className="draft-scout-detail-sheet__head">
          <div>
            <strong>スカウト個別能力調査票：{selected.name}</strong>
            <span className="draft-scout-detail-sheet__sub">
              推定OVR {selectedView.ovrRange[0]}〜{selectedView.ovrRange[1]}（中心{' '}
              {selectedView.estimatedOvr}） ／ 将来潜在 {formatPotRange(selectedView)}
            </span>
          </div>
          <span
            className={`scout-conf-pill scout-conf-pill--${selectedView.confidenceTier.toLowerCase()}`}
          >
            {selectedView.confidenceLabel}
          </span>
        </div>
        <div className="draft-scout-ability-grid">
          {selectedView.abilityEstimates.map((item) => (
            <div key={item.key} className="draft-scout-ability-cell">
              <span className="draft-scout-ability-cell__label">{item.label}</span>
              <strong
                className={`draft-ability-chip__grade draft-ability-chip__grade--${item.grade.toLowerCase()}`}
              >
                {item.displayText}
              </strong>
            </div>
          ))}
        </div>
        {selected.isP && (selected.p.pitches?.length ?? 0) > 0 && (
          <div className="draft-scout-pitches">
            <span>確認球種：</span>
            {(selected.p.pitches ?? []).map((pt) => (
              <span key={pt.type} className="draft-pitch-tag">
                {pt.type}
              </span>
            ))}
          </div>
        )}
        {(selected.specials?.length ?? 0) > 0 && (
          <div className="draft-scout-specials">
            <span>注目特徴：</span>
            {(selected.specials ?? []).map((sp) => {
              const def = SPECIAL_INDEX[sp.id] ?? sp;
              return (
                <span key={sp.id} className="special-badge">
                  {def.n}
                </span>
              );
            })}
          </div>
        )}
        <p className="prose-scout-uncertainty">
          {describeScoutUncertaintyNote(selectedView, selected)}
        </p>
        {onScout && (
          <ScoutVisitRow
            player={selected}
            visits={scoutVisits}
            onScout={() => onScout(selected.id)}
          />
        )}
      </div>
    ) : null;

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
        <div role="group" aria-label={`ドラフト第${round}巡候補`} className="draft-prospects">
          {listed.map((player) => (
            <Fragment key={player.id}>
              <ProspectCard
                player={player}
                view={scoutViews.get(player.id)!}
                visits={scoutVisits[player.id] ?? 0}
                active={player.id === selectedId}
                round={round}
                onToggle={() => onSelect(player.id === selectedId ? null : player.id)}
              />
              {narrow && player.id === selectedId && scoutSheet}
            </Fragment>
          ))}
        </div>
      )}
      {narrow && shown.length > 0 && (
        <ShowMoreRows
          remaining={paged.remaining}
          onMore={paged.showMore}
          pageSize={DRAFT_PAGE_SIZE}
        />
      )}

      {!narrow && scoutSheet}

      {selected && narrativeYear != null && (
        <DraftNarrativeProfile
          player={selected}
          prospects={pool}
          year={narrativeYear}
          scouting={selectedView}
        />
      )}
      <div className="draft-pick-bar" role="region" aria-label="指名の操作">
        <div className="draft-pick-bar__selection" aria-live="polite">
          {selected && selectedView ? (
            <>
              <span className="draft-pick-bar__label">選択中</span>
              <strong className="draft-pick-bar__name">{selected.name}</strong>
              <span className="draft-pick-bar__meta">
                {[selected.draftOrigin, roleLabel(selected), `${selected.age}歳`]
                  .filter(Boolean)
                  .join('・')}
                ・推定OVR {selectedView.estimatedOvr}・潜在 {formatPotRange(selectedView)}（ 確度
                {selectedView.confidenceTier}）
              </span>
            </>
          ) : (
            <span className="draft-pick-bar__hint">
              候補を選ぶと、個別能力調査票の確認と指名ができます。
            </span>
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
