// 生まれるライバル関係: rivalries the league's own seasons make — last October's series, a
// season series level after many games, one club beating another again and again — beside the
// few historic cards. Every rivalry carries one factual sentence built from the record.
import { TINFO } from '../data';
import type { GameBoxScore } from './boxScore';
import type { PostseasonSeriesId, PostseasonState } from './postseason';
import type { ScheduleGame, TeamKey } from './types';

/** One finished postseason series, kept on the year's record for next season's rivalries. */
export interface PostseasonSeriesOutcome {
  id: PostseasonSeriesId;
  winner: TeamKey;
  loser: TeamKey;
  /** Wins, the Final Stage leader's one-win advantage included. */
  winnerWins: number;
  loserWins: number;
  /** The Final Stage leader, whose wins include the advantage. */
  advantageTo?: TeamKey;
}

export const POSTSEASON_SERIES_LABEL: Record<PostseasonSeriesId, string> = {
  centralFirst: 'CSファーストステージ',
  pacificFirst: 'CSファーストステージ',
  centralFinal: 'CSファイナルステージ',
  pacificFinal: 'CSファイナルステージ',
  japanSeries: '日本シリーズ',
};

/** The finished series of a postseason, in the order they were played. */
export function postseasonOutcomes(state: PostseasonState | null): PostseasonSeriesOutcome[] {
  if (!state) return [];
  const order: PostseasonSeriesId[] = [
    'centralFirst',
    'pacificFirst',
    'centralFinal',
    'pacificFinal',
    'japanSeries',
  ];
  return order.flatMap((id) => {
    const series = state.series[id];
    if (!series?.finished || !series.winner) return [];
    const firstWon = series.winner === series.first;
    return [
      {
        id,
        winner: series.winner,
        loser: firstWon ? series.second : series.first,
        winnerWins: firstWon ? series.firstWins : series.secondWins,
        loserWins: firstWon ? series.secondWins : series.firstWins,
        ...(series.advantage > 0 ? { advantageTo: series.first } : {}),
      },
    ];
  });
}

/** The few cards with a history of their own: 伝統の一戦 and the derbies of one region. */
export const TRADITIONAL_CARDS: ReadonlyArray<{
  pair: readonly [TeamKey, TeamKey];
  title: string;
}> = [
  { pair: ['giants', 'tigers'], title: '伝統の一戦' },
  { pair: ['swallows', 'giants'], title: '東京ダービー' },
  { pair: ['tigers', 'buffaloes'], title: '関西ダービー' },
  { pair: ['fighters', 'eagles'], title: '北日本ダービー' },
];

export const RIVALRY_BALANCE = {
  /** A season series is 五分 once this many games are played and the wins differ by one. */
  deadlockGames: 10,
  deadlockMargin: 1,
  /** One club is the other's 天敵 after this many games at this share and margin. */
  nemesisGames: 8,
  nemesisShare: 0.7,
  nemesisMargin: 5,
  /** A meeting within this many days before continues a set: only a set's first game
   * carries a lead that does not change from game to game. */
  setGapDays: 3,
} as const;

export type RivalryKind = 'revenge' | 'nemesis' | 'deadlock' | 'tradition';

export interface Rivalry {
  kind: RivalryKind;
  /** A short label for a tag: 雪辱戦, 天敵, 五分の星, 伝統の一戦. */
  title: string;
  /** One sentence of fact from the record; empty for a traditional card, whose words are
   * color (see the sports paper's leads). */
  fact: string;
}

export interface HeadToHead {
  games: number;
  /** Wins of the first club named, and of the second. */
  firstWins: number;
  secondWins: number;
  draws: number;
  /** The date of their latest meeting before the day asked about, or null. */
  lastMeeting: string | null;
}

/**
 * The season series between two clubs, from the games played before `before`. Given a game,
 * the games before it in the schedule are counted instead (a doubleheader's first game comes
 * before its second), and with `through` the game itself too: what a recap of that game says
 * the series stands at. `lastMeeting` is always the latest meeting before the day.
 */
export function headToHead(
  schedule: readonly ScheduleGame[],
  first: TeamKey,
  second: TeamKey,
  before: string,
  game?: { id: string; through?: boolean },
): HeadToHead {
  const record: HeadToHead = { games: 0, firstWins: 0, secondWins: 0, draws: 0, lastMeeting: null };
  const at = game ? schedule.findIndex((entry) => entry.id === game.id) : -1;
  schedule.forEach((entry, index) => {
    if (!entry.played || entry.hs === null || entry.as === null) return;
    const pair =
      (entry.homeKey === first && entry.awayKey === second) ||
      (entry.homeKey === second && entry.awayKey === first);
    if (!pair) return;
    if (entry.date < before && (!record.lastMeeting || entry.date > record.lastMeeting))
      record.lastMeeting = entry.date;
    const counted =
      at < 0
        ? entry.date < before
        : entry.date < before ||
          (entry.date === before && (index < at || (index === at && Boolean(game?.through))));
    if (!counted) return;
    record.games += 1;
    if (entry.hs === entry.as) {
      record.draws += 1;
      return;
    }
    const winner = entry.hs > entry.as ? entry.homeKey : entry.awayKey;
    if (winner === first) record.firstWins += 1;
    else record.secondWins += 1;
  });
  return record;
}

const daysBetween = (earlier: string, later: string) =>
  Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86400000);

const recordText = (wins: number, losses: number, draws: number) =>
  `${wins}勝${losses}敗${draws ? `${draws}分` : ''}`;

export interface RivalryInput {
  homeKey: TeamKey;
  awayKey: TeamKey;
  /** The game's date: the season series counts the games before it. */
  date: string;
  schedule: readonly ScheduleGame[];
  /** Last season's postseason, if it is on record. */
  lastPostseason?: readonly PostseasonSeriesOutcome[] | null;
  /** The game itself: a doubleheader's earlier game counts, and with `through` (a recap of
   * the game) so does this one. */
  game?: { id: string; through?: boolean };
}

/**
 * What makes this meeting more than a game, strongest first: last October's series (雪辱戦),
 * one club's hold over the other (天敵), a season series level after many games (五分の星), or
 * a historic card. A lead that would read the same every game (雪辱戦, the historic cards)
 * comes with a set's first game only.
 */
export function detectRivalries(input: RivalryInput): Rivalry[] {
  const { homeKey, awayKey, date } = input;
  const series = headToHead(input.schedule, homeKey, awayKey, date, input.game);
  const firstOfSet =
    !series.lastMeeting || daysBetween(series.lastMeeting, date) > RIVALRY_BALANCE.setGapDays;
  const rivalries: Rivalry[] = [];

  const october = input.lastPostseason?.find(
    (outcome) =>
      (outcome.winner === homeKey && outcome.loser === awayKey) ||
      (outcome.winner === awayKey && outcome.loser === homeKey),
  );
  if (october && firstOfSet) {
    const winner = TINFO[october.winner].press;
    const loser = TINFO[october.loser].press;
    const advantage = october.advantageTo
      ? `（${TINFO[october.advantageTo].press}のアドバンテージ1勝を含む）`
      : '';
    rivalries.push({
      kind: 'revenge',
      title: '雪辱戦',
      fact: `昨季の${POSTSEASON_SERIES_LABEL[october.id]}では${winner}が${october.winnerWins}勝${october.loserWins}敗${advantage}で${loser}を破った。`,
    });
  }

  const leader = series.firstWins >= series.secondWins ? homeKey : awayKey;
  const leaderWins = Math.max(series.firstWins, series.secondWins);
  const trailerWins = Math.min(series.firstWins, series.secondWins);
  const decided = leaderWins + trailerWins;
  if (
    series.games >= RIVALRY_BALANCE.nemesisGames &&
    leaderWins - trailerWins >= RIVALRY_BALANCE.nemesisMargin &&
    decided > 0 &&
    leaderWins / decided >= RIVALRY_BALANCE.nemesisShare
  ) {
    const trailer = leader === homeKey ? awayKey : homeKey;
    rivalries.push({
      kind: 'nemesis',
      title: '天敵',
      fact: `今季の対戦は${TINFO[leader].press}の${recordText(leaderWins, trailerWins, series.draws)}。${TINFO[trailer].press}は大きく負け越している。`,
    });
  } else if (
    series.games >= RIVALRY_BALANCE.deadlockGames &&
    leaderWins - trailerWins <= RIVALRY_BALANCE.deadlockMargin
  ) {
    rivalries.push({
      kind: 'deadlock',
      title: '五分の星',
      fact:
        leaderWins === trailerWins
          ? `今季の対戦成績は${recordText(leaderWins, trailerWins, series.draws)}の全くの五分。`
          : `今季の対戦は${TINFO[leader].press}の${recordText(leaderWins, trailerWins, series.draws)}と、星一つの差。`,
    });
  }

  const tradition = TRADITIONAL_CARDS.find(
    (card) =>
      (card.pair[0] === homeKey && card.pair[1] === awayKey) ||
      (card.pair[1] === homeKey && card.pair[0] === awayKey),
  );
  if (tradition && firstOfSet)
    rivalries.push({ kind: 'tradition', title: tradition.title, fact: '' });
  return rivalries;
}

/** Each player's clubs by season, from the season records. */
export type FormerClubIndex = ReadonlyMap<
  string,
  ReadonlyArray<{ teamKey: TeamKey; year: number }>
>;

export function formerClubsByPlayer(
  yearlyStats: Record<string, ReadonlyArray<{ playerId: string; teamKey: TeamKey; year: number }>>,
): FormerClubIndex {
  const clubs = new Map<string, Array<{ teamKey: TeamKey; year: number }>>();
  for (const records of Object.values(yearlyStats)) {
    for (const record of records) {
      const list = clubs.get(record.playerId) ?? [];
      list.push({ teamKey: record.teamKey, year: record.year });
      clubs.set(record.playerId, list);
    }
  }
  return clubs;
}

const inningsText = (ip3: number) => `${Math.floor(ip3 / 3)}回${ip3 % 3 ? `${ip3 % 3}/3` : ''}`;

/**
 * 古巣対決: the winner's starter who won, or a hitter with a home run, three hits or three runs
 * batted in, against a club the player played a season for before this one. One sentence of
 * fact, or null.
 */
export function formerClubFact(
  box: Pick<
    GameBoxScore,
    | 'homeKey'
    | 'awayKey'
    | 'homeScore'
    | 'awayScore'
    | 'tie'
    | 'seasonYear'
    | 'batterLines'
    | 'pitcherLines'
  >,
  formerClubs: FormerClubIndex,
): string | null {
  if (box.tie || box.homeScore === box.awayScore) return null;
  const winner = box.homeScore > box.awayScore ? box.homeKey : box.awayKey;
  const loser = winner === box.homeKey ? box.awayKey : box.homeKey;
  const playedFor = (playerId: string) =>
    (formerClubs.get(playerId) ?? []).some(
      (entry) => entry.teamKey === loser && entry.year < box.seasonYear,
    );
  const club = TINFO[loser].press;
  const starter = box.pitcherLines.find(
    (line) => line.teamKey === winner && line.role === 'start' && line.decision === 'W',
  );
  if (starter && playedFor(starter.playerId))
    return `${starter.name}が古巣・${club}を相手に${inningsText(starter.ip3)}${starter.r}失点で白星を挙げた。`;
  const hitter = box.batterLines
    .filter((line) => line.teamKey === winner && playedFor(line.playerId))
    .find((line) => line.hr > 0 || line.h >= 3 || line.rbi >= 3);
  if (!hitter) return null;
  const deed =
    hitter.hr > 0
      ? `${hitter.hr > 1 ? `${hitter.hr}本塁打` : '本塁打'}を放った`
      : hitter.h >= 3
        ? `${hitter.h}安打を放った`
        : `${hitter.rbi}打点を挙げた`;
  return `${hitter.name}が古巣・${club}を相手に${deed}。`;
}
