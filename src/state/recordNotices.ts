import { TINFO } from '../data';
import {
  calcInterleagueStandings,
  SAWAMURA_CRITERIA,
  SAWAMURA_REQUIRED,
  SEASON_HONOR_LABEL,
} from '../engine';
import type { ScheduleGame, SeasonHonorId, SeasonHonorRecord, TeamKey } from '../engine';
import { paceNoticeId, type SeasonPaceEntry } from './recordPace';
import type { Notice } from './storage';

/** 交流戦 ends: announced on the skip that plays its last game. */
export function createInterleagueNotice(
  before: readonly ScheduleGame[],
  after: ScheduleGame[],
  year: number,
  playerTeam: TeamKey,
  date: string,
): Notice | null {
  const interleague = after.filter((game) => game.isInterleague);
  if (!interleague.length || interleague.some((game) => !game.played)) return null;
  const finishedBefore = before.filter((game) => game.isInterleague).every((game) => game.played);
  if (finishedBefore) return null;
  const standings = calcInterleagueStandings(after);
  const champion = (Object.keys(standings) as TeamKey[]).find((key) => standings[key].rank === 1);
  if (!champion) return null;
  const record = standings[champion];
  const own = standings[playerTeam];
  const won = champion === playerTeam;
  return {
    id: `interleague:${year}`,
    kind: 'race',
    title: won ? `${TINFO[champion].ab} 交流戦優勝！` : `交流戦優勝は${TINFO[champion].n}`,
    body: won
      ? `${record.w}勝${record.l}敗${record.d}分で12球団の頂点に立ちました。`
      : `${TINFO[champion].ab}が${record.w}勝${record.l}敗${record.d}分で制しました。${TINFO[playerTeam].ab}は${own?.rank ?? '-'}位（${own?.w ?? 0}勝${own?.l ?? 0}敗${own?.d ?? 0}分）。`,
    tone: won ? 'good' : 'info',
    date,
    teamKey: won ? playerTeam : champion,
  };
}

/**
 * A followed player (the user's club or a 推し選手) reaching a single-season record pace,
 * once per player, metric and year: not while he was already on pace before this skip,
 * and never while the same notice is still in the list.
 */
export function createPaceNotices(
  before: readonly SeasonPaceEntry[],
  after: readonly SeasonPaceEntry[],
  existing: readonly Notice[],
  year: number,
  playerTeam: TeamKey,
  favorites: readonly string[],
  date: string,
): Notice[] {
  const already = new Set([
    ...before.map((entry) => paceNoticeId(year, entry.playerId, entry.metric)),
    ...existing.map((notice) => notice.id),
  ]);
  return after
    .filter(
      (entry) =>
        !entry.rate &&
        entry.paceText !== null &&
        (entry.teamKey === playerTeam || favorites.includes(entry.playerId)) &&
        !already.has(paceNoticeId(year, entry.playerId, entry.metric)),
    )
    .map((entry) => ({
      id: paceNoticeId(year, entry.playerId, entry.metric),
      kind: 'achievement' as const,
      title: `【記録ペース】${TINFO[entry.teamKey].ab} ${entry.playerName} ${entry.label}がシーズン最多記録ペース`,
      body: `${entry.currentText}（${entry.teamGames}試合消化・ペース${entry.paceText}）。シーズン最多記録は${entry.record.holderName}の${entry.recordText}（${entry.record.year}年）。`,
      tone: 'good' as const,
      date,
      playerId: entry.playerId,
      teamKey: entry.teamKey,
    }));
}

const announce = (honor: SeasonHonorRecord, playerTeam: TeamKey, date: string): Notice => ({
  id: `honor:${honor.year}:${honor.honorId}:${honor.league}:${honor.playerId}`,
  kind: 'achievement',
  title: `【${SEASON_HONOR_LABEL[honor.honorId]}】${TINFO[honor.teamKey].ab} ${honor.playerName}`,
  body: honor.summary,
  tone: honor.teamKey === playerTeam ? 'good' : 'info',
  date,
  playerId: honor.playerId,
  teamKey: honor.teamKey,
});

/** 日本シリーズMVP and the CSファイナルMVPs, when the postseason is recorded. */
export function createPostseasonHonorNotices(
  honors: readonly SeasonHonorRecord[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  return honors.map((honor) => announce(honor, playerTeam, `${year}年 ポストシーズン`));
}

const CROWN_IDS: readonly SeasonHonorId[] = ['tripleCrown', 'pitchingTripleCrown', 'sawamura'];

/** The rare season honors (三冠王, 投手三冠, 沢村賞), and a 沢村賞 nobody qualified for. */
export function createCrownNotices(
  honors: readonly SeasonHonorRecord[],
  vacant: readonly SeasonHonorId[],
  playerTeam: TeamKey,
  year: number,
): Notice[] {
  const date = `${year}年オフ`;
  return [
    ...honors
      .filter((honor) => CROWN_IDS.includes(honor.honorId))
      .map((honor) => announce(honor, playerTeam, date)),
    ...(vacant.includes('sawamura')
      ? [
          {
            id: `honor:${year}:sawamura:vacant`,
            kind: 'achievement' as const,
            title: '沢村賞は該当者なし',
            body: `選考基準${SAWAMURA_CRITERIA.length}項目のうち${SAWAMURA_REQUIRED}項目以上を満たした先発投手がいませんでした。`,
            tone: 'info' as const,
            date,
          },
        ]
      : []),
  ];
}
