import { useMemo, type CSSProperties } from 'react';

import { MATURITY_PEAK_AGE, PLAYER_DEVELOPMENT_BALANCE, TINFO } from '../../../data';
import {
  aptitudeRank,
  calcOVR,
  computeExperienceGauge,
  formatManYen,
  isForeignPlayer,
  displayPotentialOVR,
  MLB_CHALLENGE_LABEL,
  velocityKmhText,
  yearsUntilFreeAgency,
} from '../../../engine';
import type { ClubProspectScoutView, FarmLine, Player, PlayerStats } from '../../../engine';
import {
  describeExperienceGaugeAdvice,
  describeMentorshipStory,
  describeSkillLabStory,
} from '../../../presentation/prose';
import { scoutedPotentialText } from '../../../state/draftBoard';
import { Card, EmptyState, SectionTitle, TermTooltip } from '../../ui';
import { OVR_DESCRIPTIONS, ovrKindClass } from '../../ovrLabels';
import { AbilityRadarChart, type AbilityRadarItem } from '../AbilityRadarChart';
import { AptitudeFieldMap } from '../AptitudeFieldMap';
import { ContractExtensionCard } from '../ContractExtensionCard';
import { DisplayOVRValue } from '../DisplayOVRValue';
import { PitchArsenalCard } from '../PitchArsenalCard';
import { handText } from '../playerLines';
import { TrainingPolicyControls } from '../TrainingPolicyControls';
import { ConversionControls } from './ConversionControls';
import { FormCard } from './FormCard';
import { GrowthChart } from './GrowthChart';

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

const positionStyle = (aptitude: number): CSSProperties =>
  ({ '--aptitude': `${Math.max(0, Math.min(100, aptitude))}%` }) as CSSProperties;

/** 基本情報: the profile, abilities, pitches, experience, development history and contract. */
export function BasicTab({
  player,
  seasonStats,
  farmLine,
  seasonYear,
  canChangeJersey,
  retiredJerseySet,
  onAssignJersey,
  onUpdatePlayer,
  onUpdateForm,
  formLockedReason,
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
  /** Writes the player's pinned form (フォーム) back: any player the user can see as they
   * are, since it changes only the broadcast. */
  onUpdateForm?(player: Player): void;
  /** Why the form cannot be changed now (games being played), if it cannot. */
  formLockedReason?: string | null;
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
                {MLB_CHALLENGE_LABEL}（{player.abroadSince}年オフに
                {player.homeTeam ? `${TINFO[player.homeTeam].ab}から` : ''}MLBへ移籍
                {player.mlbStats?.length ? `・${player.mlbStats.length}年目を終えて` : ''}）
              </dd>
            </div>
          )}
          {player.mlbRetiredYear != null && (
            <div>
              <dt>所属</dt>
              <dd>
                {player.mlbRetiredYear}年にMLBで現役引退
                {player.homeTeam ? `（元${TINFO[player.homeTeam].ab}）` : ''}
              </dd>
            </div>
          )}
          {/* An NPB contract and FA rights mean nothing while they play in MLB. */}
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
                ? `推定 ${scoutedPotentialText(scouting)}`
                : (displayPotentialOVR(player) ?? '―（成長期を過ぎています）')}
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
      {!scouting && (
        <FormCard player={player} onUpdatePlayer={onUpdateForm} lockedReason={formLockedReason} />
      )}
      {onUpdatePlayer && (
        <ContractExtensionCard key={player.id} player={player} onUpdatePlayer={onUpdatePlayer} />
      )}
    </div>
  );
}
