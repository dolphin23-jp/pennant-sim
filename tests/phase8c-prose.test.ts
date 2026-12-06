// 8c 文章: the season series a recap states counts the game itself (a doubleheader's first
// game counts for the second), the standings lines compare the club with the place they
// name, Opening Day's 「悲願」 reads the club's titles, and the CS first stage is not 一発勝負.
// The directory's names need the record they claim, another club's award is league news,
// a special ability reads what it does for a pitcher, and a notice names a club in full.
// The dream nine praises the best at a slot as a legend only with a legend's record.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CENTRAL, PACIFIC, SPECIAL_DESCRIPTIONS, TINFO, specialDescription } from '../src/data';
import {
  headToHead,
  initTeams,
  type Player,
  type PlayerSeasonRecord,
  type PlayerStats,
  type PostseasonState,
  type ScheduleGame,
  type StandingRecord,
  type TeamKey,
} from '../src/engine';
import {
  buildDreamNineCaption,
  buildPennantRaceNarration,
  buildPlayerDirectoryBlurb,
  buildPlayerEpithet,
  describePostseasonStageOutlook,
} from '../src/presentation/prose';
import { createAchievementNotices, isLeagueNotice } from '../src/state/notices';
import { createCrownNotices } from '../src/state/recordNotices';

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

// 8c 名鑑・通知・特殊能力・球団名 (6章14〜17).

function withParams(player: Player, params: Partial<Player['p']>): Player {
  return { ...player, p: { ...player.p, ...params }, draftRound: 1, signedVia: undefined };
}

function battingSeason(player: Player, year: number, hr: number, avg: number): PlayerSeasonRecord {
  const ab = 480;
  return {
    playerId: player.id,
    playerName: player.name,
    year,
    age: 27,
    teamKey: 'giants',
    teamName: '読売ジャイアンツ',
    teamAbbreviation: '巨人',
    isPitcher: false,
    ovr: 70,
    params: player.p,
    stats: {
      type: 'bat',
      name: player.name,
      g: 140,
      pa: 540,
      ab,
      h: Math.round(ab * avg),
      hr,
      rbi: 60,
    } as PlayerStats,
  };
}

const CROWN_NAMES = /三冠級|怪物主砲|最強クリーンアップ/;
const SLUGGER_NAMES = /和製大砲|ホームランアーチスト|豪快主砲/;
const COMMAND_NAMES = /精密機械|制球芸術|コマンド職人/;

test('a directory name that claims a record needs the record', () => {
  const teams = initTeams();
  const hitters = Object.values(teams)
    .flatMap((team) => team.fielders)
    .slice(0, 40)
    .map((player) => withParams(player, { pw: 86, cb: 76, cf: 76 }));
  for (const hitter of hitters) {
    // Eleven home runs at best: no 三冠級, and no slugger's name either.
    const short = buildPlayerEpithet(hitter, null, 0, [
      battingSeason(hitter, 2027, 11, 0.262),
      battingSeason(hitter, 2028, 9, 0.251),
    ]).epithet;
    assert.doesNotMatch(short, CROWN_NAMES, short);
    assert.doesNotMatch(short, SLUGGER_NAMES, short);
    const blurb = buildPlayerDirectoryBlurb(hitter, null, [battingSeason(hitter, 2028, 11, 0.262)]);
    assert.doesNotMatch(blurb, CROWN_NAMES, blurb);
    assert.doesNotMatch(blurb, /アーチを量産/, blurb);
    // A 35-homer, .310 season backs it.
    const crowned = buildPlayerEpithet(hitter, null, 0, [
      battingSeason(hitter, 2028, 35, 0.31),
    ]).epithet;
    assert.match(crowned, CROWN_NAMES, crowned);
    // No full season yet: named for what he can become.
    const rookie = buildPlayerEpithet(hitter, null, 0, []).epithet;
    assert.doesNotMatch(rookie, CROWN_NAMES, rookie);
    assert.match(rookie, /候補|大器/, rookie);
  }

  const pitchers = Object.values(teams)
    .flatMap((team) => team.pitchers)
    .filter((player) => player.role !== 'クローザー')
    .slice(0, 40);
  for (const pitcher of pitchers) {
    const tuned = (ctl: number) =>
      withParams(pitcher, {
        vel: 50,
        ctrl: 86,
        stam: 50,
        pitches: (pitcher.p.pitches ?? []).map((pitch) => ({ ...pitch, ctl })),
      });
    const wild = buildPlayerEpithet(tuned(35), null).epithet;
    assert.doesNotMatch(wild, COMMAND_NAMES, `${wild}: pitches E–G`);
    if ((pitcher.p.pitches ?? []).length) {
      const fine = buildPlayerEpithet(tuned(82), null).epithet;
      assert.match(fine, COMMAND_NAMES, fine);
    }
  }
});

test('another club’s award is labelled league news, not the club’s good news', () => {
  const honor = (teamKey: TeamKey) => ({
    year: 2026,
    league: 'central' as const,
    honorId: 'sawamura' as const,
    playerId: `p-${teamKey}`,
    playerName: '山田 蓮',
    teamKey,
    summary: '15勝5敗 防御率2.10',
  });
  const [own, other] = createCrownNotices([honor('giants'), honor('dragons')], [], 'giants', 2026);
  assert.equal(isLeagueNotice(own!, 'giants'), false);
  assert.equal(own!.tone, 'good');
  assert.equal(isLeagueNotice(other!, 'giants'), true);
  assert.equal(other!.tone, 'info');

  const feat = (teamKey: TeamKey) => ({
    id: `feat-${teamKey}`,
    kind: 'milestone' as const,
    playerId: `p-${teamKey}`,
    playerName: '山田 蓮',
    teamKey,
    metricLabel: '安打',
    value: 1000,
    year: 2026,
    date: '2026-06-01',
  });
  const notices = createAchievementNotices([feat('giants'), feat('dragons')], 'giants');
  assert.deepEqual(
    notices.map((notice) => [notice.tone, isLeagueNotice(notice, 'giants')]),
    [
      ['good', false],
      ['info', true],
    ],
  );
  // A notice without a club (the pennant race) is the club's own.
  assert.equal(isLeagueNotice({ id: 'race', title: '首位に浮上', body: '' }, 'giants'), false);
});

test('a special ability reads what it does for this player', () => {
  // 勝負強さ works at the plate, where no pitcher stands; 鉄人 on a pitcher's recovery.
  assert.equal(specialDescription('win', false), SPECIAL_DESCRIPTIONS.win);
  assert.match(specialDescription('win', true), /投球には効果がありません/);
  assert.match(specialDescription('ace', true), /投球には効果がありません/);
  assert.equal(specialDescription('iron', true), SPECIAL_DESCRIPTIONS.iron);
  assert.match(specialDescription('iron', false), /野手の疲労の回復には効果がありません/);
  // Everything else reads the same for both.
  assert.equal(specialDescription('kk', true), SPECIAL_DESCRIPTIONS.kk);
  assert.equal(specialDescription('avg', false), SPECIAL_DESCRIPTIONS.avg);
});

test('notice titles name a club as the papers do, not by its scoreboard abbreviation', () => {
  const sources = ['gameState.tsx', 'runtime.ts', 'skipStops.ts', 'notices.ts', 'recordNotices.ts']
    .map((file) => readFileSync(new URL(`../src/state/${file}`, import.meta.url), 'utf8'))
    .join('\n');
  // 「Deで新規開始」「ヤクにマジック」: the abbreviation (TINFO ab) in a title.
  assert.doesNotMatch(sources, /title:\s*`\$\{[^`]*\.ab\}/);
  assert.doesNotMatch(sources, /\]\.ab\}にマジック/);
  assert.notEqual(TINFO.baystars.ab, TINFO.baystars.press, 'the case the check is for');
});

test('the dream nine calls a slot’s best a legend only with a legend’s record', () => {
  const member = (war: number, isActiveOnClub: boolean) => ({
    slotLabel: '捕手',
    playerName: '平野 颯',
    isPitcher: false,
    seasons: 2,
    firstYear: 2023,
    lastYear: 2024,
    war,
    subMetricLabel: '通算UZR',
    subMetricValue: '-0.4',
    isActiveOnClub,
  });
  // Seen in play: two seasons and a WAR of -0.1 were 「圧倒的実績」「燦然と輝く」.
  for (const active of [true, false]) {
    const thin = buildDreamNineCaption(member(-0.1, active), '巨人');
    assert.doesNotMatch(thin, /圧倒的|燦然|歴代最強|屈指|記録を更新し続ける/, thin);
    assert.match(thin, /現時点の首位/);
    assert.match(thin, /-0\.1/);
  }
  const solid = buildDreamNineCaption({ ...member(12, false), seasons: 6, lastYear: 2028 }, '巨人');
  assert.doesNotMatch(solid, /圧倒的|燦然|歴代最強/, solid);
  const legend = buildDreamNineCaption(
    { ...member(41.3, false), seasons: 14, lastYear: 2036 },
    '巨人',
  );
  assert.match(legend, /歴代最強|燦然/, legend);
});
