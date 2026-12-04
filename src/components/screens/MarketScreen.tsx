import { useCallback, useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import {
  describeMarketCandidatePitch,
  describeMarketOverview,
  type ClubProspectScoutView,
  type Player,
  type TeamKey,
  type Teams,
} from '../../engine';
import {
  askText,
  filterByPosition,
  uiPlayerOverall,
  positionGroupOf,
  POSITION_GROUP_LABEL,
  previewSigning,
  roleLabel,
  roomText,
  sortMarket,
  type MarketSort,
  type PositionGroup,
  type SigningPreview,
} from '../../state/offseasonView';
import { useSettings } from '../../state/settings';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl } from '../ui';
import { PlayerStatusBadges } from '../widgets/PlayerStatusBadges';
import { BudgetSummary, type Finances } from './offseason/BudgetSummary';
import { FilterGroup } from './offseason/FilterGroup';
import { ForeignRosterPanel } from './offseason/ForeignRosterPanel';
import { SigningConfirmDialog } from './offseason/SigningConfirmDialog';

/** Whether signing him hands his former club a 人的補償 (another club's A/B rank). */
const owesCompensation = (player: Player, playerTeam: TeamKey) =>
  player.faFrom != null &&
  player.faFrom !== playerTeam &&
  (player.faRank === 'A' || player.faRank === 'B');

/** The scouts' estimate for a player the club has not seen play in Japan. */
type ScoutingOf = (player: Player) => ClubProspectScoutView | null;

/** 「OVR 72」, or 「推定 68〜76」 for a scouted player. */
function overallText(player: Player, view: ClubProspectScoutView | null): string {
  return view ? `推定 ${view.ovrRange[0]}〜${view.ovrRange[1]}` : `OVR ${uiPlayerOverall(player)}`;
}

function MarketCard({
  player,
  playerTeam,
  active,
  blocked,
  view,
  onToggle,
}: {
  player: Player;
  playerTeam: TeamKey;
  active: boolean;
  blocked: string | null;
  view: ClubProspectScoutView | null;
  onToggle(): void;
}) {
  const overall = view ? `${view.ovrRange[0]}〜${view.ovrRange[1]}` : uiPlayerOverall(player);
  const former = player.faFrom ? TINFO[player.faFrom] : null;
  const ownPlayer = player.faFrom != null && player.faFrom === playerTeam;
  const terms = askText(player);
  return (
    <button
      className="selection-button market-card"
      type="button"
      role="option"
      aria-selected={active}
      aria-pressed={active}
      aria-label={`${player.name}、${roleLabel(player)}、${player.age}歳、${overallText(player, view)}、${terms}${blocked ? `、${blocked}` : ''}を選択`}
      onClick={onToggle}
    >
      <span className="market-card__head">
        <span className="market-card__name">{player.name}</span>
        <span
          className={`market-card__ovr${view ? ' market-card__ovr--scouted' : ''}`}
          title={
            view ? `スカウトの推定（${view.confidenceLabel}）。日本への適応は未知数` : undefined
          }
        >
          {overall}
        </span>
      </span>
      <span className="market-card__meta">
        <span className="market-card__meta-item">{roleLabel(player)}</span>
        <span className="market-card__meta-item">{player.age}歳</span>
        {player.note && <span className="market-card__meta-item">{player.note}</span>}
      </span>
      <span className="market-card__foot">
        <span className="market-card__from">
          {former && (
            <span>
              <span
                className="market-card__club"
                style={{ '--team-color': former.c } as CSSProperties}
              >
                {former.ab}
              </span>
              {ownPlayer ? '（自球団）から宣言' : 'から宣言'}
            </span>
          )}
          {owesCompensation(player, playerTeam) && (
            <span className="market-card__tag">人的補償あり</span>
          )}
        </span>
        <span className={`market-card__ask${blocked ? ' market-card__ask--blocked' : ''}`}>
          {terms}
        </span>
      </span>
      <PlayerStatusBadges player={player} compact />
    </button>
  );
}

/** The selected player and his price, with the step's actions; sticks to the bottom of the
 * screen so the decision never sits a long list away from the choice. */
function MarketActionBar({
  kind,
  title,
  selected,
  preview,
  finances,
  blockedReason,
  playerTeam,
  nextLabel,
  accent,
  onNext,
  onDetail,
  onSign,
  view,
}: {
  kind: 'fa' | 'foreign';
  title: string;
  selected: Player | null;
  view: ClubProspectScoutView | null;
  preview: SigningPreview | null;
  finances: Finances;
  blockedReason: string | null;
  playerTeam: TeamKey;
  nextLabel: string;
  accent: string;
  onNext(): void;
  onDetail(player: Player): void;
  onSign(player: Player): void;
}) {
  const resign = selected?.faFrom != null && selected.faFrom === playerTeam;
  const lost = preview?.compensation;
  const pitch = selected
    ? describeMarketCandidatePitch(kind, selected, playerTeam, view ? view.estimatedOvr : undefined)
    : null;
  return (
    <div className="market-bar" role="region" aria-label={`${title}の操作`}>
      <div className="market-bar__selection" aria-live="polite">
        {selected ? (
          <>
            <span className="market-bar__name">
              {selected.name}
              <span className="market-bar__role">
                （{roleLabel(selected)}・{overallText(selected, view)}）
              </span>
            </span>
            <span className="market-bar__terms">{askText(selected)}</span>
            {preview && (
              <span className="market-bar__after">
                獲得後 {roomText(finances.budget - preview.payroll)}
                {lost && `（人的補償で${lost.player.name}が移籍）`}
              </span>
            )}
            {view && (
              <span className="market-bar__scouted">
                スカウト評価 {view.confidenceLabel}・日本への適応は来日後に分かります
              </span>
            )}
            {pitch && <p className="prose-market-pitch">{pitch}</p>}
          </>
        ) : (
          <span className="market-bar__hint">候補を選ぶと、ここで条件を確認して獲得できます。</span>
        )}
      </div>
      <div className="market-bar__actions">
        <Button onClick={onNext} color="var(--color-surface-muted)">
          {nextLabel}
        </Button>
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
          onClick={() => selected && onSign(selected)}
          disabled={!selected || blockedReason != null}
          color={accent}
          ariaLabel={blockedReason ?? (selected ? `${selected.name}を獲得` : '選手を選択して獲得')}
        >
          {blockedReason ?? (!selected ? '選手を選択' : resign ? '再契約する' : '獲得する')}
        </Button>
      </div>
    </div>
  );
}

const SORT_OPTIONS: Array<{ id: MarketSort; label: string; ariaLabel: string }> = [
  { id: 'ovr', label: 'OVR順', ariaLabel: 'OVRの高い順に並べる' },
  { id: 'salary', label: '年俸順', ariaLabel: '年俸の高い順に並べる' },
  { id: 'age', label: '年齢順', ariaLabel: '年齢の若い順に並べる' },
];

export function MarketScreen({
  kind,
  title,
  subtitle,
  players,
  teams,
  accent,
  onSign,
  onNext,
  nextLabel = 'スキップして次へ',
  signDisabled = false,
  signDisabledReason,
  playerTeam,
  finances,
  foreignRoster,
  signed = [],
  unavailableReason,
  onSelectPlayer,
  ownForeign,
  scouting,
}: {
  kind: 'fa' | 'foreign';
  title: string;
  subtitle: string;
  players: Player[];
  /** The offseason's rosters, to preview a signing (payroll, 人的補償). */
  teams: Teams;
  accent: string;
  onSign(player: Player): void;
  onNext(): void;
  nextLabel?: string;
  signDisabled?: boolean;
  signDisabledReason?: string;
  playerTeam: TeamKey;
  finances: Finances;
  foreignRoster?: { count: number; limit: number };
  /** Players signed in this step so far. */
  signed?: Player[];
  /** Why this particular player cannot be signed (e.g. the budget), or null. */
  unavailableReason?(player: Player): string | null;
  onSelectPlayer(player: Player): void;
  /** The club's own foreign players, with 自由契約 to make room (the foreign step). */
  ownForeign?: { players: Player[]; onRelease(player: Player): void };
  /** The scouts' estimate for each player the club can only estimate (new foreign
   * players): shown, and sorted by, in place of the true OVR. */
  scouting?: ScoutingOf;
}) {
  const { skipConfirmations } = useSettings();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<MarketSort>('ovr');
  const [group, setGroup] = useState<PositionGroup>('all');
  const [confirming, setConfirming] = useState<Player | null>(null);
  const cancelConfirm = useCallback(() => setConfirming(null), []);
  const selected = players.find((player) => player.id === selectedId) ?? null;
  const preview = useMemo(
    () => (selected ? previewSigning(teams, playerTeam, selected) : null),
    [teams, playerTeam, selected],
  );
  const overview = useMemo(
    () =>
      describeMarketOverview(
        kind,
        players,
        players.length,
        scouting
          ? (player) => scouting(player)?.estimatedOvr ?? uiPlayerOverall(player)
          : undefined,
      ),
    [kind, players, scouting],
  );
  const selectedView = selected ? (scouting?.(selected) ?? null) : null;
  const selectedBlocked = selected ? (unavailableReason?.(selected) ?? null) : null;
  const blockedReason = signDisabled ? (signDisabledReason ?? '獲得上限です') : selectedBlocked;
  const groups = (['all', 'pitcher', 'catcher', 'infield', 'outfield'] as const).filter(
    (id) => id === 'all' || players.some((player) => positionGroupOf(player) === id),
  );
  const shown = sortMarket(
    filterByPosition(players, groups.includes(group) ? group : 'all'),
    sort,
    scouting ? (player) => scouting(player)?.estimatedOvr ?? uiPlayerOverall(player) : undefined,
  );

  const sign = (player: Player) => {
    onSign(player);
    setSelectedId(null);
    setConfirming(null);
  };
  const requestSign = (player: Player) => {
    if (owesCompensation(player, playerTeam) && !skipConfirmations) setConfirming(player);
    else sign(player);
  };

  return (
    <section
      aria-label={title}
      className={`market market--${kind}`}
      style={{ '--market-accent': accent } as CSSProperties}
    >
      <Card ariaLabel={title}>
        <div className="market__hero">
          <p className="market__eyebrow">
            {kind === 'foreign' ? 'INTERNATIONAL SCOUTING' : 'FREE AGENT MARKET'}
          </p>
          <SectionTitle>{title}</SectionTitle>
          <p className="market__subtitle">{subtitle}</p>
        </div>
        <div className="prose-market-overview" aria-label="市場総括レポート">
          <span className="prose-market-overview__badge">{overview.badge}</span>
          <p className="prose-market-overview__text">{overview.summary}</p>
        </div>
        <BudgetSummary
          finances={finances}
          foreignRoster={foreignRoster}
          done={{ label: '獲得済み', names: signed.map((player) => player.name) }}
        />
        {ownForeign && foreignRoster && (
          <ForeignRosterPanel
            players={ownForeign.players}
            limit={foreignRoster.limit}
            finances={finances}
            onRelease={ownForeign.onRelease}
            onSelectPlayer={onSelectPlayer}
          />
        )}
        {!players.length ? (
          <EmptyState>候補選手はいません。</EmptyState>
        ) : (
          <>
            <div className="market__controls">
              <FilterGroup label="並び替え">
                <SegmentedControl<MarketSort>
                  ariaLabel="並び順"
                  options={SORT_OPTIONS}
                  value={sort}
                  onChange={setSort}
                />
              </FilterGroup>
              {groups.length > 2 && (
                <FilterGroup label="守備">
                  <SegmentedControl<PositionGroup>
                    ariaLabel="ポジションで絞り込む"
                    options={groups.map((id) => ({
                      id,
                      label: `${POSITION_GROUP_LABEL[id]} ${filterByPosition(players, id).length}`,
                      ariaLabel: `${POSITION_GROUP_LABEL[id]}を表示`,
                    }))}
                    value={groups.includes(group) ? group : 'all'}
                    onChange={setGroup}
                  />
                </FilterGroup>
              )}
            </div>
            <div
              role="listbox"
              aria-label={`${title}の候補選手`}
              className="fill-grid fill-grid--compact market__list"
            >
              {shown.map((player) => (
                <MarketCard
                  key={player.id}
                  player={player}
                  playerTeam={playerTeam}
                  active={player.id === selectedId}
                  blocked={unavailableReason?.(player) ?? null}
                  view={scouting?.(player) ?? null}
                  onToggle={() => setSelectedId(player.id === selectedId ? null : player.id)}
                />
              ))}
            </div>
          </>
        )}
        <MarketActionBar
          kind={kind}
          title={title}
          selected={selected}
          preview={preview}
          finances={finances}
          blockedReason={blockedReason}
          playerTeam={playerTeam}
          nextLabel={nextLabel}
          accent={accent}
          onNext={onNext}
          onDetail={onSelectPlayer}
          onSign={requestSign}
          view={selectedView}
        />
      </Card>
      {confirming && preview && confirming.id === selected?.id && (
        <SigningConfirmDialog
          player={confirming}
          preview={preview}
          budget={finances.budget}
          onConfirm={() => sign(confirming)}
          onCancel={cancelConfirm}
        />
      )}
    </section>
  );
}
