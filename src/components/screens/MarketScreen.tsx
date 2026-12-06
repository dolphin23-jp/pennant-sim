import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react';

import { TINFO } from '../../data';
import {
  askYearsOf,
  canAffordSalary,
  formatManYen,
  offerAt,
  offerShares,
  offerYearRange,
  withOffer,
  type ClubProspectScoutView,
  type NegotiationOutlook,
  type Player,
  type SigningOffer,
  type TeamKey,
  type Teams,
  owesCompensation,
} from '../../engine';
import { describeMarketCandidatePitch, describeMarketOverview } from '../../presentation/prose';
import {
  askText,
  chanceText,
  filterByPosition,
  offerStepLimits,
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
  type StepLimits,
} from '../../state/offseasonView';
import { useSettings } from '../../state/settings';
import { Button, Card, EmptyState, SectionTitle, SegmentedControl } from '../ui';
import { PlayerStatusBadges } from '../widgets/PlayerStatusBadges';
import { BudgetSummary, type BudgetAdvanceControl, type Finances } from './offseason/BudgetSummary';
import { FilterGroup } from './offseason/FilterGroup';
import { ForeignRosterPanel } from './offseason/ForeignRosterPanel';
import type { ForeignRecall } from './offseason/ForeignRecallList';
import { SigningConfirmDialog } from './offseason/SigningConfirmDialog';

/** The scouts' estimate for a player the club has not seen play in Japan. */
type ScoutingOf = (player: Player) => ClubProspectScoutView | null;

function Stepper({
  label,
  value,
  canDown,
  canUp,
  limits,
  onDown,
  onUp,
}: {
  label: string;
  value: string;
  canDown: boolean;
  canUp: boolean;
  /** 8b: why − / ＋ cannot be pressed, shown beside the stepper. */
  limits?: StepLimits;
  onDown(): void;
  onUp(): void;
}) {
  const reason = [!canUp ? limits?.up : null, !canDown ? limits?.down : null]
    .filter((text): text is string => Boolean(text))
    .join(' ');
  return (
    <span className="market-offer__stepper">
      <span className="market-offer__label">{label}</span>
      <button
        type="button"
        className="market-offer__step"
        onClick={onDown}
        disabled={!canDown}
        aria-label={`${label}を下げる`}
        title={!canDown ? (limits?.down ?? undefined) : undefined}
      >
        −
      </button>
      <strong className="market-offer__value" aria-live="polite">
        {value}
      </strong>
      <button
        type="button"
        className="market-offer__step"
        onClick={onUp}
        disabled={!canUp}
        aria-label={`${label}を上げる`}
        title={!canUp ? (limits?.up ?? undefined) : undefined}
      >
        ＋
      </button>
      {reason && <span className="market-offer__limit">{reason}</span>}
    </span>
  );
}

/** What the user offers, which clubs bid against it, and the chance the player takes it.
 * The player answers once: an offer turned down is not made again this winter. */
function OfferControls({
  offer,
  share,
  shares,
  years,
  yearRange,
  askYears,
  foreign,
  outlook,
  onShare,
  onYears,
}: {
  offer: SigningOffer;
  share: number;
  /** The shares of the ask the club can afford. */
  shares: number[];
  years: number;
  yearRange: { minimum: number; maximum: number };
  askYears: number;
  foreign: boolean;
  outlook: NegotiationOutlook | null;
  onShare(share: number): void;
  onYears(years: number): void;
}) {
  const index = shares.indexOf(share);
  const limits = offerStepLimits({
    share,
    affordable: shares,
    years,
    yearRange,
    askYears,
    foreign,
  });
  return (
    <div className="market-offer" role="group" aria-label="提示条件">
      <Stepper
        label="提示額"
        value={`${formatManYen(offer.salary)}（要求の${Math.round(share * 100)}%）`}
        canDown={index > 0}
        canUp={index >= 0 && index < shares.length - 1}
        limits={limits.salary}
        onDown={() => onShare(shares[index - 1]!)}
        onUp={() => onShare(shares[index + 1]!)}
      />
      <Stepper
        label="年数"
        value={`${years}年`}
        canDown={years > yearRange.minimum}
        canUp={years < yearRange.maximum}
        limits={limits.years}
        onDown={() => onYears(years - 1)}
        onUp={() => onYears(years + 1)}
      />
      {outlook && (
        <span className="market-offer__outlook">
          {outlook.rivals.length
            ? `競合：${outlook.rivals.map((rival) => TINFO[rival.teamKey].press).join('・')}`
            : '競合なし'}
          <span className="market-offer__chance">
            獲得の見込み <strong>{chanceText(outlook.chance)}</strong>
          </span>
        </span>
      )}
      {outlook && (
        <p className="market-offer__note">
          見込みは、この条件で選手がこちらを選ぶ確率で、判定もこの数字で行います。選手の気持ちはこの冬のあいだ変わらないため、同じ条件なら何度申し込んでも結果は同じです。条件を良くすると見込みが上がります。
        </p>
      )}
    </div>
  );
}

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
  offerControls,
}: {
  kind: 'fa' | 'foreign';
  title: string;
  selected: Player | null;
  view: ClubProspectScoutView | null;
  /** The offer being made for the selected player (none while it cannot be signed). */
  offerControls: ReactNode;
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
            <span className="market-bar__terms">要求 {askText(selected)}</span>
            {preview && (
              <span className="market-bar__after">
                獲得後 {roomText(finances.budget - preview.payroll)}
                {lost && `（人的補償で${lost.player.name}が移籍）`}
                {!lost && preview.cash > 0 && `（金銭補償 ${formatManYen(preview.cash)}）`}
              </span>
            )}
            {view && (
              <span className="market-bar__scouted">
                スカウト評価 {view.confidenceLabel}・日本への適応は来日後に分かります
              </span>
            )}
            {offerControls}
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
          ariaLabel={
            blockedReason ?? (selected ? `${selected.name}に条件を提示` : '選手を選択して獲得')
          }
        >
          {blockedReason ?? (!selected ? '選手を選択' : resign ? '再契約を提示' : '条件を提示')}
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
  negotiate,
  onNext,
  nextLabel = '次へ',
  signDisabled = false,
  signDisabledReason,
  playerTeam,
  finances,
  budgetAdvance,
  foreignRoster,
  signed = [],
  unavailableReason,
  onSelectPlayer,
  ownForeign,
  scouting,
  protectedIds,
  panel,
}: {
  kind: 'fa' | 'foreign';
  title: string;
  subtitle: string;
  players: Player[];
  /** The offseason's rosters, to preview a signing (payroll, 人的補償). */
  teams: Teams;
  accent: string;
  /** Make the offer: the player answers at once. */
  onSign(player: Player, offer: SigningOffer): void;
  /** Who else bids for the player, and the chance the offer is taken. */
  negotiate?(player: Player, offer: SigningOffer): NegotiationOutlook;
  onNext(): void;
  nextLabel?: string;
  signDisabled?: boolean;
  signDisabledReason?: string;
  playerTeam: TeamKey;
  finances: Finances;
  /** 8b: the 前借り from next winter's budget. */
  budgetAdvance?: BudgetAdvanceControl;
  foreignRoster?: { count: number; limit: number };
  /** Players signed in this step so far. */
  signed?: Player[];
  /** Why this particular player cannot be signed (e.g. the budget), or null. */
  unavailableReason?(player: Player): string | null;
  onSelectPlayer(player: Player): void;
  /** The club's own foreign players, with 自由契約 to make room (the foreign step), and
   * (8b) those let go this winter who can be called back. */
  ownForeign?: {
    players: Player[];
    onRelease(player: Player): void;
    recalls?: readonly ForeignRecall[];
    onRecall?(player: Player): void;
  };
  /** The scouts' estimate for each player the club can only estimate (new foreign
   * players): shown, and sorted by, in place of the true OVR. */
  scouting?: ScoutingOf;
  /** The club's 人的補償 protected list (the FA step), for the signing preview. */
  protectedIds?: readonly string[];
  /** A panel shown above the market (the FA step's protected list). */
  panel?: ReactNode;
}) {
  const { skipConfirmations } = useSettings();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<MarketSort>('ovr');
  const [group, setGroup] = useState<PositionGroup>('all');
  const [confirming, setConfirming] = useState<Player | null>(null);
  const cancelConfirm = useCallback(() => setConfirming(null), []);
  const selected = players.find((player) => player.id === selectedId) ?? null;
  // The offer for the selected player: the ask, until the user changes it.
  const [terms, setTerms] = useState<{ id: string; share: number; years: number } | null>(null);
  const askedShare = selected && terms?.id === selected.id ? terms.share : 1;
  const years =
    selected && terms?.id === selected.id ? terms.years : selected ? askYearsOf(selected) : 1;
  const affordableShares = useMemo(
    () =>
      selected
        ? offerShares().filter((candidate) =>
            canAffordSalary(teams[playerTeam], offerAt(selected, candidate, years).salary),
          )
        : [],
    [selected, teams, playerTeam, years],
  );
  // The ask may be out of reach while a lower offer is not: the highest the club can pay.
  const share = affordableShares.includes(askedShare)
    ? askedShare
    : ([...affordableShares].reverse().find((candidate) => candidate < askedShare) ??
      affordableShares[0] ??
      askedShare);
  const offer = selected ? offerAt(selected, share, years) : null;
  const offered = selected && offer ? withOffer(selected, offer) : null;
  const outlook = useMemo(
    () => (selected && offer && negotiate ? negotiate(selected, offer) : null),
    // The offer is rebuilt each render; its terms are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, negotiate, offer?.salary, offer?.years],
  );
  const preview = useMemo(
    () => (offered ? previewSigning(teams, playerTeam, offered, protectedIds) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [teams, playerTeam, offered?.id, offered?.ask, offered?.askYears, protectedIds],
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
    onSign(player, offer ?? offerAt(player, 1, askYearsOf(player)));
    setSelectedId(null);
    setConfirming(null);
  };
  const requestSign = (player: Player) => {
    if (owesCompensation(player, playerTeam) && !skipConfirmations) setConfirming(player);
    else sign(player);
  };
  const offerControls =
    selected && offer && !blockedReason ? (
      <OfferControls
        offer={offer}
        share={share}
        shares={affordableShares}
        years={years}
        yearRange={offerYearRange(selected)}
        askYears={askYearsOf(selected)}
        foreign={kind === 'foreign'}
        outlook={outlook}
        onShare={(next) => setTerms({ id: selected.id, share: next, years })}
        onYears={(next) => setTerms({ id: selected.id, share, years: next })}
      />
    ) : null;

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
          advance={budgetAdvance}
        />
        {panel}
        {ownForeign && foreignRoster && (
          <ForeignRosterPanel
            players={ownForeign.players}
            limit={foreignRoster.limit}
            onRelease={ownForeign.onRelease}
            recalls={ownForeign.recalls}
            onRecall={ownForeign.onRecall}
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
          offerControls={offerControls}
        />
      </Card>
      {confirming && preview && confirming.id === selected?.id && (
        <SigningConfirmDialog
          player={offered ?? confirming}
          preview={preview}
          budget={finances.budget}
          onConfirm={() => sign(confirming)}
          onCancel={cancelConfirm}
        />
      )}
    </section>
  );
}
