import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type TouchEvent,
} from 'react';

import {
  FIELD_POSITIONS,
  MATURITY_PEAK_AGE,
  PLAYER_DEVELOPMENT_BALANCE,
  SPECIAL_DESCRIPTIONS,
  SPECIAL_INDEX,
  TINFO,
} from '../../data';
import {
  aptitudeRank,
  averageText,
  cancelPositionConversion,
  computeExperienceGauge,
  farmPlayerLine,
  deriveCareerHighSummary,
  describeExperienceGaugeAdvice,
  describeFarmPlayerAppeal,
  describeFirstMarkMemorial,
  describeMentorshipStory,
  describePlayerSplitsDiagnostic,
  describeSkillLabStory,
  describeSpecialAbilitySynergy,
  calcOVR,
  displayOVRBreakdown,
  fieldingContextFromPlayer,
  FIRST_CAREER_MARK_LABELS,
  formatManYen,
  FORM_LEVEL_LABEL,
  formLevel,
  formOf,
  SEASON_HONOR_LABEL,
  isForeignPlayer,
  playerCeilingOVR,
  playerMonthlyMvpRecords,
  playerReachedMilestoneBadges,
  popularityLabel,
  popularityOf,
  TEMPERAMENT_DESCRIPTION,
  TEMPERAMENT_LABEL,
  temperamentOf,
  specialLevel,
  yearsUntilFreeAgency,
  startPositionConversion,
  statItems,
  velocityKmhText,
  yearlyRows,
} from '../../engine';
import type {
  AccumulatedStats,
  AchievementEvent,
  ClubProspectScoutView,
  FieldingContext,
  FieldPosition,
  Player,
  PlayerSeasonRecord,
  FarmLine,
  PlayerStats,
  SeasonHonorRecord,
  SeasonTitleRecord,
  TeamKey,
} from '../../engine';
import {
  Button,
  Card,
  EmptyState,
  LampFigure,
  SectionTitle,
  TermTooltip,
  teamTextColor,
} from '../ui';
import { TitleIcon } from '../icons';
import { AbilityRadarChart, type AbilityRadarItem } from './AbilityRadarChart';
import { AptitudeFieldMap } from './AptitudeFieldMap';
import { CareerDualChart } from './CareerDualChart';
import { DisplayOVRValue } from './DisplayOVRValue';
import { CareerRetrospective } from './CareerRetrospective';
import { PeerComparisonCard } from './PeerComparisonCard';
import { PitchArsenalCard } from './PitchArsenalCard';
import { PlayerEditTab } from './PlayerEditTab';
import { PlayerPortrait } from './PlayerPortrait';
import { PlayerRoleSilhouette } from './PlayerRoleSilhouette';
import { TeamCrest } from './TeamCrest';
import { handText, nextGameDate } from './playerLines';
import { AllStarTicket } from './AllStarHistory';
import { PlayerStatusBadges } from './PlayerStatusBadges';
import { useGameState } from '../../state/gameState';
import { PlayerNarrativeProfile } from './PlayerNarrativeProfile';
import { useFocusTrap } from './useFocusTrap';
import { ContractExtensionCard } from './ContractExtensionCard';
import { TrainingPolicyControls } from './TrainingPolicyControls';
import { OVR_DESCRIPTIONS, ovrKindClass } from '../ovrLabels';

const TEAM_KEY_SET = new Set<string>(Object.keys(TINFO));

function teamColorFor(player: Player): string | null {
  const candidate = String(player.tk);
  return TEAM_KEY_SET.has(candidate) ? TINFO[candidate as TeamKey].c : null;
}

type TabId = 'basic' | 'narrative' | 'season' | 'career' | 'special' | 'edit';
interface GrowthPoint {
  age: number;
  value: number;
}

const tabs: Array<{ id: TabId; label: string }> = [
  { id: 'basic', label: '基本情報' },
  { id: 'narrative', label: '名鑑' },
  { id: 'season', label: '今季成績' },
  { id: 'career', label: '通算・年度別' },
  { id: 'special', label: '特殊能力' },
];
const DEBUG_EDIT_TAB: { id: TabId; label: string } = { id: 'edit', label: '編集(Debug)' };

function StatGrid({
  stats,
  context,
}: {
  stats: PlayerStats | undefined;
  context?: FieldingContext;
}) {
  const items = statItems(stats, context);
  if (!items.length) return <EmptyState>記録された成績はありません。</EmptyState>;
  return (
    <dl className="stat-grid">
      {items.map((item, index) => (
        <div key={`${item.label}-${item.value}-${index}`}>
          <dt>
            {item.description ? (
              <TermTooltip term={item.label} description={item.description} />
            ) : (
              item.label
            )}
          </dt>
          <dd
            className={item.elite ? 'stat-value--elite' : item.power ? 'metric-power' : undefined}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const ABILITY_DISPLAY_MAX = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;

function AbilityBar({
  label,
  value,
  displayText,
}: {
  label: string;
  value: number | undefined;
  displayText?: string;
}) {
  const rounded = Math.round(value ?? 0);
  const percentage = Math.max(0, Math.min(100, (rounded / ABILITY_DISPLAY_MAX) * 100));
  const strong = rounded >= 50;
  const text = displayText ?? String(rounded);
  return (
    <div className={`ability-row${strong ? ' ability-row--strong' : ''}`}>
      <div className="ability-row__label">
        <span>{label}</span>
        <strong>{text}</strong>
      </div>
      <div
        className="ability-meter"
        role="meter"
        aria-label={`${label} ${text}`}
        aria-valuemin={0}
        aria-valuemax={ABILITY_DISPLAY_MAX}
        aria-valuenow={rounded}
      >
        <div className="ability-meter__fill" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function GrowthChart({ player, overall }: { player: Player; overall: number }) {
  const points = useMemo<GrowthPoint[]>(() => {
    // Only the yearly growth entries carry an overall; awakening entries list rating changes
    // and would put a raw rating on an overall chart (and shift every age by one).
    const yearly = (player.growthLog ?? [])
      .filter((entry) => typeof entry.ovrAfter === 'number')
      .slice(-8);
    return yearly.map((entry, index) => ({
      // A yearly entry's year is the age of the season it closed; the overall is the next one's.
      age:
        entry.year > 0 && entry.year < 60
          ? entry.year + 1
          : player.age - (yearly.length - 1 - index),
      value: Math.round(entry.ovrAfter as number),
    }));
  }, [player]);

  const displayed = points.length === 1 ? [...points, { age: player.age, value: overall }] : points;
  if (!displayed.length) return <EmptyState>能力推移の履歴はまだありません。</EmptyState>;

  const width = 420;
  const height = 150;
  const padding = 24;
  const values = displayed.map((point) => point.value);
  const minimum = Math.min(...values) - 4;
  const maximum = Math.max(...values) + 4;
  const range = Math.max(1, maximum - minimum);
  const coordinates = displayed.map((point, index) => ({
    ...point,
    x:
      displayed.length === 1
        ? width / 2
        : padding + (index / (displayed.length - 1)) * (width - padding * 2),
    y: height - padding - ((point.value - minimum) / range) * (height - padding * 2),
  }));

  return (
    <svg
      className="growth-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`年齢ごとの能力OVRの推移。${displayed
        .map((point) => `${point.age}歳 ${point.value}`)
        .join('、')}`}
    >
      <line
        className="growth-chart__grid"
        x1={padding}
        y1={height - padding}
        x2={width - padding}
        y2={height - padding}
      />
      <polyline
        className="growth-chart__line"
        points={coordinates.map((point) => `${point.x},${point.y}`).join(' ')}
      />
      {coordinates.map((point) => (
        <g key={`${point.age}-${point.x}`}>
          <circle className="growth-chart__point" cx={point.x} cy={point.y} r={5} />
          <text className="growth-chart__label" x={point.x} y={height - 7}>
            {point.age}歳
          </text>
          <text className="growth-chart__label" x={point.x} y={point.y - 10}>
            {point.value}
          </text>
        </g>
      ))}
    </svg>
  );
}

const positionStyle = (aptitude: number): CSSProperties =>
  ({ '--aptitude': `${Math.max(0, Math.min(100, aptitude))}%` }) as CSSProperties;

function ConversionControls({
  player,
  onUpdatePlayer,
}: {
  player: Player;
  onUpdatePlayer(player: Player): void;
}) {
  const [target, setTarget] = useState<FieldPosition | ''>('');
  const active = player.conversionTarget;
  const candidates = FIELD_POSITIONS.filter((pos) => {
    if (pos === player.pos) return false;
    const apt = player.positions?.find((entry) => entry.pos === pos)?.apt ?? 0;
    return apt < 45;
  });

  if (active) {
    const apt = player.positions?.find((entry) => entry.pos === active.pos)?.apt ?? 0;
    return (
      <div className="conversion-controls">
        <span className="conversion-controls__status">
          {active.pos}への守備適性訓練中（{active.startedAge}歳開始・現在適性{apt}%）
        </span>
        <Button
          onClick={() => onUpdatePlayer(cancelPositionConversion(player))}
          color="var(--color-surface-muted)"
          ariaLabel="守備位置コンバート練習を中止"
        >
          練習を中止
        </Button>
      </div>
    );
  }

  return (
    <div className="conversion-controls">
      {candidates.length ? (
        <>
          <select
            aria-label="コンバート練習の対象ポジション"
            className="ui-select"
            value={target}
            onChange={(event) => setTarget(event.target.value as FieldPosition | '')}
          >
            <option value="">コンバート先のポジションを選択</option>
            {candidates.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
          <Button
            onClick={() => target && onUpdatePlayer(startPositionConversion(player, target))}
            disabled={!target}
            color="var(--color-surface-muted)"
            ariaLabel="選択したポジションのコンバート練習を開始"
          >
            コンバート練習を開始
          </Button>
        </>
      ) : (
        <span className="conversion-controls__none">
          適性の低い（45%未満の）別ポジションがありません。
        </span>
      )}
    </div>
  );
}

function BasicTab({
  player,
  seasonStats,
  farmLine,
  seasonYear,
  canChangeJersey,
  retiredJerseySet,
  onAssignJersey,
  onUpdatePlayer,
  scouting,
}: {
  player: Player;
  seasonStats?: PlayerStats;
  /** The season's farm games, when they are played (a world before them has none). */
  farmLine?: { line: FarmLine | undefined };
  seasonYear: number;
  canChangeJersey?: boolean;
  retiredJerseySet?: ReadonlySet<number>;
  onAssignJersey?(playerId: string, newNumber: number): void;
  onUpdatePlayer?(player: Player): void;
  /** The club's scouting report, for a player it can only estimate: shown in place of the
   * true abilities, OVR, ceiling and adaptation. */
  scouting?: ClubProspectScoutView | null;
}) {
  const trueAbilities: AbilityRadarItem[] = player.isP
    ? [
        { label: '球速', value: player.p.vel, displayText: velocityKmhText(player.p.vel) },
        { label: '制球', value: player.p.ctrl },
        { label: 'スタミナ', value: player.p.stam },
        { label: 'ノビ', value: player.p.nobi },
        { label: '守備', value: player.p.fld },
      ]
    : [
        { label: '直球対応', value: player.p.cf },
        { label: '変化対応', value: player.p.cb },
        { label: '長打力', value: player.p.pw },
        { label: '選球眼', value: player.p.dc },
        { label: '走力', value: player.p.sp },
        { label: '守備力', value: player.p.df },
        { label: '肩力', value: player.p.arm },
        { label: 'バント', value: player.p.bnt },
      ];
  const abilities: AbilityRadarItem[] = scouting
    ? scouting.abilityEstimates.map((item) => ({
        label: item.label,
        value: item.estimated,
        displayText: item.displayText,
      }))
    : trueAbilities;
  const radarAbilities = player.isP
    ? abilities
    : abilities.filter((ability) => ability.label !== 'バント');
  // Players who left for MLB keep their NPB profile, not an NPB contract.
  const inMlb = player.abroadSince != null;
  const positions = player.positions?.length
    ? [...player.positions].sort((first, second) => second.apt - first.apt)
    : player.pos
      ? [{ pos: player.pos, apt: 100 }]
      : [];
  const expGauge = useMemo(
    () => computeExperienceGauge(player, seasonStats, farmLine),
    [player, seasonStats, farmLine],
  );
  const expAdvice = useMemo(
    () => describeExperienceGaugeAdvice(player, expGauge, seasonYear),
    [player, expGauge, seasonYear],
  );

  return (
    <div className="detail-grid basic-layout">
      <Card className="detail-card" ariaLabel="選手基本情報">
        <SectionTitle>プロフィール</SectionTitle>
        <dl className="identity-list">
          {player.jerseyNumber !== undefined && (
            <div>
              <dt>背番号</dt>
              <dd className="jersey-select-row">
                <strong>#{player.jerseyNumber}</strong>
                {canChangeJersey && onAssignJersey && (
                  <select
                    aria-label={`${player.name}の背番号を変更`}
                    className="ui-select jersey-inline-select"
                    value={player.jerseyNumber}
                    onChange={(e) => onAssignJersey(player.id, Number(e.target.value))}
                  >
                    {Array.from({ length: 100 }, (_, n) => n)
                      .filter((n) => n === player.jerseyNumber || !retiredJerseySet?.has(n))
                      .map((n) => (
                        <option key={n} value={n}>
                          #{n}
                        </option>
                      ))}
                  </select>
                )}
              </dd>
            </div>
          )}
          <div>
            <dt>年齢</dt>
            <dd>{player.age}歳</dd>
          </div>
          <div>
            <dt>役割</dt>
            <dd>{player.isP ? player.role : player.pos}</dd>
          </div>
          <div>
            <dt>
              <TermTooltip
                term="成長タイプ"
                description="能力が伸びやすい時期と、衰え始める時期の目安です。晩成・超晩成は20代後半〜30歳前後でも遅咲きブレイクを起こしやすくなります。"
              />
            </dt>
            <dd>
              {player.mat}（目安{MATURITY_PEAK_AGE[player.mat]}歳）
            </dd>
          </div>
          <div>
            <dt>投打</dt>
            <dd>{handText(player) || '—'}</dd>
          </div>
          {inMlb && (
            <div>
              <dt>所属</dt>
              <dd>
                MLB（{player.abroadSince}年オフに
                {player.homeTeam ? `${TINFO[player.homeTeam].ab}から` : ''}移籍）
              </dd>
            </div>
          )}
          {/* An NPB contract and FA rights mean nothing while he plays in MLB. */}
          {!inMlb && player.salary != null && (
            <div>
              <dt>年俸</dt>
              <dd>
                {formatManYen(player.salary)}
                {!isForeignPlayer(player) && (player.contractYears ?? 0) > 1
                  ? `（残り${player.contractYears}年）`
                  : ''}
              </dd>
            </div>
          )}
          {!inMlb && !isForeignPlayer(player) && player.serviceYears != null && (
            <div>
              <dt>
                <TermTooltip
                  term="FA権"
                  description="一軍で過ごしたシーズン数が一定（高卒8年、大卒・社会人7年）に達すると国内FA権を得ます。行使した後は4年で再取得します。9年で海外FA権も得ます。"
                />
              </dt>
              <dd>
                {yearsUntilFreeAgency(player) === 0
                  ? '保有'
                  : `あと${yearsUntilFreeAgency(player)}年`}
                （一軍{player.serviceYears}年）
              </dd>
            </div>
          )}
          {player.foreignProfile && (
            <>
              <div>
                <dt>出身</dt>
                <dd>{player.foreignProfile.origin}</dd>
              </div>
              <div>
                <dt>NPB在籍</dt>
                <dd>{player.foreignProfile.npbSeasons}季</dd>
              </div>
              <div>
                <dt>残り契約</dt>
                <dd>{player.foreignProfile.contractYearsRemaining}年</dd>
              </div>
              <div>
                <dt>
                  <TermTooltip
                    term="適応"
                    description="日本野球への適応度です。1.00を基準に、実際の打席・投球能力へ反映されます。毎年の経験と成績で変化します。"
                  />
                </dt>
                <dd>
                  {scouting
                    ? '未知数（来日後に判明）'
                    : player.foreignProfile.adaptationFactor.toFixed(2)}
                </dd>
              </div>
            </>
          )}
          <div>
            <dt>
              <TermTooltip term="OVR" description={OVR_DESCRIPTIONS.overall} />
            </dt>
            <dd>
              {scouting ? (
                `推定 ${scouting.ovrRange[0]}〜${scouting.ovrRange[1]}`
              ) : (
                <DisplayOVRValue player={player} position={player.isP ? undefined : player.pos} />
              )}
            </dd>
          </div>
          <div>
            <dt>
              <span className={ovrKindClass('potential')}>
                <TermTooltip term="潜在OVR" description={OVR_DESCRIPTIONS.potential} />
              </span>
            </dt>
            <dd className={ovrKindClass('potential')}>
              {scouting
                ? `推定 ${scouting.potRange[0]}〜${scouting.potRange[1]}`
                : playerCeilingOVR(player)}
            </dd>
          </div>
        </dl>
      </Card>
      {scouting && (
        <Card className="detail-card detail-card--wide" ariaLabel="スカウト評価">
          <SectionTitle>スカウト評価</SectionTitle>
          <p className="scouted-note">
            自球団スカウト（調査力 {scouting.scoutingPower}・{scouting.confidenceLabel}
            ）による推定です。能力値は幅で示し、真の値は入団後に分かります。
            {player.foreignProfile && '日本の野球への適応は、来日してプレーするまで分かりません。'}
          </p>
        </Card>
      )}
      <Card className="detail-card detail-card--wide detail-card--abilities" ariaLabel="能力値">
        <SectionTitle>能力</SectionTitle>
        <div className="abilities-layout">
          <AbilityRadarChart items={radarAbilities} />
          <div className="ability-list">
            {abilities.map((ability) => (
              <AbilityBar
                key={ability.label}
                label={ability.label}
                value={ability.value}
                displayText={ability.displayText}
              />
            ))}
          </div>
        </div>
      </Card>
      {player.isP &&
        (scouting ? (
          <Card className="detail-card detail-card--wide" ariaLabel="確認球種">
            <SectionTitle>確認球種</SectionTitle>
            <p className="scouted-note">
              {(player.p.pitches ?? []).map((pitch) => pitch.type).join('・') || '—'}
              （球種ごとの評価は入団後に分かります）
            </p>
          </Card>
        ) : (
          <PitchArsenalCard player={player} />
        ))}
      {!scouting && !inMlb && (expGauge.isYouthEligible || player.age <= 27) && (
        <Card className="detail-card detail-card--wide" ariaLabel="一軍実戦経験ゲージ">
          <div className="exp-gauge-card__head">
            <SectionTitle>一軍実戦経験ゲージ（来春成長＆潜在上限突破）</SectionTitle>
            <span
              className={`exp-gauge-chip${expGauge.hasClearedBreakthrough ? ' exp-gauge-chip--cleared' : ''}`}
            >
              {expGauge.tierBadge}（今季 {expGauge.currentVolumeLabel}）
            </span>
          </div>
          <div className="exp-gauge-bars">
            <div className="exp-gauge-row">
              <div className="exp-gauge-row__label">
                <span>来春成長速度ブースト</span>
                <strong>+{expGauge.growthBoostPct}% / 最大+35%</strong>
              </div>
              <div className="exp-gauge-track" aria-hidden="true">
                <div
                  className="exp-gauge-track__fill"
                  style={{ width: `${expGauge.growthProgressPct}%` }}
                />
              </div>
            </div>
            {expGauge.isYouthEligible && (
              <div className="exp-gauge-row">
                <div className="exp-gauge-row__label">
                  <span>叩き上げ潜在上限突破（{expGauge.breakthroughMaxAge}歳まで対象）</span>
                  <strong>
                    {expGauge.hasClearedFullBreakout
                      ? '3枠拡張到達！'
                      : expGauge.hasClearedBreakthrough
                        ? '突破ライン達成済！'
                        : `${expGauge.ceilingProgressPct}%`}
                  </strong>
                </div>
                <div className="exp-gauge-track" aria-hidden="true">
                  <div
                    className="exp-gauge-track__fill exp-gauge-track__fill--gold"
                    style={{ width: `${expGauge.ceilingProgressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
          <p className="prose-exp-advice">{expAdvice}</p>
        </Card>
      )}
      {((player.mentorHistory?.length ?? 0) > 0 || (player.skillLabHistory?.length ?? 0) > 0) && (
        <Card className="detail-card detail-card--wide" ariaLabel="自主トレ師弟・オフ改造履歴">
          <SectionTitle>師弟自主トレ・特別改造の軌跡</SectionTitle>
          <div className="dev-history-list">
            {(player.mentorHistory ?? []).map((entry, idx) => (
              <div key={`mentor-${entry.year}-${idx}`} className="dev-history-item">
                <span className="dev-history-badge dev-history-badge--mentor">
                  {entry.year}オフ 師弟自主トレ（師匠：{entry.mentorName}）
                </span>
                <p>{describeMentorshipStory(entry.mentorName, player.name, entry)}</p>
              </div>
            ))}
            {(player.skillLabHistory ?? []).map((entry, idx) => (
              <div key={`lab-${entry.year}-${idx}`} className="dev-history-item">
                <span className="dev-history-badge dev-history-badge--lab">
                  {entry.year}オフ {entry.label}
                </span>
                <p>{describeSkillLabStory(player, entry)}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
      {!player.isP && (
        <Card className="detail-card detail-card--wide" ariaLabel="ポジション適性">
          <SectionTitle>守備適性</SectionTitle>
          {positions.length ? (
            <>
              <AptitudeFieldMap positions={positions} />
              <div className="position-grid">
                {positions.map((position) => {
                  const rank = aptitudeRank(position.apt);
                  return (
                    <div
                      className="position-chip"
                      key={position.pos}
                      style={positionStyle(position.apt)}
                      aria-label={`${position.pos} 適性ランク ${rank}、${position.apt}%`}
                    >
                      <span>
                        <span>{position.pos}</span>
                        <strong>
                          {rank} {position.apt}%
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <EmptyState>ポジション適性が登録されていません。</EmptyState>
          )}
          {onUpdatePlayer && <ConversionControls player={player} onUpdatePlayer={onUpdatePlayer} />}
        </Card>
      )}
      {!scouting && (
        <Card className="detail-card detail-card--wide" ariaLabel="能力値推移">
          <SectionTitle>成長の記録</SectionTitle>
          <p className="growth-chart__caption">
            能力OVR（基礎能力だけの値。特殊能力は含みません）の年ごとの推移です。
          </p>
          <GrowthChart
            player={player}
            overall={calcOVR(player, player.isP ? undefined : player.pos)}
          />
          {onUpdatePlayer && (
            <TrainingPolicyControls player={player} onUpdatePlayer={onUpdatePlayer} />
          )}
        </Card>
      )}
      {onUpdatePlayer && (
        <ContractExtensionCard key={player.id} player={player} onUpdatePlayer={onUpdatePlayer} />
      )}
    </div>
  );
}

function SpecialTab({ player }: { player: Player }) {
  const specials = player.specials ?? [];
  if (!specials.length) return <EmptyState>特殊能力はありません。</EmptyState>;
  const synergy = describeSpecialAbilitySynergy(player);
  return (
    <Card className="detail-card" ariaLabel="特殊能力一覧">
      <SectionTitle>特殊能力</SectionTitle>
      {synergy && <p className="prose-special-synergy">{synergy}</p>}
      <div className="special-list">
        {specials.map((special) => {
          const definition = SPECIAL_INDEX[special.id] ?? special;
          const level = specialLevel(player, special.id);
          const tier = definition.rarity === 'gold' ? 'gold' : level >= 3 ? 'silver' : 'bronze';
          const icon = tier === 'gold' ? '★' : tier === 'silver' ? '◆' : '●';
          const tierLabel = tier === 'gold' ? '金' : tier === 'silver' ? '銀' : '銅';
          return (
            <div
              className="special-ability-detail"
              key={special.id}
              aria-label={`${tierLabel}特殊能力 ${definition.n}${definition.rarity === 'gold' ? '' : ` レベル${level}`}。${SPECIAL_DESCRIPTIONS[special.id] ?? '試合中の能力判定へ補正を加えます。'}`}
            >
              <span className={`special-badge special-badge--${tier}`}>
                <span aria-hidden="true">{icon}</span>
                <span>{definition.n}</span>
                {definition.rarity !== 'gold' && <span>Lv{level}</span>}
              </span>
              <p>{SPECIAL_DESCRIPTIONS[special.id] ?? '試合中の能力判定へ補正を加えます。'}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** 調子 during the season: the level and the number behind it (-10 to +10). */
function FormTicket({ player }: { player: Player }) {
  const form = formOf(player);
  const level = formLevel(form);
  const signed = `${form > 0 ? '+' : form < 0 ? '−' : '±'}${Math.abs(form).toFixed(1)}`;
  return (
    <span
      className={`player-modal__ticket player-modal__ticket--form player-modal__ticket--form-${level}`}
      title="調子（-10〜+10）。試合ごとに、今季の自分の水準と比べた結果で上下し、休むと普通に戻っていきます"
    >
      調子 {FORM_LEVEL_LABEL[level]}（{signed}）
    </span>
  );
}

export function PlayerDetailModal({
  player,
  accumulated,
  careerAccumulated,
  yearlyStats,
  awardHistory,
  honorHistory = [],
  achievementHistory = [],
  roster,
  onSelect,
  onClose,
  debugMode = false,
  onUpdatePlayer,
  isOwnTeam = false,
  isFavorite = false,
  onToggleFavorite,
  scouting = null,
  initialTab,
}: {
  player: Player | null;
  accumulated: AccumulatedStats;
  careerAccumulated: AccumulatedStats;
  yearlyStats: Record<string, unknown[]>;
  awardHistory: SeasonTitleRecord[];
  honorHistory?: SeasonHonorRecord[];
  /** For the player's feats (ノーヒットノーラン, サイクル安打...) among his honors. */
  achievementHistory?: AchievementEvent[];
  roster: Player[];
  onSelect(player: Player): void;
  onClose(): void;
  /** Dev/QA-only: shows the "編集(Debug)" tab and lets it write changes back. */
  debugMode?: boolean;
  onUpdatePlayer?(player: Player): void;
  /** Gates position-conversion practice to the viewer's own roster. */
  isOwnTeam?: boolean;
  /** Whether the user follows this player (推し選手). */
  isFavorite?: boolean;
  onToggleFavorite?(playerId: string): void;
  /** The club's scouting report on a player it can only estimate (a draft prospect, a
   * foreign player new to Japan): the detail shows it instead of the true values. */
  scouting?: ClubProspectScoutView | null;
  /** The tab to open on: 歩み for a notice of a career moment. */
  initialTab?: 'narrative';
}) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab ?? 'basic');
  const visibleTabs = debugMode && onUpdatePlayer ? [...tabs, DEBUG_EDIT_TAB] : tabs;
  const dialogRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const game = useGameState();
  // 休養十分 / 疲労 only during the season, for a player on a club with a game ahead (not a
  // retired or departed player).
  const clubKey = player && TEAM_KEY_SET.has(String(player.tk)) ? (player.tk as TeamKey) : null;
  const club = clubKey ? game.teams?.[clubKey] : undefined;
  const onRoster = Boolean(
    player &&
    club &&
    [...club.pitchers, ...club.fielders].some((candidate) => candidate.id === player.id),
  );
  const restDate =
    game.screen === 'season' && clubKey && onRoster
      ? nextGameDate(game.season.schedule, clubKey)
      : null;

  useEffect(() => {
    if (!player) return;
    setActiveTab(initialTab ?? 'basic');
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
    };
    // Re-run only when navigating to a different player (by id), not when the same
    // player's object is replaced in place - e.g. after a debug edit saves, which would
    // otherwise reset the active tab and steal focus away from the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player?.id]);

  useEffect(() => {
    if (!player) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, player]);

  useFocusTrap(dialogRef, Boolean(player));

  if (!player) return null;
  const headline = displayOVRBreakdown(player, player.isP ? undefined : player.pos);
  const teamColor = teamColorFor(player);
  const current = accumulated[player.id];
  const career = careerAccumulated[player.id];
  const history = yearlyRows(yearlyStats, player.id);
  const playerRecords: PlayerSeasonRecord[] = Object.values(yearlyStats)
    .flatMap((entries) => entries as PlayerSeasonRecord[])
    .filter((rec) => rec && typeof rec === 'object' && rec.playerId === player.id);
  const careerHighSummary = deriveCareerHighSummary(playerRecords, player.isP);
  const onAnyClubRoster = Boolean(
    club && [...club.pitchers, ...club.fielders].some((candidate) => candidate.id === player.id),
  );
  const farmLine = onAnyClubRoster ? farmPlayerLine(player, game.farm?.stats[player.id]) : null;
  const canChangeJersey = Boolean(isOwnTeam && onAnyClubRoster && clubKey === game.playerTeam);
  const retiredJerseySet = new Set(
    game.retiredNumbers
      .filter((r) => r.teamKey === (clubKey ?? game.playerTeam))
      .map((r) => r.number),
  );
  const titles = awardHistory
    .filter((record) => record.playerId === player.id)
    .sort((first, second) => second.year - first.year);
  const honors = honorHistory
    .filter((record) => record.playerId === player.id)
    .sort((first, second) => second.year - first.year);
  const feats = achievementHistory
    .filter((event) => event.kind === 'feat' && event.playerId === player.id)
    .sort((first, second) => second.date.localeCompare(first.date));
  const currentIndex = roster.findIndex((candidate) => candidate.id === player.id);
  const canNavigate = roster.length > 1 && currentIndex >= 0;

  const navigate = (offset: number) => {
    if (!canNavigate) return;
    const index = (currentIndex + offset + roster.length) % roster.length;
    const target = roster[index];
    if (target) onSelect(target);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const nextIndex = (index + direction + visibleTabs.length) % visibleTabs.length;
    const nextTab = visibleTabs[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    window.requestAnimationFrame(() =>
      document.getElementById(`player-tab-${nextTab.id}`)?.focus(),
    );
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0];
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (deltaY > 90 && Math.abs(deltaY) > Math.abs(deltaX)) {
      onClose();
    }
  };

  const monthlyMvps = playerMonthlyMvpRecords(game.monthlyMvpHistory, player.id);
  const milestoneBadges = playerReachedMilestoneBadges(career);
  const hasSplits = Boolean(current && (current.vsRAb ?? 0) + (current.vsLAb ?? 0) > 0);
  const splitsDiagnostic = current ? describePlayerSplitsDiagnostic(player, current) : null;

  return (
    <div
      className="player-modal-backdrop player-modal-backdrop--top"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        className="player-modal player-modal--player"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="player-modal-title"
        aria-describedby="player-modal-description"
        tabIndex={-1}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <header
          className="player-modal__header player-modal__header--illustrated"
          style={{
            borderLeft: `5px solid ${teamColor ?? 'var(--color-accent)'}`,
          }}
        >
          <div className="player-modal__identity">
            <PlayerPortrait
              player={player}
              teamKey={clubKey}
              size={64}
              className="player-modal__portrait"
            />
            <div className="player-modal__identity-text">
              <div className="player-modal__title-row">
                {clubKey && (
                  <TeamCrest teamKey={clubKey} size={32} className="player-modal__crest" />
                )}
                {player.jerseyNumber !== undefined && (
                  <span className="player-modal__jersey">#{player.jerseyNumber}</span>
                )}
                <h1 className="player-modal__title" id="player-modal-title">
                  {player.name}
                </h1>
              </div>
              <div className="player-modal__meta" id="player-modal-description">
                <span
                  className="player-modal__ticket"
                  style={{ borderColor: teamColor ?? undefined }}
                >
                  {player.age}歳
                </span>
                <span
                  className="player-modal__ticket"
                  style={{ borderColor: teamColor ?? undefined }}
                >
                  {player.isP ? player.role : player.pos}
                </span>
                <span
                  className="player-modal__ticket player-modal__ticket--popularity"
                  title="人気（成績・タイトル・記録で上下し、観客動員と球団収入に影響します）"
                >
                  人気 {popularityOf(player)}・{popularityLabel(popularityOf(player))}
                </span>
                <span
                  className={`player-modal__ticket player-modal__ticket--temperament player-modal__ticket--${temperamentOf(player)}`}
                  title={TEMPERAMENT_DESCRIPTION[temperamentOf(player)]}
                >
                  {TEMPERAMENT_LABEL[temperamentOf(player)]}
                </span>
                <AllStarTicket playerId={player.id} />
                {restDate && <FormTicket player={player} />}
                <PlayerStatusBadges player={player} restDate={restDate} />
              </div>
            </div>
          </div>
          <div className="player-modal__actions">
            {scouting ? (
              <LampFigure
                label="推定OVR"
                value={scouting.estimatedOvr}
                elite={false}
                compact
                ariaLabel={`推定OVR ${scouting.ovrRange[0]}から${scouting.ovrRange[1]}`}
              />
            ) : (
              <LampFigure
                label="OVR"
                value={headline.total}
                elite={headline.total >= 80}
                compact
                ariaLabel={`OVR ${headline.total}`}
              />
            )}
            {onToggleFavorite && (
              <button
                type="button"
                className={`favorite-toggle${isFavorite ? ' favorite-toggle--on' : ''}`}
                aria-pressed={isFavorite}
                aria-label={
                  isFavorite ? `${player.name}を推し選手から外す` : `${player.name}を推し選手にする`
                }
                title={isFavorite ? '推し選手から外す' : '推し選手にする'}
                onClick={() => onToggleFavorite(player.id)}
              >
                <span aria-hidden="true">{isFavorite ? '★' : '☆'}</span>
                推し
              </button>
            )}
            <Button
              onClick={onClose}
              color="var(--color-surface-muted)"
              ariaLabel="選手詳細を閉じる"
            >
              閉じる
            </Button>
          </div>
          <PlayerRoleSilhouette
            isPitcher={player.isP}
            pos={player.pos}
            color={teamColor ?? undefined}
          />
        </header>

        <div className="player-modal__tabs" role="tablist" aria-label="選手詳細の表示項目">
          {visibleTabs.map((tab, index) => (
            <button
              className="player-modal__tab"
              id={`player-tab-${tab.id}`}
              key={tab.id}
              type="button"
              role="tab"
              aria-label={`${tab.label}を表示`}
              aria-selected={activeTab === tab.id}
              aria-controls={`player-panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="player-modal__body">
          <div
            id={`player-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`player-tab-${activeTab}`}
          >
            {activeTab === 'basic' && (
              <BasicTab
                player={player}
                seasonStats={current}
                farmLine={game.farm ? { line: game.farm.stats[player.id] } : undefined}
                seasonYear={game.season.year}
                canChangeJersey={canChangeJersey}
                retiredJerseySet={retiredJerseySet}
                onAssignJersey={game.assignJerseyNumber}
                onUpdatePlayer={isOwnTeam && !scouting ? onUpdatePlayer : undefined}
                scouting={scouting}
              />
            )}
            {activeTab === 'narrative' && (
              <div className="detail-grid">
                <PlayerNarrativeProfile player={player} />
                <CareerRetrospective player={player} />
              </div>
            )}
            {activeTab === 'season' && (
              <div className="detail-grid">
                <Card className="detail-card detail-card--wide" ariaLabel="今季成績">
                  <SectionTitle>今季一軍成績</SectionTitle>
                  <StatGrid stats={current} context={fieldingContextFromPlayer(player)} />
                </Card>
                {hasSplits && current && (
                  <Card
                    className="detail-card detail-card--wide"
                    ariaLabel="今季スプリット成績（対左右・得点圏）"
                  >
                    <SectionTitle>状況別スプリット（対右・対左・得点圏）</SectionTitle>
                    <div className="splits-grid">
                      {current.type === 'bat' ? (
                        <>
                          <div className="split-box">
                            <span className="split-box__label">対右投手</span>
                            <strong className="split-box__rate">
                              {averageText(current.vsRH ?? 0, current.vsRAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              {current.vsRAb ?? 0}打数{current.vsRH ?? 0}安打・{current.vsRHr ?? 0}
                              本
                            </span>
                          </div>
                          <div className="split-box">
                            <span className="split-box__label">対左投手</span>
                            <strong className="split-box__rate">
                              {averageText(current.vsLH ?? 0, current.vsLAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              {current.vsLAb ?? 0}打数{current.vsLH ?? 0}安打・{current.vsLHr ?? 0}
                              本
                            </span>
                          </div>
                          <div className="split-box split-box--risp">
                            <span className="split-box__label">得点圏打率</span>
                            <strong className="split-box__rate">
                              {averageText(current.rispH ?? 0, current.rispAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              {current.rispAb ?? 0}打数{current.rispH ?? 0}安打・
                              {current.rispHr ?? 0}
                              本・{current.rispRbi ?? 0}打点
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="split-box">
                            <span className="split-box__label">対右打者被打率</span>
                            <strong className="split-box__rate">
                              {averageText(current.vsRH ?? 0, current.vsRAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              被{current.vsRAb ?? 0}打数{current.vsRH ?? 0}安打・被本
                              {current.vsRHr ?? 0}
                            </span>
                          </div>
                          <div className="split-box">
                            <span className="split-box__label">対左打者被打率</span>
                            <strong className="split-box__rate">
                              {averageText(current.vsLH ?? 0, current.vsLAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              被{current.vsLAb ?? 0}打数{current.vsLH ?? 0}安打・被本
                              {current.vsLHr ?? 0}
                            </span>
                          </div>
                          <div className="split-box split-box--risp">
                            <span className="split-box__label">得点圏被打率</span>
                            <strong className="split-box__rate">
                              {averageText(current.rispH ?? 0, current.rispAb ?? 0)}
                            </strong>
                            <span className="split-box__sub">
                              被{current.rispAb ?? 0}打数{current.rispH ?? 0}安打・被本
                              {current.rispHr ?? 0}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                    {splitsDiagnostic && <p className="prose-splits-diag">{splitsDiagnostic}</p>}
                  </Card>
                )}
                {farmLine && (
                  <Card className="detail-card detail-card--wide" ariaLabel="今季二軍成績">
                    <div className="farm-modal-card__head">
                      <SectionTitle>今季二軍（ファーム）公式戦成績</SectionTitle>
                      {farmLine.isHotAppeal && farmLine.appealLabel && (
                        <span className="farm-appeal-chip">🔥 {farmLine.appealLabel}</span>
                      )}
                    </div>
                    <dl className="stat-grid">
                      <div>
                        <dt>二軍出場</dt>
                        <dd>{farmLine.g}試合</dd>
                      </div>
                      {farmLine.kind === 'bat' ? (
                        <>
                          <div>
                            <dt>打席</dt>
                            <dd>{farmLine.pa}</dd>
                          </div>
                          <div>
                            <dt>打率</dt>
                            <dd>{farmLine.avg.toFixed(3).replace(/^0/, '')}</dd>
                          </div>
                          <div>
                            <dt>本塁打</dt>
                            <dd>{farmLine.hr}</dd>
                          </div>
                          <div>
                            <dt>打点</dt>
                            <dd>{farmLine.rbi}</dd>
                          </div>
                          <div>
                            <dt>盗塁</dt>
                            <dd>{farmLine.sb}</dd>
                          </div>
                          <div>
                            <dt>OPS</dt>
                            <dd>{farmLine.ops.toFixed(3).replace(/^0/, '')}</dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <dt>投球回</dt>
                            <dd>{farmLine.ipDisplay}</dd>
                          </div>
                          <div>
                            <dt>勝敗S</dt>
                            <dd>
                              {farmLine.w}勝{farmLine.l}敗{farmLine.sv > 0 ? `${farmLine.sv}S` : ''}
                            </dd>
                          </div>
                          <div>
                            <dt>防御率</dt>
                            <dd>{farmLine.era.toFixed(2)}</dd>
                          </div>
                          <div>
                            <dt>奪三振</dt>
                            <dd>{farmLine.k}</dd>
                          </div>
                          <div>
                            <dt>与四球</dt>
                            <dd>{farmLine.bb}</dd>
                          </div>
                          <div>
                            <dt>WHIP</dt>
                            <dd>{farmLine.whip.toFixed(2)}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                    <p className="prose-farm-appeal">
                      {describeFarmPlayerAppeal(player, farmLine, game.season.year)}
                    </p>
                  </Card>
                )}
              </div>
            )}
            {activeTab === 'career' && (
              <div className="detail-grid">
                <CareerDualChart player={player} records={playerRecords} />
                {((player.firstCareerMarks?.length ?? 0) > 0 || careerHighSummary) && (
                  <Card
                    className="detail-card detail-card--wide"
                    ariaLabel="プロ初記録メモリアル・キャリアハイ"
                  >
                    <SectionTitle>プロ初記録刻印 ＆ キャリアハイ</SectionTitle>
                    {careerHighSummary && careerHighSummary.peakWarYear !== null && (
                      <div className="career-high-box">
                        <div className="career-high-box__headline">
                          <span className="career-high-badge">★ Career High</span>
                          <strong>
                            {careerHighSummary.peakWarYear}年（{careerHighSummary.peakWarAge}歳）
                            WAR {careerHighSummary.peakWar.toFixed(1)}
                          </strong>
                          {careerHighSummary.latestIsCareerHigh && (
                            <span className="career-high-badge career-high-badge--fresh">
                              直近自己ベスト更新！
                            </span>
                          )}
                        </div>
                        {careerHighSummary.bestSingleSeasonMarks.length > 0 && (
                          <div className="career-high-box__marks">
                            {careerHighSummary.bestSingleSeasonMarks.join(' ／ ')}
                          </div>
                        )}
                      </div>
                    )}
                    {(player.firstCareerMarks?.length ?? 0) > 0 && (
                      <div className="first-marks-list">
                        {(player.firstCareerMarks ?? []).map((mark) => (
                          <div key={`${mark.kind}:${mark.date}`} className="first-mark-plaque">
                            <span className="first-mark-plaque__tag">
                              記念球・{FIRST_CAREER_MARK_LABELS[mark.kind]}
                            </span>
                            <p>{describeFirstMarkMemorial(player.id, mark)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                )}
                {/* Its table lists the player's true OVR among their peers. */}
                {!scouting && <PeerComparisonCard player={player} onSelectPlayer={onSelect} />}
                <Card className="detail-card detail-card--wide" ariaLabel="獲得タイトル">
                  <SectionTitle>タイトル・表彰・通算勲章</SectionTitle>
                  {monthlyMvps.length > 0 && (
                    <div aria-label="月間MVP受賞歴" className="player-honor-badges">
                      <span className="special-badge special-badge--gold">
                        🏅 月間MVP 通算{monthlyMvps.length}回
                      </span>
                      {monthlyMvps.slice(0, 6).map((m) => (
                        <span
                          className="special-badge"
                          key={`mmvp-${m.year}-${m.period}-${m.kind}`}
                        >
                          {m.year} {m.period} 月間MVP
                        </span>
                      ))}
                    </div>
                  )}
                  {milestoneBadges.length > 0 && (
                    <div aria-label="通算節目記録" className="player-honor-badges">
                      {milestoneBadges.map((b) => (
                        <span className="special-badge special-badge--gold" key={b}>
                          ★ {b}
                        </span>
                      ))}
                    </div>
                  )}
                  {honors.length > 0 && (
                    <div aria-label="表彰" className="player-honor-badges">
                      {honors.map((record) => (
                        <span
                          className="special-badge special-badge--gold"
                          key={`${record.year}:${record.honorId}:${record.position ?? ''}`}
                        >
                          {record.year} {SEASON_HONOR_LABEL[record.honorId]}
                          {record.position ? `（${record.position}）` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                  {feats.length > 0 && (
                    <div aria-label="快挙" className="player-feat-badges">
                      {feats.map((event) => (
                        <span className="special-badge special-badge--gold" key={event.id}>
                          {event.year} {event.metricLabel}
                        </span>
                      ))}
                    </div>
                  )}
                  {titles.length ? (
                    <div className="player-title-badges">
                      {titles.map((record) => (
                        <span
                          className="special-badge special-badge--gold"
                          key={`${record.year}:${record.league}:${record.titleId}`}
                        >
                          <TitleIcon titleId={record.titleId} size={13} />
                          {record.year} {record.titleLabel}（{record.displayValue}）
                        </span>
                      ))}
                    </div>
                  ) : honors.length === 0 &&
                    monthlyMvps.length === 0 &&
                    milestoneBadges.length === 0 ? (
                    <EmptyState>獲得タイトルはまだありません。</EmptyState>
                  ) : null}
                </Card>
                <Card className="detail-card detail-card--wide" ariaLabel="通算成績">
                  <SectionTitle>通算成績</SectionTitle>
                  <StatGrid stats={career} context={fieldingContextFromPlayer(player)} />
                </Card>
                <Card className="detail-card detail-card--wide" ariaLabel="年度別成績">
                  <SectionTitle>年度別成績</SectionTitle>
                  {history.length ? (
                    <div className="detail-grid">
                      {history.map((row, index) => {
                        const isPeakYear =
                          careerHighSummary?.peakWarYear === Number(row.year) &&
                          history.length >= 2;
                        return (
                          <Card
                            className={`detail-card${isPeakYear ? ' detail-card--career-high' : ''}`}
                            key={`${row.year}-${index}`}
                            ariaLabel={`${row.year}年成績${row.teamAbbreviation ? `、${row.teamAbbreviation}` : ''}`}
                          >
                            <div className="year-card__head">
                              <SectionTitle>{row.year}年</SectionTitle>
                              {isPeakYear && (
                                <span className="career-high-badge">Career High!</span>
                              )}
                              {row.teamAbbreviation && (
                                <span
                                  className="year-card__team"
                                  style={
                                    row.teamKey
                                      ? ({
                                          '--team-text': teamTextColor(TINFO[row.teamKey].c),
                                        } as CSSProperties)
                                      : undefined
                                  }
                                >
                                  {row.teamAbbreviation}
                                </span>
                              )}
                            </div>
                            <StatGrid
                              stats={row.stats}
                              context={row.context ?? fieldingContextFromPlayer(player)}
                            />
                          </Card>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState>年度別成績はまだ保存されていません。</EmptyState>
                  )}
                </Card>
              </div>
            )}
            {activeTab === 'special' && <SpecialTab player={player} />}
            {activeTab === 'edit' && debugMode && onUpdatePlayer && (
              <PlayerEditTab player={player} onSave={onUpdatePlayer} />
            )}
          </div>
        </div>

        <footer className="player-modal__footer" aria-label="同一ロスター内の選手移動">
          <Button
            onClick={() => navigate(-1)}
            disabled={!canNavigate}
            color="var(--color-surface-muted)"
            ariaLabel="前の選手を表示"
          >
            ← 前の選手
          </Button>
          <span className="player-modal__counter" aria-live="polite">
            {canNavigate ? `${currentIndex + 1} / ${roster.length}` : 'ロスター内移動なし'}
          </span>
          <Button
            onClick={() => navigate(1)}
            disabled={!canNavigate}
            color="var(--color-surface-muted)"
            ariaLabel="次の選手を表示"
          >
            次の選手 →
          </Button>
        </footer>
      </div>
    </div>
  );
}
