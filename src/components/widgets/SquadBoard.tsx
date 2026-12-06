import { useMemo, useState } from 'react';

import { ACTIVE_ROSTER_BALANCE, FOREIGN_PLAYER_BALANCE } from '../../data';
import {
  computeExperienceGauge,
  displayOVR,
  farmPlayerLine,
  foreignRegistrationBlocked,
  promotionBlock,
  registrationOpensOn,
  selectFarmPromotionCandidates,
} from '../../engine';
import { buildFarmManagerReport, describeFarmPlayerAppeal } from '../../presentation/prose';
import type { AccumulatedStats, FarmStats, Player, Team } from '../../engine';
import { Button, Card, EmptyState, SectionTitle } from '../ui';
import { Term } from './Term';
import { compactSeasonText } from './playerLines';
import { PlayerStatusBadges } from './PlayerStatusBadges';

function playerOverall(player: Player): number {
  return displayOVR(player, player.isP ? undefined : (player._assignedPos ?? player.pos));
}

const injured = (player: Player) => (player.injuryDays ?? 0) > 0;

/** 5/13 for 2026-05-13. */
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** What a row's button does now: the plain move, a swap with a full 一軍, or nothing. */
type RowAction =
  | { kind: 'toggle' }
  | { kind: 'startSwap' }
  | { kind: 'swapOut' }
  | { kind: 'blocked'; reason: string; ariaReason?: string };

function SquadRow({
  player,
  statsSource,
  farmStats,
  year,
  teamGamesPlayed,
  restDate,
  action,
  dimmed,
  selected,
  onSelectPlayer,
  onAction,
}: {
  player: Player;
  statsSource: AccumulatedStats;
  farmStats: FarmStats;
  year: number;
  teamGamesPlayed: number;
  restDate: string | null;
  action: RowAction;
  dimmed: boolean;
  selected: boolean;
  onSelectPlayer(player: Player): void;
  onAction(player: Player): void;
}) {
  const active = player.activeRoster !== false;
  const firstTeamSt = statsSource[player.id];
  const farmLine =
    !active && !injured(player) ? farmPlayerLine(player, farmStats[player.id]) : null;
  const expGauge =
    active && teamGamesPlayed > 0
      ? computeExperienceGauge(player, firstTeamSt, { line: farmStats[player.id] })
      : null;

  const label =
    action.kind === 'blocked'
      ? action.reason
      : action.kind === 'startSwap'
        ? '入れ替え'
        : action.kind === 'swapOut'
          ? '二軍へ回す'
          : active
            ? '二軍へ'
            : '一軍へ';
  const ariaLabel =
    action.kind === 'blocked'
      ? `${player.name}は${action.ariaReason ?? action.reason}のため一軍へ登録できません`
      : action.kind === 'startSwap'
        ? `${player.name}を一軍へ。入れ替える一軍選手を選ぶ`
        : action.kind === 'swapOut'
          ? `${player.name}を二軍へ回して入れ替え`
          : active
            ? `${player.name}を二軍へ登録`
            : `${player.name}を一軍へ登録`;
  return (
    <div
      className={`squad-row${dimmed ? ' squad-row--dimmed' : ''}${selected ? ' squad-row--selected' : ''}`}
    >
      <div className="squad-row__main">
        <div className="squad-row__title-line">
          {player.jerseyNumber !== undefined && (
            <span className="jersey-pill">#{player.jerseyNumber}</span>
          )}
          <button
            type="button"
            className="roster-player-button squad-row__name"
            aria-label={`${player.name}の詳細を表示`}
            onClick={() => onSelectPlayer(player)}
          >
            {player.name}
          </button>
        </div>
        <div className="squad-row__sub">
          {player.isP ? player.role : (player._assignedPos ?? player.pos)} ・ {player.age}歳 ・ OVR{' '}
          {playerOverall(player)}
        </div>
        <div className="squad-row__stats">
          {injured(player)
            ? `故障 復帰まで${player.injuryDays}試合`
            : farmLine
              ? `${farmLine.compactLine}${(firstTeamSt?.g ?? 0) > 0 ? ` ／ 一軍 ${compactSeasonText(player, statsSource)}` : ''}`
              : compactSeasonText(player, statsSource)}
        </div>
        <div className="squad-row__badges">
          {farmLine?.isHotAppeal && farmLine.appealLabel && (
            <span
              className="farm-appeal-chip"
              title={describeFarmPlayerAppeal(player, farmLine, year)}
            >
              🔥 {farmLine.appealLabel}
            </span>
          )}
          {expGauge &&
            expGauge.isYouthEligible &&
            (expGauge.growthBoostPct > 0 || expGauge.hasClearedBreakthrough) && (
              <span
                className={`exp-gauge-chip${expGauge.hasClearedBreakthrough ? ' exp-gauge-chip--cleared' : ''}`}
                title={expGauge.nextMilestoneLabel}
              >
                実戦成長+{expGauge.growthBoostPct}%
                {expGauge.hasClearedBreakthrough ? '・上限突破済' : ''}
              </span>
            )}
          <PlayerStatusBadges player={player} compact restDate={restDate} />
        </div>
      </div>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-pressed={action.kind === 'startSwap' ? selected : undefined}
        disabled={action.kind === 'blocked' || dimmed}
        onClick={() => onAction(player)}
        className={`squad-row__toggle${active && action.kind === 'toggle' ? ' squad-row__toggle--demote' : ''}${action.kind === 'swapOut' ? ' squad-row__toggle--swap' : ''}`}
      >
        {selected ? '選択中' : label}
      </button>
    </div>
  );
}

function SquadColumn({
  id,
  title,
  players,
  emptyText,
  rowState,
  statsSource,
  farmStats,
  year,
  teamGamesPlayed,
  restDate,
  onSelectPlayer,
  onAction,
}: {
  id?: string;
  title: string;
  players: Player[];
  emptyText: string;
  rowState(player: Player): { action: RowAction; dimmed: boolean; selected: boolean };
  statsSource: AccumulatedStats;
  farmStats: FarmStats;
  year: number;
  teamGamesPlayed: number;
  restDate: string | null;
  onSelectPlayer(player: Player): void;
  onAction(player: Player): void;
}) {
  return (
    <div id={id}>
      <div className="squad-column__head">
        <span className="squad-column__title">{title}</span>
        <span className="squad-column__count">{players.length}名</span>
      </div>
      {!players.length ? (
        <EmptyState>{emptyText}</EmptyState>
      ) : (
        <div className="squad-column__grid">
          {players.map((player) => (
            <SquadRow
              key={player.id}
              player={player}
              statsSource={statsSource}
              farmStats={farmStats}
              year={year}
              teamGamesPlayed={teamGamesPlayed}
              restDate={restDate}
              {...rowState(player)}
              onSelectPlayer={onSelectPlayer}
              onAction={onAction}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function SquadBoard({
  team,
  statsSource,
  farmStats = {},
  moveDate = null,
  year = 2026,
  teamGamesPlayed = 0,
  restDate,
  onSelectPlayer,
  onToggleActive,
  onSwap,
  onAutoAssign,
}: {
  team: Team;
  /** This season's stats for the line under each name. */
  statsSource: AccumulatedStats;
  /** This season's farm games (二軍成績). */
  farmStats?: FarmStats;
  /** The day a move made now counts from (the next game, in season; null when moves are
   * free): a player sent down less than ten days before it cannot come up. */
  moveDate?: string | null;
  year?: number;
  teamGamesPlayed?: number;
  /** The next game's date, for how rested each 一軍 pitcher is. */
  restDate: string | null;
  onSelectPlayer(player: Player): void;
  onToggleActive(player: Player): void;
  /** With the 一軍 full: register `promoted` and send `demoted` down in one move. */
  onSwap(promoted: Player, demoted: Player): void;
  /** Let the AI register the 一軍 as CPU clubs do. */
  onAutoAssign?(): void;
}) {
  const [swapInId, setSwapInId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const grouped = useMemo(() => {
    const byActive = (players: Player[]) => ({
      active: players
        .filter((player) => player.activeRoster !== false)
        .sort((first, second) => playerOverall(second) - playerOverall(first)),
      inactive: players
        .filter((player) => player.activeRoster === false)
        .sort((first, second) => playerOverall(second) - playerOverall(first)),
    });
    return {
      fielders: byActive(team.fielders),
      pitchers: byActive(team.pitchers),
    };
  }, [team.fielders, team.pitchers]);

  const activeTotal = grouped.pitchers.active.length + grouped.fielders.active.length;
  const full = activeTotal >= ACTIVE_ROSTER_BALANCE.limit;
  const swapIn = full
    ? ([...grouped.pitchers.inactive, ...grouped.fielders.inactive].find(
        (player) => player.id === swapInId,
      ) ?? null)
    : null;

  const rowState = (player: Player) => {
    const active = player.activeRoster !== false;
    if (swapIn) {
      // Swapping: only 一軍 players of the same kind can make room, and for a foreign player
      // over the 一軍 limit, only one who takes the foreign place with them.
      const candidate =
        active && player.isP === swapIn.isP && !foreignRegistrationBlocked(team, swapIn, player.id);
      return {
        action: (candidate ? { kind: 'swapOut' } : { kind: 'toggle' }) as RowAction,
        dimmed: !candidate && player.id !== swapIn.id,
        selected: player.id === swapIn.id,
      };
    }
    const block = active ? null : promotionBlock(player, moveDate);
    if (block?.kind === 'injured')
      return {
        action: { kind: 'blocked', reason: '故障中' } as RowAction,
        dimmed: false,
        selected: false,
      };
    if (block?.kind === 'reregistration')
      return {
        action: {
          kind: 'blocked',
          reason: `${shortDate(block.opensOn)}から`,
          ariaReason: `登録抹消から10日たっていない（${shortDate(block.opensOn)}から登録可）`,
        } as RowAction,
        dimmed: false,
        selected: false,
      };
    if (!active && !full && foreignRegistrationBlocked(team, player))
      return {
        action: {
          kind: 'blocked',
          reason: '外国人枠',
          ariaReason: `一軍の外国人枠（${FOREIGN_PLAYER_BALANCE.activeLimit}人、投手か野手だけで${FOREIGN_PLAYER_BALANCE.activeLimit}人は不可）が埋まっている`,
        } as RowAction,
        dimmed: false,
        selected: false,
      };
    if (!active && full)
      return { action: { kind: 'startSwap' } as RowAction, dimmed: false, selected: false };
    return { action: { kind: 'toggle' } as RowAction, dimmed: false, selected: false };
  };

  const handleAction = (player: Player) => {
    if (swapIn && player.id === swapIn.id) {
      setSwapInId(null);
      return;
    }
    const { action } = rowState(player);
    if (action.kind === 'startSwap') {
      setSwapInId(player.id);
      setMessage('');
      // The 一軍 players who can make room are listed above the 二軍 column.
      window.requestAnimationFrame(() =>
        document
          .getElementById(`squad-active-${player.isP ? 'pitchers' : 'fielders'}`)
          ?.scrollIntoView({ block: 'start' }),
      );
      return;
    }
    // In season a player sent down comes back ten days later at the earliest.
    const backOn = moveDate ? registrationOpensOn({ ...player, demotedOn: moveDate }) : null;
    const backNote = backOn ? `（再登録は${shortDate(backOn)}から）` : '';
    if (action.kind === 'swapOut' && swapIn) {
      onSwap(swapIn, player);
      setSwapInId(null);
      setMessage(
        `${swapIn.name}（一軍へ） ⇄ ${player.name}（二軍へ）を入れ替えました。${backNote}`,
      );
      return;
    }
    if (action.kind === 'toggle') {
      onToggleActive(player);
      setMessage(
        player.activeRoster === false
          ? `${player.name}を一軍に登録しました。`
          : `${player.name}を二軍に回しました。${backNote}`,
      );
    }
  };

  const farmRecommendations = useMemo(
    () => selectFarmPromotionCandidates(team, farmStats, 3),
    [team, farmStats],
  );
  const farmManagerNote = useMemo(
    () => buildFarmManagerReport(farmRecommendations, year, teamGamesPlayed),
    [farmRecommendations, year, teamGamesPlayed],
  );

  const columns = (group: 'fielders' | 'pitchers', label: string) => (
    <div>
      <div className="squad-board__group-title">{label}</div>
      <div className="squad-board__columns">
        <SquadColumn
          id={`squad-active-${group}`}
          title="一軍"
          players={grouped[group].active}
          emptyText={`一軍登録の${label}がいません。`}
          rowState={rowState}
          statsSource={statsSource}
          farmStats={farmStats}
          year={year}
          teamGamesPlayed={teamGamesPlayed}
          restDate={restDate}
          onSelectPlayer={onSelectPlayer}
          onAction={handleAction}
        />
        <SquadColumn
          title="二軍"
          players={grouped[group].inactive}
          emptyText={`二軍登録の${label}はいません。`}
          rowState={rowState}
          statsSource={statsSource}
          farmStats={farmStats}
          year={year}
          teamGamesPlayed={teamGamesPlayed}
          restDate={restDate}
          onSelectPlayer={onSelectPlayer}
          onAction={handleAction}
        />
      </div>
    </div>
  );

  return (
    <Card ariaLabel="一軍・二軍の登録状況" className="squad-board">
      <SectionTitle>一軍・二軍の登録</SectionTitle>
      <div className="squad-board__lead">
        選手のボタンで一軍・二軍を切り替えます。一軍登録は{ACTIVE_ROSTER_BALANCE.limit}
        人までです。開幕時とおまかせ進行中は、投手{ACTIVE_ROSTER_BALANCE.pitchers}
        人・野手{ACTIVE_ROSTER_BALANCE.limit - ACTIVE_ROSTER_BALANCE.pitchers}
        人を自動で登録します。一軍に登録できる外国人選手は{FOREIGN_PLAYER_BALANCE.activeLimit}
        人までで、投手だけ・野手だけで{FOREIGN_PLAYER_BALANCE.activeLimit}
        人にはできません。CPU球団は毎週、故障者の抹消と入れ替えを行い、二軍で結果を出した選手を引き上げます。シーズン中に一軍登録を抹消した選手は、10日間は再登録できません。故障明けの選手は二軍戦で数試合の調整（リハビリ）を経てから戻るのが通例です。
      </div>
      {farmManagerNote && farmRecommendations.length > 0 && (
        <div className="farm-report-banner" aria-label="二軍監督・昇格推薦レポート">
          <div className="farm-report-banner__text">{farmManagerNote}</div>
          <div className="farm-report-banner__chips">
            {farmRecommendations.map(({ player, line }) => (
              <button
                key={player.id}
                type="button"
                className="farm-report-banner__chip"
                onClick={() => onSelectPlayer(player)}
              >
                {player.jerseyNumber !== undefined && <span>#{player.jerseyNumber} </span>}
                <strong>{player.name}</strong>
                <span>（{line.compactLine}）</span>
                {line.isHotAppeal && <span className="farm-appeal-dot">🔥好調</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        aria-live="polite"
        className={`squad-board__count${full ? ' squad-board__count--full' : ''}`}
      >
        <Term id="activeRoster">一軍登録</Term> {activeTotal}/{ACTIVE_ROSTER_BALANCE.limit}人（投手
        {grouped.pitchers.active.length}・野手{grouped.fielders.active.length}）
      </div>
      {full && !swapIn && (
        <p className="squad-board__full">
          一軍は満員です（{activeTotal}/{ACTIVE_ROSTER_BALANCE.limit}
          ）。二軍の選手の「入れ替え」を押してから、代わりに二軍へ回す一軍選手を選んでください。
        </p>
      )}
      {swapIn && (
        <div className="squad-board__swap" role="status">
          <span>
            <strong>{swapIn.name}</strong>
            と入れ替えて二軍へ回す一軍の{swapIn.isP ? '投手' : '野手'}を選んでください。
          </span>
          <Button
            onClick={() => setSwapInId(null)}
            color="var(--color-surface-muted)"
            ariaLabel="入れ替えをやめる"
          >
            やめる
          </Button>
        </div>
      )}
      {message && !swapIn && (
        <p className="squad-board__message" role="status">
          {message}
        </p>
      )}
      {onAutoAssign && (
        <div className="squad-board__auto">
          <Button
            onClick={() => {
              setSwapInId(null);
              setMessage('AIの判断で一軍登録を組み直しました。');
              onAutoAssign();
            }}
            ariaLabel="AIの判断で一軍登録を組み直す"
          >
            AIで一軍を登録
          </Button>
          <span className="squad-board__auto-note">
            故障者を外し、先発6・抑え2を含む投手
            {ACTIVE_ROSTER_BALANCE.pitchers}人と野手
            {ACTIVE_ROSTER_BALANCE.limit - ACTIVE_ROSTER_BALANCE.pitchers}人を選びます。
          </span>
        </div>
      )}
      <div className="squad-board__groups">
        {columns('fielders', '野手')}
        {columns('pitchers', '投手')}
      </div>
    </Card>
  );
}
