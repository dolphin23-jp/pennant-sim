import { TINFO } from '../data';
import {
  rankInterleague,
  SAWAMURA_CRITERIA,
  SAWAMURA_REQUIRED,
  SEASON_HONOR_LABEL,
} from '../engine';
import type {
  InterleagueTiebreak,
  ScheduleGame,
  SeasonHonorId,
  SeasonHonorRecord,
  TeamKey,
} from '../engine';
import { paceNoticeId, type SeasonPaceEntry } from './recordPace';
import type { AnnouncedPace, Notice } from './storage';

/** How a club level on win percentage was ranked above another (rankInterleague). */
const TIEBREAK_TEXT: Record<InterleagueTiebreak, string> = {
  wins: '勝利数で',
  headToHead: '直接対戦の成績で',
  runDifferential: '得失点差で',
  order: '規定の順位で',
};

/** 交流戦 ends: announced on the skip that plays its last game. A title shared on win
 * percentage says what decided it. */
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
  const { standings, tiebreak } = rankInterleague(after);
  const byRank = (rank: number) =>
    (Object.keys(standings) as TeamKey[]).find((key) => standings[key].rank === rank);
  const champion = byRank(1);
  if (!champion) return null;
  const runnerUp = byRank(2);
  const record = standings[champion];
  const own = standings[playerTeam];
  const won = champion === playerTeam;
  const ownLine = `${own?.rank ?? '-'}位（${own?.w ?? 0}勝${own?.l ?? 0}敗${own?.d ?? 0}分）`;
  const overRunnerUp = runnerUp ? tiebreak(champion, runnerUp) : null;
  const overOwn = won ? null : tiebreak(champion, playerTeam);
  const sharedTitle =
    overRunnerUp && runnerUp
      ? `勝率で並んだ${TINFO[runnerUp].press}を${TIEBREAK_TEXT[overRunnerUp]}上回りました。`
      : '';
  return {
    id: `interleague:${year}`,
    kind: 'race',
    title: won ? `${TINFO[champion].press} 交流戦優勝！` : `交流戦優勝は${TINFO[champion].n}`,
    body: won
      ? `${record.w}勝${record.l}敗${record.d}分で12球団の頂点に立ちました。${sharedTitle}`
      : `${TINFO[champion].press}が${record.w}勝${record.l}敗${record.d}分で制しました。${
          overOwn
            ? `${TINFO[playerTeam].press}は勝率で並びましたが、${TIEBREAK_TEXT[overOwn]}及ばず${ownLine}。`
            : `${sharedTitle}${TINFO[playerTeam].press}は${ownLine}。`
        }`,
    tone: won ? 'good' : 'info',
    date,
    teamKey: won ? playerTeam : champion,
  };
}

/**
 * A followed player (the user's club or a 推し選手) reaching a single-season record pace,
 * once per player, metric and year: not while he was already on pace before this skip,
 * never while the same notice is still in the list, and never again once `announced`
 * (the season's announced ids, kept in the save) holds it, however the notice left the list.
 */
export function createPaceNotices(
  before: readonly SeasonPaceEntry[],
  after: readonly SeasonPaceEntry[],
  existing: readonly Notice[],
  year: number,
  playerTeam: TeamKey,
  favorites: readonly string[],
  date: string,
  announced: readonly string[] = [],
): Notice[] {
  const already = new Set([
    ...before.map((entry) => paceNoticeId(year, entry.playerId, entry.metric)),
    ...existing.map((notice) => notice.id),
    ...announced,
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
      title: `【記録ペース】${TINFO[entry.teamKey].press} ${entry.playerName} ${entry.label}がシーズン最多記録ペース`,
      body: `${entry.currentText}（${entry.teamGames}試合消化・ペース${entry.paceText}）。シーズン最多記録は${entry.record.holderName}の${entry.recordText}（${entry.record.year}年）。`,
      tone: 'good' as const,
      date,
      playerId: entry.playerId,
      teamKey: entry.teamKey,
    }));
}

/** The pace notices already announced in `year` (none when the save holds another year's). */
export const announcedPaceIds = (announced: AnnouncedPace | undefined, year: number): string[] =>
  announced?.year === year ? announced.ids : [];

/** The season's announced pace notices with this skip's added. */
export function withAnnouncedPace(
  announced: AnnouncedPace | undefined,
  year: number,
  added: readonly Notice[],
): AnnouncedPace | undefined {
  if (!added.length) return announced;
  const ids = announcedPaceIds(announced, year);
  return { year, ids: [...new Set([...ids, ...added.map((notice) => notice.id)])] };
}

const announce = (honor: SeasonHonorRecord, playerTeam: TeamKey, date: string): Notice => ({
  id: `honor:${honor.year}:${honor.honorId}:${honor.league}:${honor.playerId}`,
  kind: 'achievement',
  title: `【${SEASON_HONOR_LABEL[honor.honorId]}】${TINFO[honor.teamKey].press} ${honor.playerName}`,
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
