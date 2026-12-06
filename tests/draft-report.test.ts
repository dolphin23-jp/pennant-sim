import assert from 'node:assert/strict';
import test from 'node:test';

import {
  batterValue,
  configureRandom,
  createBatterStats,
  createPitcherStats,
  initTeams,
  pitcherValue,
  resetRandom,
  type BatterStats,
  type PitcherStats,
  type Player,
  type PlayerSeasonRecord,
  type PlayerStats,
  type SeasonHonorRecord,
  type SeasonTitleRecord,
  type TeamKey,
  type Teams,
} from '../src/engine';
import { type FieldPosition } from '../src/presentation/prose';
import {
  HONOR_BASELINE,
  batterRunsAboveAverage,
  pitcherRunsAboveAverage,
  seasonEnvironment,
  seasonWinsAboveReplacement,
} from '../src/engine/careerValue';
import type { DraftNarrativeEvent, NarrativeEvent } from '../src/narrative/types';
import {
  buildDraftReport,
  defaultDraftReportYear,
  draftCareerLine,
  draftReportYears,
  typicalClassValue,
  type DraftReportSource,
} from '../src/state/draftReport';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function withTeams<T>(run: (teams: Teams) => T): T {
  configureRandom(mulberry32(20260721), () => Date.UTC(2026, 0, 1));
  try {
    return run(initTeams());
  } finally {
    resetRandom();
  }
}

/** A batting line from its rates: `pa` plate appearances, singles/doubles/homers per AB. */
function batting(
  name: string,
  line: { pa: number; ab: number; s: number; d: number; hr: number; bb: number; g?: number },
): BatterStats {
  return {
    ...createBatterStats(name),
    g: line.g ?? Math.round(line.pa / 4.2),
    pa: line.pa,
    ab: line.ab,
    h: line.s + line.d + line.hr,
    s: line.s,
    d: line.d,
    hr: line.hr,
    bb: line.bb,
  };
}

function pitching(
  name: string,
  line: { g: number; ip3: number; er: number; w?: number; l?: number; sv?: number; hld?: number },
): PitcherStats {
  return {
    ...createPitcherStats(name),
    g: line.g,
    ip3: line.ip3,
    er: line.er,
    w: line.w ?? 0,
    l: line.l ?? 0,
    sv: line.sv ?? 0,
    hld: line.hld ?? 0,
  };
}

function seasonRecord(
  year: number,
  player: Player,
  teamKey: TeamKey,
  stats: PlayerStats,
  position?: FieldPosition,
): PlayerSeasonRecord {
  return {
    playerId: player.id,
    playerName: player.name,
    year,
    age: player.age,
    teamKey,
    teamName: teamKey,
    teamAbbreviation: teamKey,
    isPitcher: stats.type === 'pit',
    position,
    ovr: 60,
    params: player.p,
    stats,
  };
}

function draftEvent(
  year: number,
  teamKey: TeamKey,
  round: number,
  player: Player,
  poolRank: number,
): DraftNarrativeEvent {
  return {
    type: 'draft',
    id: `draft:${year}:${teamKey}:${round}:${player.id}`,
    year,
    date: `${year}年オフ`,
    teamKey,
    playerId: player.id,
    playerName: player.name,
    round,
    origin: '大卒',
    prospectSnapshot: {
      schemaVersion: 1,
      source: 'draft-pool-v1',
      playerId: player.id,
      age: 22,
      role: player.isP ? '先発' : '遊撃手',
      currentOverall: 50,
      poolRank,
      poolSize: 96,
      strongestSkill: { label: '走力', rating: 70 },
      materialPotentialGap: { threshold: 12, count: 3 },
    },
  };
}

const sum = (lines: PlayerStats[]): PlayerStats =>
  lines.reduce((total, line) => {
    const next = { ...total } as unknown as Record<string, number | string>;
    for (const [key, value] of Object.entries(line))
      if (typeof value === 'number') next[key] = Number(next[key] ?? 0) + value;
    return next as unknown as PlayerStats;
  });

test('the stats-only values keep the honors exactly as they were', () =>
  withTeams((teams) => {
    const shortstop = { ...teams.giants.fielders[0]!, pos: '遊撃手' as const };
    const line = batting('a', { pa: 610, ab: 540, s: 110, d: 30, hr: 28, bb: 60 });
    line.sb = 25;
    line.cs = 6;
    line.hbp = 6;
    line.sf = 4;
    assert.equal(batterRunsAboveAverage(line, '遊撃手'), batterValue(shortstop, line));
    assert.equal(
      batterRunsAboveAverage(line, null),
      batterValue({ ...shortstop, pos: '一塁手' }, line),
    );
    const arm = pitching('b', { g: 26, ip3: 540, er: 52, sv: 0, hld: 2 });
    assert.equal(pitcherRunsAboveAverage(arm), pitcherValue(arm));
    assert.equal(pitcherRunsAboveAverage(arm, HONOR_BASELINE), pitcherValue(arm));
  }));

test('a season is valued against its own league, from the stat line alone', () => {
  const average = batting('avg', { pa: 600, ab: 530, s: 95, d: 22, hr: 13, bb: 55 });
  const weak = batting('weak', { pa: 600, ab: 560, s: 80, d: 10, hr: 2, bb: 25 });
  const starter = pitching('sp', { g: 26, ip3: 540, er: 66 });
  const reliever = pitching('rp', { g: 55, ip3: 165, er: 12, sv: 30 });
  const environment = seasonEnvironment([average, starter]);
  assert.ok(Math.abs(environment.era - 3.3) < 1e-9);

  // A league-average regular and a league-average 180-inning starter: about two wins each.
  assert.ok(Math.abs(seasonWinsAboveReplacement(average, environment) - 2) < 1e-9);
  assert.ok(Math.abs(seasonWinsAboveReplacement(starter, environment) - 2) < 1e-9);
  // Position scarcity is credited from the saved position, not a live Player.
  assert.ok(
    seasonWinsAboveReplacement(average, environment, '捕手') >
      seasonWinsAboveReplacement(average, environment, '一塁手'),
  );
  assert.ok(seasonWinsAboveReplacement(weak, environment) < 1);
  assert.ok(seasonWinsAboveReplacement(reliever, environment) > 1);
  // Never reaching the first team is worth nothing.
  assert.equal(seasonWinsAboveReplacement(createBatterStats('farm'), environment), 0);
  assert.equal(seasonWinsAboveReplacement(createPitcherStats('farm'), environment), 0);
  // An empty league falls back to the honors' fixed baseline.
  assert.deepEqual(seasonEnvironment([]), HONOR_BASELINE);
});

test('the typical class value sets the extremes aside', () => {
  assert.equal(typicalClassValue([]), 0);
  assert.equal(typicalClassValue([2, 4]), 3);
  // Twelve clubs: the two best and two worst are left out.
  const totals = [100, 50, 6, 6, 6, 6, 6, 6, 6, 6, 0, 0];
  assert.equal(typicalClassValue(totals), 6);
});

interface Fixture {
  source: DraftReportSource;
  star: Player;
  rookie: Player;
  abroad: Player;
  cut: Player;
  traded: Player;
  bust: Player;
  reach: Player;
}

/** Five clubs' 2026 picks, three closed seasons (2027-2029) and 2030 under way. */
function fixture(teams: Teams): Fixture {
  const rookie = teams.giants.fielders[0]!;
  const cut = teams.giants.fielders[1]!;
  const star = teams.tigers.fielders[0]!;
  const abroad = teams.carp.pitchers[0]!;
  const traded = teams.hawks.pitchers[0]!;
  const bust = teams.eagles.fielders[0]!;
  const reach = teams.eagles.fielders[1]!;
  const without = (team: Teams[TeamKey], ids: string[]) => ({
    ...team,
    fielders: team.fielders.filter((player) => !ids.includes(player.id)),
    pitchers: team.pitchers.filter((player) => !ids.includes(player.id)),
  });
  const rosters: Teams = {
    ...teams,
    giants: without(teams.giants, [cut.id]),
    tigers: without(teams.tigers, [star.id]),
    carp: without(teams.carp, [abroad.id]),
    hawks: without(teams.hawks, [traded.id]),
    lions: { ...teams.lions, pitchers: [...teams.lions.pitchers, { ...traded, tk: 'lions' }] },
  };

  const starLine = () => batting(star.name, { pa: 640, ab: 560, s: 120, d: 34, hr: 36, bb: 70 });
  const regular = () => batting('lg', { pa: 600, ab: 530, s: 95, d: 22, hr: 13, bb: 55 });
  const leagueArm = () => pitching('lg', { g: 26, ip3: 540, er: 66 });
  const yearlyStats: Record<string, PlayerSeasonRecord[]> = {};
  for (const year of [2027, 2028, 2029]) {
    const filler = teams.swallows.fielders[0]!;
    const fillerArm = teams.swallows.pitchers[0]!;
    yearlyStats[String(year)] = [
      seasonRecord(year, filler, 'swallows', regular(), '一塁手'),
      seasonRecord(year, fillerArm, 'swallows', leagueArm()),
      seasonRecord(year, star, 'tigers', starLine(), '遊撃手'),
      seasonRecord(
        year,
        rookie,
        'giants',
        batting(rookie.name, { pa: 300, ab: 270, s: 50, d: 10, hr: 5, bb: 25 }),
        '二塁手',
      ),
      seasonRecord(
        year,
        traded,
        year === 2027 ? 'hawks' : 'lions',
        pitching(traded.name, { g: 50, ip3: 180, er: 15, sv: 20, w: 3, l: 2 }),
      ),
      seasonRecord(
        year,
        bust,
        'eagles',
        batting(bust.name, { pa: 200, ab: 190, s: 25, d: 3, hr: 0, bb: 6 }),
        '一塁手',
      ),
      seasonRecord(year, reach, 'eagles', createBatterStats(reach.name), '左翼手'),
    ];
    if (year <= 2028)
      yearlyStats[String(year)]!.push(
        seasonRecord(
          year,
          abroad,
          'carp',
          pitching(abroad.name, { g: 25, ip3: 480, er: 50, w: 10, l: 7 }),
        ),
      );
  }
  const careerOf = (id: string) => {
    const lines = Object.values(yearlyStats)
      .flat()
      .filter((record) => record.playerId === id)
      .map((record) => record.stats);
    return lines.length ? sum(lines) : undefined;
  };
  const current = batting(rookie.name, { pa: 120, ab: 108, s: 22, d: 5, hr: 3, bb: 10 });
  const leagueCareerAccumulated = Object.fromEntries(
    [star, rookie, abroad, traded, bust, reach].flatMap((player) => {
      const career = careerOf(player.id);
      if (!career) return [];
      return [[player.id, player.id === rookie.id ? sum([career, current]) : career]];
    }),
  );

  const events: NarrativeEvent[] = [
    draftEvent(2026, 'giants', 1, rookie, 3),
    draftEvent(2026, 'giants', 6, cut, 90),
    draftEvent(2026, 'tigers', 5, star, 70),
    draftEvent(2026, 'carp', 2, abroad, 12),
    // A first-round reach the pool rated low: never a 下位指名, whatever he becomes.
    draftEvent(2026, 'hawks', 1, traded, 70),
    draftEvent(2026, 'eagles', 1, bust, 2),
    draftEvent(2026, 'eagles', 2, reach, 80),
    draftEvent(2029, 'giants', 1, teams.giants.fielders[2]!, 1),
    {
      type: 'transaction',
      id: `transaction:release:2026:giants:${cut.id}`,
      year: 2026,
      date: '2026年オフ',
      transactionKind: 'release',
      playerId: cut.id,
      playerName: cut.name,
      fromTeamKey: 'giants',
      exitReason: 'rosterCompetition',
    },
    {
      type: 'transaction',
      id: `transaction:release:2028:carp:${abroad.id}`,
      year: 2028,
      date: '2028年オフ',
      transactionKind: 'release',
      playerId: abroad.id,
      playerName: abroad.name,
      fromTeamKey: 'carp',
      exitReason: 'mlbTransfer',
    },
    {
      type: 'transaction',
      id: `transaction:retirement:2029:tigers:${star.id}`,
      year: 2029,
      date: '2029年オフ',
      transactionKind: 'retirement',
      playerId: star.id,
      playerName: star.name,
      fromTeamKey: 'tigers',
      exitReason: 'voluntaryRetirement',
    },
  ];
  const honor = (year: number, honorId: SeasonHonorRecord['honorId']): SeasonHonorRecord => ({
    year,
    league: 'central',
    honorId,
    playerId: star.id,
    playerName: star.name,
    teamKey: 'tigers',
    summary: '',
  });
  const title = (year: number, titleLabel: string): SeasonTitleRecord => ({
    year,
    league: 'central',
    titleId: titleLabel === '首位打者' ? 'battingAverage' : 'homeRuns',
    titleLabel,
    playerId: star.id,
    playerName: star.name,
    teamKey: 'tigers',
    value: 0,
    displayValue: '',
  });
  return {
    star,
    rookie,
    abroad,
    cut,
    traded,
    bust,
    reach,
    source: {
      teams: rosters,
      retiredPlayers: [
        { ...star, tk: 'tigers' },
        { ...cut, tk: 'giants' },
      ],
      overseasPlayers: [{ ...abroad, tk: 'carp' }],
      leagueCareerAccumulated,
      yearlyStats,
      championHistory: [],
      awardHistory: [title(2027, '本塁打王'), title(2028, '首位打者'), title(2029, '首位打者')],
      honorHistory: [
        honor(2027, 'rookieOfYear'),
        honor(2028, 'mvp'),
        honor(2029, 'mvp'),
        honor(2028, 'bestNine'),
      ],
      // The same draft event filed under two ledger keys must count once.
      narrativeEvents: { '2026': events, legacy: [events[0]!] },
      currentSeason: { year: 2030, stats: { [rookie.id]: current } },
    },
  };
}

test('a draft class reads each pick’s status, career, honors and value from the saved facts', () =>
  withTeams((teams) => {
    const { source, star, rookie, abroad, cut, traded, bust, reach } = fixture(teams);
    const before = structuredClone(source);
    const report = buildDraftReport(source, 2026)!;
    assert.deepEqual(source, before, 'building a report never changes the save');
    assert.deepEqual(
      buildDraftReport(source, 2026),
      report,
      'and the same facts give the same report',
    );

    const picks = new Map(
      report.clubs.flatMap((club) => club.picks).map((pick) => [pick.playerId, pick]),
    );
    assert.equal(picks.size, 7);
    assert.equal(report.clubs.length, 5);
    assert.deepEqual(
      report.clubs.find((club) => club.teamKey === 'giants')!.picks.map((pick) => pick.round),
      [1, 6],
    );

    // Status: 現役 (and where he plays now), 引退, 退団, MLB.
    assert.equal(picks.get(rookie.id)!.status, 'active');
    assert.equal(picks.get(rookie.id)!.currentTeamKey, 'giants');
    assert.equal(picks.get(traded.id)!.status, 'active');
    assert.equal(picks.get(traded.id)!.currentTeamKey, 'lions');
    assert.equal(picks.get(star.id)!.status, 'retired');
    assert.equal(picks.get(star.id)!.exitYear, 2029);
    assert.equal(picks.get(cut.id)!.status, 'released');
    assert.equal(picks.get(cut.id)!.exitYear, 2026);
    assert.equal(picks.get(abroad.id)!.status, 'mlb');
    assert.equal(picks.get(abroad.id)!.exitYear, 2028);
    // Once off the overseas list, a player who left for MLB has retired there.
    const retiredAbroad = buildDraftReport(
      { ...source, overseasPlayers: [], retiredPlayers: [...source.retiredPlayers, abroad] },
      2026,
    )!
      .clubs.flatMap((club) => club.picks)
      .find((pick) => pick.playerId === abroad.id)!;
    assert.equal(retiredAbroad.status, 'retired');
    assert.equal(retiredAbroad.exitYear, null);
    assert.equal(retiredAbroad.currentTeamKey, 'carp');

    // A retired player is valued from his saved lines alone, each against its own league.
    const expected = (playerId: string) =>
      [2027, 2028, 2029].reduce((total, year) => {
        const records = source.yearlyStats[String(year)]!;
        const environment = seasonEnvironment(records.map((record) => record.stats));
        const own = records.find((record) => record.playerId === playerId);
        return own
          ? total + seasonWinsAboveReplacement(own.stats, environment, own.position)
          : total;
      }, 0);
    assert.ok(Math.abs(picks.get(star.id)!.value - expected(star.id)) < 1e-9);
    assert.ok(picks.get(star.id)!.value > 15);
    assert.equal(picks.get(star.id)!.seasons, 3);
    assert.equal(picks.get(cut.id)!.value, 0);
    assert.equal(picks.get(cut.id)!.careerLine, null);
    assert.equal(picks.get(reach.id)!.seasons, 0, 'a season on the farm is not a season played');
    assert.ok(picks.get(bust.id)!.value < 0, 'a poor regular can be worth less than nothing');

    // The season under way counts once: from the live line until it is closed.
    const live = seasonWinsAboveReplacement(
      source.currentSeason!.stats[rookie.id]!,
      seasonEnvironment(Object.values(source.currentSeason!.stats)),
      rookie.pos as FieldPosition,
    );
    assert.ok(Math.abs(picks.get(rookie.id)!.value - (expected(rookie.id) + live)) < 1e-9);
    assert.equal(report.throughYear, 2030);
    assert.equal(report.inProgress, true);
    assert.equal(report.completedSeasons, 3);
    assert.equal(report.provisional, false);
    const closed = buildDraftReport(
      {
        ...source,
        yearlyStats: {
          ...source.yearlyStats,
          '2030': [
            seasonRecord(2030, rookie, 'giants', source.currentSeason!.stats[rookie.id]!, '二塁手'),
          ],
        },
      },
      2026,
    )!;
    const closedRookie = closed.clubs
      .flatMap((club) => club.picks)
      .find((pick) => pick.playerId === rookie.id)!;
    assert.equal(closedRookie.seasons, 4);
    assert.equal(closed.inProgress, false);
    assert.equal(closed.throughYear, 2030);

    // Career line, honors and the hall of fame.
    assert.equal(
      picks.get(star.id)!.careerLine,
      draftCareerLine(source.leagueCareerAccumulated[star.id]),
    );
    assert.match(picks.get(star.id)!.careerLine!, /^\d+試合 \d+安打 \d+本 打率\.\d{3}$/);
    assert.match(picks.get(traded.id)!.careerLine!, /^150登板 9勝6敗 60セーブ 防御率/);
    assert.deepEqual(picks.get(star.id)!.honors, [
      'MVP2回',
      '新人王',
      '首位打者2回',
      '本塁打王1回',
      'ベストナイン1回',
    ]);
    // 8b: a Hall career goes on the writers' ballot five winters after he retired, so the
    // two-MVP star who retired in 2029 is a 殿堂候補 until the vote elects him.
    assert.equal(picks.get(star.id)!.hallOfFame, false, 'two MVPs and retired: not voted on yet');
    assert.equal(
      picks.get(star.id)!.hallOfFameCandidate,
      true,
      'two MVPs and retired: a candidate',
    );
    assert.equal(picks.get(rookie.id)!.hallOfFame, false);
    assert.equal(picks.get(rookie.id)!.hallOfFameCandidate, false);

    // 下位指名から大成: the fifth-round star, not the first-round pick the pool rated low.
    assert.equal(picks.get(star.id)!.classRank, 1);
    assert.equal(picks.get(star.id)!.lateRoundStar, true);
    assert.equal(picks.get(traded.id)!.classRank, 2);
    assert.equal(picks.get(traded.id)!.lateRoundStar, false);
    assert.equal(picks.get(reach.id)!.lateRoundStar, false, 'a low pick who never played');
    assert.deepEqual(
      report.leaders.map((pick) => pick.playerId),
      [...picks.values()]
        .filter((pick) => pick.value > 0)
        .sort((a, b) => b.value - a.value)
        .map((pick) => pick.playerId),
    );

    // Club grades: against the typical class; a club whose picks gave nothing is a D.
    const clubs = new Map(report.clubs.map((club) => [club.teamKey, club]));
    assert.equal(report.graded, true);
    assert.equal(report.clubs[0]!.teamKey, 'tigers');
    assert.equal(clubs.get('tigers')!.rank, 1);
    assert.equal(clubs.get('tigers')!.grade, 'S');
    assert.equal(clubs.get('eagles')!.total, 0, 'a bust counts as nothing, not as a debt');
    assert.equal(clubs.get('eagles')!.grade, 'D');
    const typical = typicalClassValue(report.clubs.map((club) => club.total));
    for (const club of report.clubs) {
      const ratio = club.total / typical;
      const grade =
        ratio >= 2.5 ? 'S' : ratio >= 1.5 ? 'A' : ratio >= 0.75 ? 'B' : ratio >= 0.35 ? 'C' : 'D';
      assert.equal(club.grade, grade, club.teamKey);
    }
  }));

test('draft years, the default year, and a class that has not played yet', () =>
  withTeams((teams) => {
    const { source } = fixture(teams);
    assert.deepEqual(draftReportYears(source.narrativeEvents), [2029, 2026]);
    assert.equal(buildDraftReport(source, 2025), null);

    // The 2029 class has only the 2030 season under way, and no line in it yet.
    const fresh = buildDraftReport(source, 2029)!;
    assert.equal(fresh.graded, false);
    assert.equal(fresh.throughYear, 2030);
    assert.equal(fresh.inProgress, true);
    assert.equal(fresh.completedSeasons, 0);
    assert.ok(fresh.clubs.every((club) => club.picks.every((pick) => pick.value === 0)));
    assert.equal(
      buildDraftReport({ ...source, currentSeason: undefined }, 2029)!.throughYear,
      null,
    );
    assert.ok(fresh.clubs.every((club) => club.grade === null));
    assert.deepEqual(fresh.leaders, []);
    // The newest graded draft opens first.
    assert.equal(defaultDraftReportYear(source, draftReportYears(source.narrativeEvents)), 2026);
    // With nothing graded, the newest class that has played since; else the newest.
    const nothing = { ...source, yearlyStats: {}, currentSeason: undefined };
    assert.equal(defaultDraftReportYear(nothing, [2029, 2026]), 2029);
    assert.equal(defaultDraftReportYear(nothing, []), null);
    const early = {
      ...source,
      yearlyStats: { '2027': source.yearlyStats['2027']!.slice(0, 2) },
      currentSeason: undefined,
    };
    assert.equal(defaultDraftReportYear(early, [2029, 2026]), 2026);
  }));

test('a class with only one completed season is graded provisionally, or not at all', () =>
  withTeams((teams) => {
    const { source } = fixture(teams);
    const oneSeason = {
      ...source,
      yearlyStats: { '2027': source.yearlyStats['2027']! },
      currentSeason: undefined,
    };
    const report = buildDraftReport(oneSeason, 2026)!;
    assert.equal(report.completedSeasons, 1);
    assert.equal(report.provisional, true);
    assert.equal(report.graded, typicalClassValue(report.clubs.map((club) => club.total)) >= 0.5);
    assert.equal(report.throughYear, 2027);
    assert.equal(report.inProgress, false);
  }));

test('a low pick with an honor has made it, a low pick with a bench career has not', () =>
  withTeams((teams) => {
    const players = teams.giants.fielders.slice(0, 8);
    const [ace, sleeper] = players as [Player, Player];
    const regular = () => batting('lg', { pa: 600, ab: 530, s: 95, d: 22, hr: 13, bb: 55 });
    const yearlyStats = {
      '2027': [
        // A league of average regulars, so one star barely moves the averages.
        ...teams.tigers.fielders
          .slice(0, 9)
          .map((player) => seasonRecord(2027, player, 'tigers', regular(), '一塁手')),
        seasonRecord(
          2027,
          ace,
          'giants',
          batting(ace.name, { pa: 640, ab: 560, s: 120, d: 34, hr: 36, bb: 70 }),
          '遊撃手',
        ),
        // Half a season of league-average hitting: about one win.
        seasonRecord(
          2027,
          sleeper,
          'giants',
          batting(sleeper.name, { pa: 300, ab: 265, s: 47, d: 11, hr: 7, bb: 28 }),
          '一塁手',
        ),
      ],
    };
    const events: NarrativeEvent[] = players.map((player, index) =>
      draftEvent(2026, 'giants', index === 1 ? 5 : (index % 6) + 1, player, 40 + index),
    );
    const rookieOfYear: SeasonHonorRecord = {
      year: 2027,
      league: 'central',
      honorId: 'rookieOfYear',
      playerId: sleeper.id,
      playerName: sleeper.name,
      teamKey: 'giants',
      summary: '',
    };
    const source: DraftReportSource = {
      teams,
      retiredPlayers: [],
      overseasPlayers: [],
      leagueCareerAccumulated: {},
      yearlyStats,
      championHistory: [],
      awardHistory: [],
      honorHistory: [rookieOfYear],
      narrativeEvents: { '2026': events },
    };
    const find = (report: ReturnType<typeof buildDraftReport>) =>
      report!.clubs[0]!.picks.find((pick) => pick.playerId === sleeper.id)!;
    const honored = find(buildDraftReport(source, 2026));
    assert.equal(honored.round, 5);
    assert.equal(honored.classRank, 2, 'second of eight: inside the best quarter');
    assert.ok(honored.value > 0.5 && honored.value < 4);
    assert.deepEqual(honored.honors, ['新人王']);
    assert.equal(honored.lateRoundStar, true);
    const plain = find(buildDraftReport({ ...source, honorHistory: [] }, 2026));
    assert.equal(plain.lateRoundStar, false);
  }));
