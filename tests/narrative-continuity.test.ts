// 物語の連続性: rivalries the seasons make, facts behind the sports paper's words, the streaks
// and storylines of a season, and a fictional history with its own 快挙.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildStorylines,
  createFictionalLeagueHistory,
  detectFeatAchievements,
  detectRivalries,
  featOrdinalText,
  featPreviousText,
  formerClubFact,
  formerClubsByPlayer,
  headToHead,
  initTeams,
  postseasonOutcomes,
  teamStreaks,
  updateStreaks,
  type AccumulatedStats,
  type GameBoxScore,
  type PostseasonState,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import { buildGameFacts, buildSportsPaperDeck } from '../src/presentation/prose';
import { migrateSaveData } from '../src/state/storage';
import { batter, box, pitcher } from './featFixtures';

/** A line score from [away, home] runs per inning. */
const innings = (runs: Array<[number, number | null]>): GameBoxScore['innings'] =>
  runs.map(([away, home]) => ({ away, home }));

const game = (
  id: string,
  date: string,
  homeKey: TeamKey,
  awayKey: TeamKey,
  hs: number | null,
  as: number | null,
): ScheduleGame => ({
  id,
  date,
  homeKey,
  awayKey,
  played: hs !== null,
  hs,
  as,
  seriesType: 'league',
  isInterleague: false,
});

/** `count` games between two clubs, one every four days from `start`, the first club winning
 * where `wins` says. */
function series(
  first: TeamKey,
  second: TeamKey,
  results: readonly boolean[],
  start = '2026-04-01',
): ScheduleGame[] {
  return results.map((firstWon, index) => {
    const day = new Date(`${start}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + index * 4);
    const date = day.toISOString().slice(0, 10);
    return game(
      `${first}-${second}-${index}`,
      date,
      first,
      second,
      firstWon ? 3 : 1,
      firstWon ? 1 : 3,
    );
  });
}

test('a fictional history has its own 快挙, numbered so the first one played is not 史上初', () => {
  const teams = initTeams();
  const history = createFictionalLeagueHistory(teams, {
    endYear: 2025,
    seasons: 20,
    seed: 99,
  });
  assert.ok(history.feats.length >= 20, `${history.feats.length} feats in twenty seasons`);
  assert.ok(history.feats.every((event) => event.year >= 2006 && event.year <= 2025));
  const cycles = history.feats.filter((event) => event.feat?.type === 'cycle');
  // Numbered in date order: the n-th cycle is the n-th occurrence.
  cycles.forEach((event, index) => assert.equal(event.feat?.occurrence, index + 1));
  // Few repeaters: most of the history's cycles are by different players.
  assert.ok(new Set(cycles.map((event) => event.playerId)).size >= cycles.length * 0.7);
  // The same seed gives the same history.
  const again = createFictionalLeagueHistory(teams, { endYear: 2025, seasons: 20, seed: 99 });
  assert.deepEqual(
    again.feats.map((event) => event.id),
    history.feats.map((event) => event.id),
  );

  // The save's first cycle continues the count and names the last one.
  const lastCycle = cycles.at(-1)!;
  const played = box({
    gameId: 'g-2026-05-01-1',
    shutoutTeam: null,
    batterLines: [batter({ playerId: 'new-bat', name: '新井 太郎', h: 4, d: 1, t: 1, hr: 1 })],
  });
  const [cycle] = detectFeatAchievements([played], history.feats).filter(
    (event) => event.feat?.type === 'cycle',
  );
  assert.ok(cycle);
  assert.equal(cycle.feat!.occurrence, cycles.length + 1);
  assert.notEqual(featOrdinalText(cycle.feat!), '史上初');
  assert.equal(cycle.feat!.previous?.year, lastCycle.year);
  assert.match(featPreviousText(cycle.feat!, 2026)!, /^\d{4}年の.+以来\d+年ぶり$/);
});

test('featPreviousText reads a feat earlier the same season by its date', () => {
  const text = featPreviousText(
    {
      type: 'noHitter',
      gameId: 'g',
      opponentKey: 'tigers',
      postseason: false,
      occurrence: 3,
      playerCount: 3,
      previous: { playerName: '山田 一郎', teamKey: 'giants', year: 2026, date: '2026-06-03' },
    },
    2026,
  );
  assert.equal(text, '今季6月3日の山田 一郎（巨人）以来');
});

test('rivalries: last October, a level series, a one-sided one and the historic cards', () => {
  const october = [
    {
      id: 'centralFinal' as const,
      winner: 'giants' as TeamKey,
      loser: 'carp' as TeamKey,
      winnerWins: 4,
      loserWins: 2,
      advantageTo: 'giants' as TeamKey,
    },
  ];
  // The first meeting of a set carries 雪辱戦, with its fact; the next day's game does not.
  const opener = detectRivalries({
    homeKey: 'carp',
    awayKey: 'giants',
    date: '2026-04-10',
    schedule: [],
    lastPostseason: october,
  });
  assert.equal(opener[0]?.kind, 'revenge');
  assert.match(opener[0]!.fact, /CSファイナルステージ.*4勝2敗（巨人のアドバンテージ1勝を含む）/);
  const nextDay = detectRivalries({
    homeKey: 'carp',
    awayKey: 'giants',
    date: '2026-04-11',
    schedule: [game('a', '2026-04-10', 'carp', 'giants', 2, 1)],
    lastPostseason: october,
  });
  assert.ok(!nextDay.some((rivalry) => rivalry.kind === 'revenge'));

  // Level after ten games: 五分の星.
  const level = series('swallows', 'dragons', [
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
  ]);
  const deadlock = detectRivalries({
    homeKey: 'swallows',
    awayKey: 'dragons',
    date: '2026-06-01',
    schedule: level,
  });
  assert.equal(deadlock[0]?.kind, 'deadlock');
  assert.match(deadlock[0]!.fact, /5勝5敗の全くの五分/);

  // Eight of nine: 天敵.
  const oneSided = series('baystars', 'carp', [
    true,
    true,
    true,
    true,
    false,
    true,
    true,
    true,
    true,
  ]);
  const nemesis = detectRivalries({
    homeKey: 'baystars',
    awayKey: 'carp',
    date: '2026-06-01',
    schedule: oneSided,
  });
  assert.equal(nemesis[0]?.kind, 'nemesis');
  assert.deepEqual(
    (({ firstWins, secondWins }) => [firstWins, secondWins])(
      headToHead(oneSided, 'baystars', 'carp', '2026-06-01'),
    ),
    [8, 1],
  );

  // Only four historic cards remain, and only at a set's first game.
  assert.equal(
    detectRivalries({ homeKey: 'giants', awayKey: 'tigers', date: '2026-04-01', schedule: [] })[0]
      ?.title,
    '伝統の一戦',
  );
  assert.equal(
    detectRivalries({ homeKey: 'carp', awayKey: 'tigers', date: '2026-04-01', schedule: [] })
      .length,
    0,
    'no longer a 宿命 card',
  );
});

test('postseasonOutcomes keeps each finished series for next season', () => {
  const finished = (first: TeamKey, second: TeamKey, firstWins: number, secondWins: number) => ({
    narrativeEvents: [],
    first,
    second,
    firstWins,
    secondWins,
    winner: firstWins > secondWins ? first : second,
    games: [],
    bestOf: 7,
    advantage: 0,
    startDate: '2026-10-10',
    finished: true,
  });
  const state = {
    year: 2026,
    central: ['giants', 'tigers', 'carp'],
    pacific: ['hawks', 'lions', 'marines'],
    series: {
      centralFirst: { ...finished('tigers', 'carp', 1, 2), id: 'centralFirst' },
      centralFinal: { ...finished('giants', 'carp', 4, 1), id: 'centralFinal', advantage: 1 },
    },
  } as unknown as PostseasonState;
  const outcomes = postseasonOutcomes(state);
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.id, outcome.winner, outcome.loser, outcome.advantageTo]),
    [
      ['centralFirst', 'carp', 'tigers', undefined],
      ['centralFinal', 'giants', 'carp', 'giants'],
    ],
  );
});

test('a player against a former club, from the season records', () => {
  const formerClubs = formerClubsByPlayer({
    '2024': [{ playerId: 'p1', teamKey: 'tigers', year: 2024 }],
    '2025': [{ playerId: 'p1', teamKey: 'giants', year: 2025 }],
  });
  const won = box({
    shutoutTeam: null,
    homeScore: 5,
    awayScore: 2,
    batterLines: [batter({ playerId: 'p1', name: '移籍 太郎', h: 2, hr: 1, rbi: 3 })],
  });
  assert.equal(formerClubFact(won, formerClubs), '移籍 太郎が古巣・阪神を相手に本塁打を放った。');
  // A club the player joins later is not a former one.
  assert.equal(formerClubFact({ ...won, seasonYear: 2024 }, formerClubs), null);
});

test('game facts: who scored first, lead changes and the go-ahead inning', () => {
  // Away 2-0 after 1; home ties in the 4th, leads in the 6th, gives it back in the 7th,
  // and wins it in the 8th.
  const facts = buildGameFacts({
    homeKey: 'giants',
    awayKey: 'tigers',
    homeScore: 6,
    awayScore: 4,
    tie: false,
    innings: innings([
      [2, 0],
      [0, 0],
      [0, 0],
      [0, 2],
      [0, 0],
      [0, 1],
      [2, 0],
      [0, 3],
      [0, null],
    ]),
    pitcherLines: [
      pitcher({ teamKey: 'giants', ip3: 15, er: 2 }),
      pitcher({ playerId: 'r1', teamKey: 'giants', role: 'relief', ip3: 12 }),
    ],
  });
  assert.equal(facts.winnerKey, 'giants');
  assert.equal(facts.winnerScoredFirst, false);
  assert.equal(facts.maxDeficit, 2);
  assert.equal(facts.maxDeficitInning, 1);
  assert.equal(facts.leadChanges, 3);
  assert.equal(facts.goAheadInning, 8);
  assert.deepEqual(facts.winnerRuns, { early: 0, middle: 3, late: 3 });
  assert.equal(facts.winnerPitchers, 2);
  assert.equal(facts.winnerStarterQuality, false, 'five innings is not a quality start');
});

test('the deck states only what the game holds, and carries the meeting facts', () => {
  // A nine-inning tie never reads 延長; a one-man shutout never reads リレー or 継投.
  for (let index = 0; index < 40; index += 1) {
    const tie = buildSportsPaperDeck(
      box({
        gameId: `tie-${index}`,
        homeScore: 2,
        awayScore: 2,
        tie: true,
        shutoutTeam: null,
        innings: innings(Array.from({ length: 9 }, () => [0, 0] as [number, number])),
      }),
    );
    assert.doesNotMatch(tie.subhead, /延長|ロングゲーム/);
    const shutout = buildSportsPaperDeck(
      box({
        gameId: `so-${index}`,
        homeScore: 1,
        awayScore: 0,
        innings: innings([[0, 1], ...Array.from({ length: 8 }, () => [0, 0] as [number, number])]),
        pitcherLines: [pitcher(), pitcher({ playerId: 'x', teamKey: 'tigers', decision: 'L' })],
      }),
    );
    assert.doesNotMatch(shutout.subhead + shutout.kicker, /リレー|継投/);
  }
  const deck = buildSportsPaperDeck(box({ shutoutTeam: null }), undefined, {
    rivalries: [
      { kind: 'deadlock', title: '五分の星', fact: '今季の対戦成績は5勝5敗の全くの五分。' },
    ],
  });
  assert.deepEqual(deck.facts, ['今季の対戦成績は5勝5敗の全くの五分。']);
});

test('streaks: a hit extends, a hitless at-bat ends, a walk-only game leaves it be', () => {
  const day = (date: string, lines: Partial<Parameters<typeof batter>[0]>[], runs = 0) =>
    box({
      gameId: `g-${date}`,
      date,
      batterLines: lines.map((line) => batter(line)),
      pitcherLines: [pitcher({ playerId: 'ace', ip3: 27, r: runs })],
    });
  let ledger = updateStreaks(
    null,
    [day('2026-04-01', [{ h: 1 }]), day('2026-04-02', [{ h: 2 }])],
    2026,
  );
  assert.equal(ledger.hitting['bat-1']?.count, 2);
  ledger = updateStreaks(ledger, [day('2026-04-03', [{ ab: 0, h: 0, bb: 3 }])], 2026);
  assert.equal(ledger.hitting['bat-1']?.count, 2, 'a game of walks neither extends nor ends it');
  ledger = updateStreaks(ledger, [day('2026-04-04', [{ ab: 4, h: 0 }], 1)], 2026);
  assert.equal(ledger.hitting['bat-1'], undefined);
  assert.equal(ledger.hitless['bat-1']?.count, 4);
  assert.equal(ledger.scoreless.ace, undefined, 'a run ends the scoreless streak');
  assert.equal(ledger.hitting['bat-1'], undefined);
  // The same games in one call or several give the same ledger.
  const once = updateStreaks(
    null,
    [
      day('2026-04-01', [{ h: 1 }]),
      day('2026-04-02', [{ h: 2 }]),
      day('2026-04-03', [{ ab: 0, h: 0, bb: 3 }]),
      day('2026-04-04', [{ ab: 4, h: 0 }], 1),
    ],
    2026,
  );
  assert.deepEqual(once, ledger);
  // A new season starts over; the postseason is not counted.
  assert.deepEqual(updateStreaks(ledger, [], 2027).hitless, {});
  const october = updateStreaks(
    null,
    [{ ...day('2026-10-20', [{ h: 3 }]), gameId: 'postseason:japanSeries:1' }],
    2026,
  );
  assert.deepEqual(october.hitting, {});
});

test('storylines: a club on a run, a streak, a slump and a chase', () => {
  const teams = initTeams();
  const giants = teams.giants;
  const hitter = giants.fielders[0]!;
  const ace = giants.pitchers.find((player) => player.role === '先発')!;
  // Giants win seven straight (a draw in between does not stop it).
  const schedule = [
    game('l0', '2026-04-01', 'giants', 'tigers', 1, 2),
    ...Array.from({ length: 7 }, (_, index) =>
      game(`w${index}`, `2026-04-${String(index + 2).padStart(2, '0')}`, 'giants', 'carp', 5, 1),
    ),
    game('d', '2026-04-09', 'giants', 'carp', 2, 2),
  ];
  assert.deepEqual(teamStreaks(schedule).giants, { kind: 'win', count: 7, since: '2026-04-02' });
  const stats: AccumulatedStats = {
    [hitter.id]: {
      type: 'bat',
      name: hitter.name,
      g: 80,
      pa: 330,
      ab: 290,
      h: 87,
      s: 40,
      d: 14,
      t: 1,
      hr: 32,
      bb: 25,
      k: 50,
      rbi: 55,
      sb: 3,
      cs: 1,
      bnt: 0,
      sf: 2,
      r: 40,
      hbp: 3,
    } as never,
  };
  const storylines = buildStorylines({
    schedule,
    standings: { giants: { w: 52, l: 28, d: 0, rs: 0, ra: 0, g: 80 } },
    teams,
    seasonStats: stats,
    streaks: {
      year: 2026,
      hitting: {
        [hitter.id]: {
          playerName: hitter.name,
          teamKey: 'giants',
          count: 14,
          since: '2026-05-01',
          last: '2026-05-16',
        },
      },
      hitless: {},
      scoreless: {
        [ace.id]: {
          playerName: ace.name,
          teamKey: 'giants',
          count: 75,
          since: '2026-04-20',
          last: '2026-05-20',
        },
      },
    },
    playerTeam: 'giants',
  });
  const titles = storylines.map((story) => story.title);
  assert.ok(titles.includes('巨人 7連勝'), titles.join(' / '));
  assert.ok(titles.includes(`${hitter.name} 14試合連続安打`));
  assert.ok(titles.includes(`${ace.name} 25イニング連続無失点`));
  // 32 home runs in 80 games is a 57-homer pace: 50 is out of reach for now, the chase is for 40.
  assert.ok(titles.includes(`${hitter.name} 40本塁打へ`), titles.join(' / '));
  assert.equal(titles.filter((title) => title.includes('本塁打へ')).length, 1);
  // Before the season's second half no chase is told.
  const early = buildStorylines({
    schedule: [],
    standings: { giants: { w: 30, l: 20, d: 0, rs: 0, ra: 0, g: 50 } },
    teams,
    seasonStats: stats,
    streaks: null,
    playerTeam: 'giants',
  });
  assert.ok(!early.some((story) => story.kind === 'chase'));
});

test('the save keeps last October, the streaks and a feat’s predecessor', () => {
  const teams = initTeams();
  const loaded = migrateSaveData({
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2027, schedule: [] },
    rotN: {},
    lineup: [],
    pitcherPlan: { rotationOrder: [], closerPriority: [] },
    standings: {},
    accumulated: {},
    leagueAccumulated: {},
    careerAccumulated: {},
    yearlyStats: {},
    championHistory: [
      {
        year: 2026,
        champion: 'giants',
        series: [
          {
            id: 'centralFinal',
            winner: 'giants',
            loser: 'carp',
            winnerWins: 4,
            loserWins: 2,
            advantageTo: 'giants',
          },
          { id: 'bogus', winner: 'giants', loser: 'carp', winnerWins: 4, loserWins: 2 },
        ],
      },
    ],
    streaks: {
      year: 2027,
      hitting: {
        p1: {
          playerName: 'A',
          teamKey: 'giants',
          count: 5,
          since: '2027-04-01',
          last: '2027-04-06',
        },
        bad: { count: 'x' },
      },
      hitless: {},
      scoreless: {},
    },
    achievementHistory: [
      {
        id: 'feat:x:p:noHitter',
        kind: 'feat',
        playerId: 'p',
        playerName: 'B',
        teamKey: 'giants',
        metricLabel: 'ノーヒットノーラン',
        value: 3,
        year: 2026,
        date: '2026-06-01',
        feat: {
          type: 'noHitter',
          gameId: 'x',
          opponentKey: 'tigers',
          postseason: false,
          occurrence: 3,
          playerCount: 3,
          previous: { playerName: 'C', teamKey: 'carp', year: 2019, date: '2019-05-05' },
        },
      },
    ],
  } as never);
  assert.ok(loaded);
  assert.deepEqual(loaded.championHistory[0]?.series, [
    {
      id: 'centralFinal',
      winner: 'giants',
      loser: 'carp',
      winnerWins: 4,
      loserWins: 2,
      advantageTo: 'giants',
    },
  ]);
  assert.deepEqual(Object.keys(loaded.streaks?.hitting ?? {}), ['p1']);
  assert.equal(loaded.achievementHistory[0]?.feat?.previous?.year, 2019);
});
