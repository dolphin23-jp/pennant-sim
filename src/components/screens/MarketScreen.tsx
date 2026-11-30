import { useCallback, useMemo, useState, type CSSProperties } from 'react';

import { TINFO } from '../../data';
import { formatManYen } from '../../engine';
import type { Player, TeamKey, Teams } from '../../engine';
import {
  askText,
  filterByPosition,
  playerOverall,
  positionGroupOf,
  POSITION_GROUP_LABEL,
  previewSigning,
  roleLabel,
  sortMarket,
  type MarketSort,
  type PositionGroup,
  type SigningPreview,
} from '../../state/offseasonView';
import { useSettings } from '../../state/settings';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl } from '../ui';
import { PlayerStatusBadges } from '../widgets/PlayerStatusBadges';
import { FilterGroup } from './offseason/FilterGroup';
import { SigningConfirmDialog } from './offseason/SigningConfirmDialog';

interface Finances {
  payroll: number;
  budget: number;
}

const roomText = (room: number) =>
  room >= 0 ? `余力 ${formatManYen(room)}` : `予算超過 ${formatManYen(-room)}`;

/** Payroll against budget, the foreign-player list, and this step's signings. */
function BudgetSummary({
  finances,
  foreignRoster,
  signed,
}: {
  finances: Finances;
  foreignRoster?: { count: number; limit: number };
  signed: Player[];
}) {
  const room = finances.budget - finances.payroll;
  return (
    <div aria-label="球団予算" className="market-budget">
      <span>予算 {formatManYen(finances.budget)}</span>
      <span>年俸総額 {formatManYen(finances.payroll)}</span>
      <strong className={room >= 0 ? 'market-budget__room' : 'market-budget__room--over'}>
        {roomText(room)}
      </strong>
      {foreignRoster && (
        <span>
          外国人登録 {foreignRoster.count}/{foreignRoster.limit}人
        </span>
      )}
      {signed.length > 0 && (
        <span className="market-budget__signed">
          獲得済み：{signed.map((player) => player.name).join('、')}
        </span>
      )}
    </div>
  );
}

/** Whether signing him hands his former club a 人的補償 (another club's A/B rank). */
const owesCompensation = (player: Player, playerTeam: TeamKey) =>
  player.faFrom != null &&
  player.faFrom !== playerTeam &&
  (player.faRank === 'A' || player.faRank === 'B');

function MarketCard({
  player,
  playerTeam,
  active,
  blocked,
  onToggle,
}: {
  player: Player;
  playerTeam: TeamKey;
  active: boolean;
  blocked: string | null;
  onToggle(): void;
}) {
  const overall = playerOverall(player);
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
      aria-label={`${player.name}、${roleLabel(player)}、${player.age}歳、OVR ${overall}、${terms}${blocked ? `、${blocked}` : ''}を選択`}
      onClick={onToggle}
    >
      <span className="market-card__head">
        <span className="market-card__name">{player.name}</span>
        <span className="market-card__ovr">{overall}</span>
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
}: {
  title: string;
  selected: Player | null;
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
  return (
    <div className="market-bar" role="region" aria-label={`${title}の操作`}>
      <div className="market-bar__selection" aria-live="polite">
        {selected ? (
          <>
            <span className="market-bar__name">
              {selected.name}
              <span className="market-bar__role">
                （{roleLabel(selected)}・OVR {playerOverall(selected)}）
              </span>
            </span>
            <span className="market-bar__terms">{askText(selected)}</span>
            {preview && (
              <span className="market-bar__after">
                獲得後 {roomText(finances.budget - preview.payroll)}
                {lost && `（人的補償で${lost.player.name}が移籍）`}
              </span>
            )}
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
  const selectedBlocked = selected ? (unavailableReason?.(selected) ?? null) : null;
  const blockedReason = signDisabled ? (signDisabledReason ?? '獲得上限です') : selectedBlocked;
  const groups = (['all', 'pitcher', 'catcher', 'infield', 'outfield'] as const).filter(
    (id) => id === 'all' || players.some((player) => positionGroupOf(player) === id),
  );
  const shown = sortMarket(filterByPosition(players, groups.includes(group) ? group : 'all'), sort);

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
        <SectionTitle>{title}</SectionTitle>
        <p className="market__subtitle">{subtitle}</p>
        <BudgetSummary finances={finances} foreignRoster={foreignRoster} signed={signed} />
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
                  onToggle={() => setSelectedId(player.id === selectedId ? null : player.id)}
                />
              ))}
            </div>
          </>
        )}
        <MarketActionBar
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
