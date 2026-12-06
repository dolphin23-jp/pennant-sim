import { TINFO } from '../data';
import {
  ALL_STAR_LEAGUE_LABEL,
  ALL_STAR_LEAGUE_SHORT,
  ALL_STAR_LEAGUES,
  ALL_STAR_SELECTION_LABEL,
  allStarBreak,
  allStarPositionLabel,
  allStarSeed,
  playAllStar,
  type AllStarGameRecord,
  type AllStarRecord,
  type AllStarSelection,
  type AllStarSelectionKind,
  type CalendarBreakHook,
  type GamePlayLog,
  type League,
  type ScheduleGame,
  type TeamKey,
} from '../engine';
import type { Notice } from './storage';

/**
 * The All-Star game in the season's flow: once a year, the first advance that reaches the
 * break plays it (the skips and おまかせ alike, see applySkip), and its notices.
 */

export interface AllStarSeasonState {
  worldId: string;
  season: { year: number; schedule: ScheduleGame[] };
  allStarHistory?: AllStarRecord[];
}

/** Whether this season's All-Star game is still to come: none recorded yet, and no game on
 * or after its date played (a save from before the feature that is already past the break
 * simply has none that year). */
export function pendingAllStarDate(current: AllStarSeasonState): string | null {
  const year = current.season.year;
  if ((current.allStarHistory ?? []).some((record) => record.year === year)) return null;
  const date = allStarBreak(current.season.schedule)?.gameDates[0];
  if (!date) return null;
  return current.season.schedule.some((game) => game.played && game.date >= date) ? null : date;
}

/**
 * The hook that plays this season's All-Star game when a skip crosses the break, and the
 * record it produced (null until then, or when the skip stops short of the break). A failure
 * is logged and leaves the season to go on without it.
 */
export function allStarBreakHook(current: AllStarSeasonState): {
  hook: CalendarBreakHook;
  record(): AllStarRecord | null;
  /** 8a: the games' play-by-play, to watch them (kept in memory, not in the save). */
  playLogs(): GamePlayLog[];
} | null {
  const date = pendingAllStarDate(current);
  const days = allStarBreak(current.season.schedule);
  if (!date || !days) return null;
  const year = current.season.year;
  let record: AllStarRecord | null = null;
  const logs: GamePlayLog[] = [];
  return {
    hook: {
      date,
      run({ teams, seasonStats, schedule }) {
        try {
          record = playAllStar({
            year,
            teams,
            stats: seasonStats,
            teamGames: (schedule.filter((game) => game.played).length * 2) / 12,
            seed: allStarSeed(current.worldId, year),
            dates: days.gameDates,
            onPlayLog: (log) => logs.push(log),
          });
        } catch (error) {
          console.error('The All-Star game could not be played', error);
        }
      },
    },
    record: () => record,
    playLogs: () => (record ? logs : []),
  };
}

const monthDay = (date: string): string => {
  const [, month, day] = date.split('-').map(Number);
  return `${month}月${day}日`;
};

/** 「パ 5-2 セ」: the winner first, or the visitors first in a tie. */
export function allStarScoreText(game: AllStarGameRecord): string {
  const homeFirst = game.homeScore > game.awayScore;
  const [first, second] = homeFirst
    ? ([game.home, game.away] as const)
    : ([game.away, game.home] as const);
  const [firstScore, secondScore] = homeFirst
    ? [game.homeScore, game.awayScore]
    : [game.awayScore, game.homeScore];
  return `${ALL_STAR_LEAGUE_SHORT[first]} ${firstScore}-${secondScore} ${ALL_STAR_LEAGUE_SHORT[second]}`;
}

/** 「セ・リーグが2連勝」「セ・パ1勝1敗」「パ・リーグが1勝1分」「2試合とも引き分け」. */
export function allStarSeriesText(record: AllStarRecord): string {
  const wins: Record<League, number> = { central: 0, pacific: 0 };
  let ties = 0;
  for (const game of record.games) {
    if (game.homeScore === game.awayScore) ties += 1;
    else wins[game.homeScore > game.awayScore ? game.home : game.away] += 1;
  }
  const tied = ties ? `${ties}分` : '';
  if (wins.central && wins.pacific)
    return `セ${wins.central}勝・パ${wins.pacific}勝${ties ? `・${ties}分` : ''}`;
  const leader = ALL_STAR_LEAGUES.find((league) => wins[league] > 0);
  if (!leader) return ties > 1 ? `${ties}試合とも引き分け` : ties ? '引き分け' : '試合なし';
  return ties || wins[leader] === 1
    ? `${ALL_STAR_LEAGUE_LABEL[leader]}が${wins[leader]}勝${tied}`
    : `${ALL_STAR_LEAGUE_LABEL[leader]}が${wins[leader]}連勝`;
}

function selectionBody(entries: AllStarSelection[]): string {
  const kinds: AllStarSelectionKind[] = ['fan', 'players', 'manager'];
  return kinds
    .map((kind) => {
      const picked = entries.filter((entry) => entry.kind === kind);
      return picked.length
        ? `${ALL_STAR_SELECTION_LABEL[kind]}：${picked
            .map((entry) => `${entry.name}（${allStarPositionLabel(entry.position)}）`)
            .join('、')}。`
        : '';
    })
    .join('');
}

/** The user's players' best showings over both games, at most three: hits and runs
 * driven in, or scoreless innings. */
function ownMoments(record: AllStarRecord, playerTeam: TeamKey): string[] {
  const batting = new Map<
    string,
    { name: string; ab: number; h: number; hr: number; rbi: number }
  >();
  const pitching = new Map<string, { name: string; outs: number; runs: number; k: number }>();
  for (const game of record.games) {
    for (const line of game.batterLines.filter((entry) => entry.teamKey === playerTeam)) {
      const total = batting.get(line.playerId) ?? { name: line.name, ab: 0, h: 0, hr: 0, rbi: 0 };
      batting.set(line.playerId, {
        ...total,
        ab: total.ab + line.ab,
        h: total.h + line.h,
        hr: total.hr + line.hr,
        rbi: total.rbi + line.rbi,
      });
    }
    for (const line of game.pitcherLines.filter((entry) => entry.teamKey === playerTeam)) {
      const total = pitching.get(line.playerId) ?? { name: line.name, outs: 0, runs: 0, k: 0 };
      pitching.set(line.playerId, {
        ...total,
        outs: total.outs + line.ip3,
        runs: total.runs + line.r,
        k: total.k + line.k,
      });
    }
  }
  const moments = [
    ...[...batting.values()]
      .filter((line) => line.h > 0 || line.rbi > 0)
      .map((line) => ({
        weight: line.hr * 4 + line.rbi * 2 + line.h,
        text: `${line.name} ${line.ab}打数${line.h}安打${line.hr ? `${line.hr}本塁打` : ''}${line.rbi ? `${line.rbi}打点` : ''}`,
      })),
    ...[...pitching.values()]
      .filter((line) => line.outs >= 3 && line.runs === 0)
      .map((line) => ({
        weight: 1 + line.outs / 3 + line.k * 0.5,
        text: `${line.name} ${Math.floor(line.outs / 3)}回無失点`,
      })),
  ];
  return moments
    .sort((first, second) => second.weight - first.weight)
    .slice(0, 3)
    .map((entry) => entry.text);
}

/**
 * What the user hears about the All-Star game: an MVP from his club or among his 推し選手,
 * the two results, who of his club was selected and how, and his 推し選手 from other clubs.
 */
export function createAllStarNotices(
  record: AllStarRecord,
  playerTeam: TeamKey,
  favorites: readonly string[],
): Notice[] {
  const year = record.year;
  const lastDate = record.games[record.games.length - 1]?.date ?? `${year}年`;
  const roster = ALL_STAR_LEAGUES.flatMap((league) => record.leagues[league].roster);
  const own = roster.filter((entry) => entry.teamKey === playerTeam);
  const followed = roster.filter(
    (entry) => entry.teamKey !== playerTeam && favorites.includes(entry.playerId),
  );
  const notices: Notice[] = [];
  for (const game of record.games) {
    const mvp = game.mvp;
    if (!mvp || (mvp.teamKey !== playerTeam && !favorites.includes(mvp.playerId))) continue;
    notices.push({
      id: `all-star:${year}:mvp:${game.number}`,
      kind: 'achievement',
      title: `${mvp.name}がオールスター第${game.number}戦のMVP`,
      body: `${monthDay(game.date)}、${allStarScoreText(game)}。${mvp.summary}の活躍で選ばれました。`,
      tone: 'good',
      date: game.date,
      playerId: mvp.playerId,
      teamKey: mvp.teamKey,
    });
  }
  if (record.games.length) {
    const moments = ownMoments(record, playerTeam);
    notices.push({
      id: `all-star:${year}:results`,
      kind: 'game',
      title: `オールスターゲーム ${allStarSeriesText(record)}`,
      body: [
        record.games
          .map(
            (game) =>
              `第${game.number}戦 ${allStarScoreText(game)}${game.mvp ? `（MVP ${game.mvp.name}・${TINFO[game.mvp.teamKey].press}）` : ''}`,
          )
          .join('、'),
        '。',
        moments.length ? `${TINFO[playerTeam].press}勢は${moments.join('、')}。` : '',
      ].join(''),
      tone: 'info',
      date: lastDate,
      teamKey: playerTeam,
    });
  }
  if (own.length)
    notices.push({
      id: `all-star:${year}:selected:${playerTeam}`,
      kind: 'achievement',
      title: `オールスターに${TINFO[playerTeam].press}から${own.length}人が出場`,
      body: selectionBody(own),
      tone: 'good',
      date: record.games[0]?.date ?? lastDate,
      teamKey: playerTeam,
      ...(own.length === 1 ? { playerId: own[0]!.playerId } : {}),
    });
  if (followed.length)
    notices.push({
      id: `all-star:${year}:favorites`,
      kind: 'achievement',
      title:
        followed.length === 1
          ? `推しの${followed[0]!.name}がオールスターに出場`
          : `推し選手${followed.length}人がオールスターに出場`,
      body: followed
        .map(
          (entry) =>
            `${entry.name}（${TINFO[entry.teamKey].press}・${ALL_STAR_SELECTION_LABEL[entry.kind]}）`,
        )
        .join('、'),
      tone: 'good',
      date: record.games[0]?.date ?? lastDate,
      ...(followed.length === 1
        ? { playerId: followed[0]!.playerId, teamKey: followed[0]!.teamKey }
        : {}),
    });
  return notices;
}
