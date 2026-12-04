import { displayOVR, holdPoints } from '../../engine';
import type { AccumulatedStats, BatterStats, PitcherStats, Player } from '../../engine';
import { Card, EmptyState, SectionTitle } from '../ui';
import { availabilityDetail, availabilityFor } from './playerLines';
import { PlayerStatusBadges } from './PlayerStatusBadges';
import { OVR_DESCRIPTIONS, ovrKindClass, ovrLabelAt } from '../ovrLabels';

function battingAverage(stats: BatterStats): string {
  return stats.ab > 0 ? (stats.h / stats.ab).toFixed(3).replace(/^0/, '') : '.---';
}

function earnedRunAverage(stats: PitcherStats): string {
  return stats.ip3 > 0 ? ((stats.er * 27) / stats.ip3).toFixed(2) : '-.--';
}

function inningsPitched(ip3: number): string {
  return `${Math.floor(ip3 / 3)}.${ip3 % 3}`;
}

function seasonStatLine(player: Player, statsSource: AccumulatedStats): string {
  const stats = statsSource[player.id];
  if (!stats) return '今季出場なし';
  if (stats.type === 'bat') {
    return `${stats.g}試合 ${battingAverage(stats)} ${stats.hr}本 ${stats.rbi}打点 ${stats.sb}盗塁`;
  }
  const hp = holdPoints(stats);
  const relTag = stats.sv > 0 ? ` ${stats.sv}S` : hp > 0 ? ` ${hp}HP` : '';
  return `${stats.g}登板 ${stats.w}勝${stats.l}敗${relTag} 防${earnedRunAverage(stats)} ${inningsPitched(stats.ip3)}回 ${stats.k}奪三振`;
}

/** 「故障 復帰まで12試合」, or for a pitcher whether he can go in the next game. Fielders
 * carry no fatigue, so they get nothing. */
function workloadLabel(player: Player, restDate: string | null): string | null {
  if ((player.injuryDays ?? 0) > 0) return `故障 復帰まで${player.injuryDays}試合`;
  const availability = availabilityFor(player, restDate);
  return availability ? availabilityDetail(availability) : null;
}

function FormationRow({
  index,
  player,
  subLabel,
  statsSource,
  restDate,
  onSelectPlayer,
}: {
  index: number;
  player: Player;
  subLabel: string;
  statsSource: AccumulatedStats;
  restDate: string | null;
  onSelectPlayer(player: Player): void;
}) {
  const workload = workloadLabel(player, restDate);
  const at = player.isP ? undefined : (player._assignedPos ?? player.pos);
  const ovr = displayOVR(player, at);
  const ovrLabel = ovrLabelAt(player, at);
  return (
    <li className="formation-row">
      <strong aria-hidden="true" className="formation-row__index">
        {index + 1}
      </strong>
      <div className="formation-row__main">
        <button
          type="button"
          className="roster-player-button formation-row__name"
          aria-label={`${player.name}の詳細を表示${player.activeRoster === false ? '、二軍登録中' : ''}`}
          onClick={() => onSelectPlayer(player)}
        >
          {player.name}
        </button>
        <div className="formation-row__sub">
          {subLabel} / {player.age}歳
          {player.activeRoster === false && (
            <span title="二軍に登録されています" className="formation-row__farm">
              二軍
            </span>
          )}
        </div>
        <div className="formation-row__stats">{seasonStatLine(player, statsSource)}</div>
        <div className="formation-row__status">
          {workload && <span>{workload}</span>}
          <PlayerStatusBadges player={player} compact restDate={restDate} />
        </div>
      </div>
      <div className="formation-row__ovr">
        <div
          className={`formation-row__ovr-label ${ovrKindClass(ovrLabel.kind)}`}
          title={OVR_DESCRIPTIONS[ovrLabel.kind]}
        >
          {ovrLabel.label}
        </div>
        <strong className={`formation-row__ovr-value ${ovrKindClass(ovrLabel.kind)}`}>{ovr}</strong>
      </div>
    </li>
  );
}

function FormationList({
  title,
  ariaLabel,
  emptyText,
  rows,
  statsSource,
  restDate,
  onSelectPlayer,
}: {
  title: string;
  ariaLabel: string;
  emptyText: string;
  rows: { player: Player; subLabel: string }[];
  statsSource: AccumulatedStats;
  restDate: string | null;
  onSelectPlayer(player: Player): void;
}) {
  return (
    <Card ariaLabel={ariaLabel}>
      <SectionTitle>{title}</SectionTitle>
      {!rows.length ? (
        <EmptyState>{emptyText}</EmptyState>
      ) : (
        <ol className="formation-list">
          {rows.map(({ player, subLabel }, index) => (
            <FormationRow
              key={player.id}
              index={index}
              player={player}
              subLabel={subLabel}
              statsSource={statsSource}
              restDate={restDate}
              onSelectPlayer={onSelectPlayer}
            />
          ))}
        </ol>
      )}
    </Card>
  );
}

export function TeamFormationOverview({
  lineup,
  rotation,
  bullpenClosers,
  bullpenRelievers,
  statsSource,
  restDate,
  onSelectPlayer,
}: {
  lineup: Player[];
  rotation: Player[];
  bullpenClosers: Player[];
  bullpenRelievers: Player[];
  statsSource: AccumulatedStats;
  /** The club's next game, for whether each pitcher can go in it. */
  restDate: string | null;
  onSelectPlayer(player: Player): void;
}) {
  const bullpenRows = [
    ...bullpenClosers.map((player) => ({ player, subLabel: '抑え' })),
    ...bullpenRelievers.map((player) => ({ player, subLabel: 'リリーフ' })),
  ];

  return (
    <div className="formation-overview">
      <FormationList
        title="打順"
        ariaLabel="現在の打順"
        emptyText="打順に選手がいません。"
        rows={lineup.map((player) => ({
          player,
          subLabel: `${player._isDH ? 'DH' : (player._assignedPos ?? player.pos)}${player.hand.bat ? ` / ${player.hand.bat}打` : ''}`,
        }))}
        statsSource={statsSource}
        restDate={restDate}
        onSelectPlayer={onSelectPlayer}
      />
      <FormationList
        title="先発ローテーション"
        ariaLabel="現在の先発ローテーション"
        emptyText="先発ロールの投手がいません。"
        rows={rotation.map((player) => ({
          player,
          subLabel: `先発 / スタミナ ${Math.round(player.p.stam)}`,
        }))}
        statsSource={statsSource}
        restDate={restDate}
        onSelectPlayer={onSelectPlayer}
      />
      <FormationList
        title="ブルペン"
        ariaLabel="現在のブルペン編成"
        emptyText="ブルペン投手がいません。"
        rows={bullpenRows}
        statsSource={statsSource}
        restDate={restDate}
        onSelectPlayer={onSelectPlayer}
      />
    </div>
  );
}
