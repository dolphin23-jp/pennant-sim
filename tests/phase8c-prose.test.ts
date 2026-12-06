// 8c 文章: the season series a recap states counts the game itself (a doubleheader's first
// game counts for the second), the standings lines compare the club with the place they
// name, Opening Day's 「悲願」 reads the club's titles, and the CS first stage is not 一発勝負.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC } from '../src/data';
import {
  headToHead,
  type PostseasonState,
  type ScheduleGame,
  type StandingRecord,
  type TeamKey,
} from '../src/engine';
import {
  buildPennantRaceNarration,
  describePostseasonStageOutlook,
} from '../src/presentation/prose';

function game(
  id: string,
  date: string,
  homeKey: TeamKey,
  awayKey: TeamKey,
  score: [number, number] | null,
): ScheduleGame {
  return {
    id,
    date,
    homeKey,
    awayKey,
    played: score !== null,
    hs: score ? score[0] : null,
    as: score ? score[1] : null,
  } as ScheduleGame;
}

test('a recap counts the game itself; a doubleheader’s second game counts the first', () => {
  const schedule = [
    game('g1', '2026-05-01', 'giants', 'tigers', [3, 1]),
    game('g2', '2026-05-02', 'giants', 'tigers', [2, 4]),
    // A doubleheader on the 3rd.
    game('g3', '2026-05-03', 'giants', 'tigers', [5, 0]),
    game('g4', '2026-05-03', 'giants', 'tigers', [1, 2]),
  ];
  // The preview of the doubleheader's second game: three games before it, the first of the
  // day included.
  const preview = headToHead(schedule, 'giants', 'tigers', '2026-05-03', { id: 'g4' });
  assert.deepEqual([preview.firstWins, preview.secondWins], [2, 1]);
  // Its recap: the game itself too, as the 星取表 shows it.
  const recap = headToHead(schedule, 'giants', 'tigers', '2026-05-03', {
    id: 'g4',
    through: true,
  });
  assert.deepEqual([recap.firstWins, recap.secondWins], [2, 2]);
  // The last meeting before the day, for "the first game of a set".
  assert.equal(recap.lastMeeting, '2026-05-02');
  // Without a game, the date alone: the day's games are not counted.
  const byDate = headToHead(schedule, 'giants', 'tigers', '2026-05-03');
  assert.deepEqual([byDate.firstWins, byDate.secondWins], [1, 1]);
});

/** A league's standings with the user's club at `rank`, the others in order around it. */
function standingsWith(
  league: readonly TeamKey[],
  rows: Array<{ w: number; l: number; gb: string }>,
): Record<TeamKey, StandingRecord> {
  const standings = {} as Record<TeamKey, StandingRecord>;
  league.forEach((teamKey, index) => {
    const row = rows[index]!;
    standings[teamKey] = { ...row, d: 0, rs: 0, ra: 0, g: row.w + row.l, rank: index + 1 };
  });
  return standings;
}

/** Played games enough to be past the season's opening weeks, and one still to play. */
function midSeason(teamKey: TeamKey, played: number, month: string): ScheduleGame[] {
  return [
    ...Array.from({ length: played }, (_, index) =>
      game(`p${index}`, `2026-04-0${(index % 9) + 1}`, teamKey, 'hawks', [1, 0]),
    ),
    game('next', `2026-${month}-10`, teamKey, 'hawks', null),
  ];
}

test('the 4th club is measured against 3rd; a distant 2nd is not 射程圏', () => {
  const league = CENTRAL;
  const fourth = league[3]!;
  const failures: string[] = [];
  for (const [w, l] of [
    [40, 44],
    [42, 42],
    [44, 41],
    [39, 45],
  ] as const)
    for (const played of [30, 45, 60, 75, 90])
      for (const month of ['05', '06', '07', '08']) {
        const standings = standingsWith(league, [
          { w: w + 10, l: l - 10, gb: '-' },
          { w: w + 6, l: l - 6, gb: '4.0' },
          { w: w + 2, l: l - 2, gb: '8.0' },
          { w, l, gb: '10.0' },
          { w: w - 2, l: l + 2, gb: '12.0' },
          { w: w - 4, l: l + 4, gb: '14.0' },
        ]);
        const { headline, detail } = buildPennantRaceNarration({
          playerTeam: fourth,
          standings,
          schedule: midSeason(fourth, played, month),
          year: 2026,
        });
        const text = `${headline} ${detail}`;
        if (/3位背中|位背中/.test(text)) failures.push(`の missing: ${text}`);
        if (text.includes('3位・') && !text.includes('2.0ゲーム'))
          failures.push(`3rd named with another gap: ${text}`);
        if (/射程圏/.test(detail)) failures.push(`射程圏 two games behind 3rd: ${detail}`);
        if (w >= l && /借金|勝率5割復帰/.test(detail)) failures.push(`${w}-${l}: ${detail}`);
      }
  assert.deepEqual(failures.slice(0, 5), []);

  // 2nd, 12 games behind: not ピタリ, not 射程圏, not 視界良好.
  const second = league[1]!;
  for (const played of [30, 45, 60, 75, 90])
    for (const month of ['05', '06', '07', '08']) {
      const standings = standingsWith(
        [second, league[0]!, ...league.slice(2)],
        [
          { w: 60, l: 30, gb: '-' },
          { w: 48, l: 42, gb: '12.0' },
          { w: 45, l: 45, gb: '15.0' },
          { w: 44, l: 46, gb: '16.0' },
          { w: 40, l: 50, gb: '20.0' },
          { w: 38, l: 52, gb: '22.0' },
        ],
      );
      // The user's club is listed first above but ranks 2nd.
      standings[second] = { ...standings[second]!, w: 48, l: 42, gb: '12.0', rank: 2 };
      standings[league[0]!] = { ...standings[league[0]!]!, w: 60, l: 30, gb: '-', rank: 1 };
      const { detail } = buildPennantRaceNarration({
        playerTeam: second,
        standings,
        schedule: midSeason(second, played, month),
        year: 2026,
      });
      assert.doesNotMatch(detail, /ピタリ|射程圏|視界良好|首位奪取/, detail);
    }
});

test('Opening Day calls the title 悲願 only for a club a decade without one', () => {
  const league = PACIFIC;
  const club = league[0]!;
  const standings = standingsWith(
    league,
    league.map(() => ({ w: 0, l: 0, gb: '-' })),
  );
  const schedule = [game('open', '2026-03-27', club, 'hawks', null)];
  const headlines = (lastTitleYear: number | null | undefined) =>
    Array.from({ length: 40 }, (_, index) => 2026 + index).map(
      (year) =>
        buildPennantRaceNarration({
          playerTeam: club,
          standings,
          schedule,
          year,
          ...(lastTitleYear === undefined ? {} : { lastTitleYear: lastTitleYear ?? null }),
        }).headline,
    );
  // Last year's champions defend the title; nothing on record says nothing.
  for (let year = 2026; year < 2066; year += 1) {
    const { headline } = buildPennantRaceNarration({
      playerTeam: club,
      standings,
      schedule,
      year,
      lastTitleYear: year - 1,
    });
    assert.doesNotMatch(headline, /悲願/, headline);
  }
  for (const headline of headlines(undefined)) assert.doesNotMatch(headline, /悲願/, headline);
  // Never champions: 悲願 can come up.
  assert.ok(headlines(null).some((headline) => headline.includes('悲願')));
});

test('the CS first stage is a best-of-three, not 一発勝負', () => {
  const series = (first: TeamKey, second: TeamKey) => ({
    first,
    second,
    games: [],
    firstWins: 0,
    secondWins: 0,
    finished: false,
    winner: null,
  });
  for (let year = 2026; year < 2046; year += 1) {
    const state = {
      year,
      central: [...CENTRAL],
      pacific: [...PACIFIC],
      series: {
        centralFirst: series(CENTRAL[1]!, CENTRAL[2]!),
        pacificFirst: series(PACIFIC[1]!, PACIFIC[2]!),
      },
    } as unknown as PostseasonState;
    const { tag, body } = describePostseasonStageOutlook(state, null);
    assert.match(tag, /ファーストステージ/);
    assert.doesNotMatch(body, /一発勝負/, body);
  }
});
