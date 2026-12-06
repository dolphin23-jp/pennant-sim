import assert from 'node:assert/strict';
import test from 'node:test';

import {
  REFERENCE_PITCHER_RATINGS,
  configureRandom,
  createFictionalLeagueHistory,
  expectedHomeRunRatePerPlateAppearance,
  initSettledTeams,
  initTeams,
  resetRandom,
  simAB,
  type Player,
  type YearlyPlayerRecords,
} from '../src/engine';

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

/** 30+ home-run seasons per season in the 100 settled live seasons of the recorded balance
 * baseline (baseline/season-stats.json, seed 20260723) on the engine the history is
 * calibrated to. 7c: 4.4 before the opening world settled at its played level and the
 * home-run rate was lowered to NPB's band. A world's own count swings widely with the
 * sluggers it happens to have (one world's history here averages 6.8, another's 1.8), so the
 * history is averaged over six worlds; set against live play on the same worlds (22 worlds
 * measured in 7c) it came to 0.97 of it. 7d: 2.9 before the batting tail was brought to
 * NPB's (a steeper power curve above 70, アーチスト learned from play, foreign sluggers); the
 * history's own home runs were scaled to it (LEAGUE_HISTORY_BALANCE.batting.homeRunScale),
 * and its six worlds here average 5.3. */
const LIVE_THIRTY_HOME_RUN_SEASONS = 5.5;

const referencePitcher: Player = {
  id: 'reference-pitcher',
  name: '基準 投手',
  age: 28,
  tk: 'giants',
  isP: true,
  role: '先発',
  mat: '通常',
  hand: { th: '右' },
  p: {
    vel: REFERENCE_PITCHER_RATINGS.velocity,
    nobi: REFERENCE_PITCHER_RATINGS.movement,
    ctrl: REFERENCE_PITCHER_RATINGS.control,
    stam: 60,
    fld: 50,
    pitches: [
      { type: 'スライダー', shr: REFERENCE_PITCHER_RATINGS.breakingBall, brk: 50, ctl: 50 },
    ],
  },
  pot: {},
  specials: [],
  specialLevels: {},
  trainPolicy: 'balanced',
};

function batterWithPower(power: number, hand: '右' | '左'): Player {
  return {
    id: `batter-${power}-${hand}`,
    name: '検証 打者',
    age: 28,
    tk: 'giants',
    isP: false,
    pos: '一塁手',
    mat: '通常',
    hand: { bat: hand },
    p: { cf: 50, cb: 50, pw: power, dc: 50, sp: 50, df: 50, arm: 50, stam: 50 },
    pot: {},
    specials: [],
    specialLevels: {},
    trainPolicy: 'balanced',
  };
}

test('the home-run expectation matches simAB within 15% at power 60, 100 and 130', () => {
  const plateAppearances = 60_000;
  try {
    for (const power of [60, 100, 130]) {
      configureRandom(mulberry32(7_000 + power), () => 1);
      // Alternate the batter's side so the platoon edge evens out, as the expectation assumes.
      const batters = [batterWithPower(power, '右'), batterWithPower(power, '左')];
      let homeRuns = 0;
      for (let index = 0; index < plateAppearances; index += 1) {
        const outcome = simAB(
          referencePitcher,
          batters[index % 2]!,
          {
            pStam: 100,
            isPinch: false,
            isLead: false,
            highLeverage: false,
            bases: [false, false, false],
            outs: 0,
            fieldingLineup: [],
          },
          // A catcher's lead of 100 and full mastery leave the matchup's rates unscaled.
          100,
          1,
          1,
          { homeRun: 1, hit: 1 },
          0,
        );
        if (outcome.result === 'HR') homeRuns += 1;
      }
      const simulated = homeRuns / plateAppearances;
      const expected = expectedHomeRunRatePerPlateAppearance(power);
      assert.ok(
        Math.abs(simulated / expected - 1) <= 0.15,
        `power ${power}: simAB ${(simulated * 600).toFixed(1)} HR/600 PA, expectation ${(expected * 600).toFixed(1)}`,
      );
    }
  } finally {
    resetRandom();
  }
});

test('the home-run expectation rises with power and with アーチスト, without a ceiling below 130', () => {
  const rates = [40, 60, 80, 100, 120, 130].map((power) =>
    expectedHomeRunRatePerPlateAppearance(power),
  );
  for (let index = 1; index < rates.length; index += 1)
    assert.ok(rates[index]! > rates[index - 1]!);
  assert.ok(
    expectedHomeRunRatePerPlateAppearance(110, { slugger: true }) >
      expectedHomeRunRatePerPlateAppearance(110),
  );
  // More strikeouts leave fewer balls in play to carry out.
  assert.ok(
    expectedHomeRunRatePerPlateAppearance(100, { contact: 90 }) >
      expectedHomeRunRatePerPlateAppearance(100, { contact: 40 }),
  );
});

/** Seasons in which the books hold every club's lineup: 100 or more batters with 400 PA. */
function fullLineupSeasons(yearlyStats: YearlyPlayerRecords) {
  return Object.values(yearlyStats).filter(
    (records) =>
      records.filter((record) => record.stats.type === 'bat' && record.stats.pa >= 400).length >=
      100,
  );
}

test('a generated history has about as many 30-homer seasons a year as live play', () => {
  const perSeason: number[] = [];
  try {
    const worlds = [11, 12, 13, 14, 15, 16];
    for (const seed of worlds) {
      configureRandom(mulberry32(seed), () => 1);
      const history = createFictionalLeagueHistory(initSettledTeams(2026), {
        endYear: 2025,
        seasons: 20,
        seed,
        legendsPerTeam: 2,
      });
      const seasons = fullLineupSeasons(history.yearlyStats);
      // A world whose regulars came up late records fewer of them (one here records three).
      assert.ok(seasons.length >= 3, 'the last seasons record full lineups');
      for (const records of seasons)
        perSeason.push(
          records.filter((record) => record.stats.type === 'bat' && record.stats.hr >= 30).length,
        );
    }
    assert.ok(perSeason.length >= 4 * worlds.length, `full-lineup seasons: ${perSeason.length}`);
  } finally {
    resetRandom();
  }
  const mean = perSeason.reduce((total, count) => total + count, 0) / perSeason.length;
  assert.ok(
    Math.abs(mean / LIVE_THIRTY_HOME_RUN_SEASONS - 1) <= 0.4,
    `${mean.toFixed(2)} 30-homer seasons a year against ${LIVE_THIRTY_HOME_RUN_SEASONS} live`,
  );
});

/** Played seasons (3 worlds × 10, with the bullpen as 7a uses it): the league's holds
 * leader each season, and each club's top saves. */
const LIVE_HOLDS_LEADER = 26.5;
const LIVE_CLUB_TOP_SAVES = 26.7;

test('the bullpen books of the history sit where played seasons do, so records are not set at once', () => {
  // 7c (docs/improvement-proposals-2.md 2.3.6): the history's top setup man held 12-14 a
  // season, and a played season set a new league record for holds in a quarter of seasons.
  const leaders: number[] = [];
  const clubSaves: number[] = [];
  try {
    configureRandom(mulberry32(13), () => 1);
    const history = createFictionalLeagueHistory(initSettledTeams(2026), {
      endYear: 2025,
      seasons: 20,
      seed: 13,
      legendsPerTeam: 2,
    });
    for (const records of Object.values(history.yearlyStats)) {
      const pitching = records.flatMap((record) =>
        record.stats.type === 'pit' ? [{ teamKey: record.teamKey, stats: record.stats }] : [],
      );
      // The history reconstructs a bullpen only for its recent seasons.
      if (!pitching.some(({ stats }) => stats.hld > 0)) continue;
      leaders.push(Math.max(...pitching.map(({ stats }) => stats.hld)));
      const top = new Map<string, number>();
      for (const { teamKey, stats } of pitching)
        top.set(teamKey, Math.max(top.get(teamKey) ?? 0, stats.sv));
      // Clubs whose closer the history has reconstructed.
      clubSaves.push(...[...top.values()].filter((saves) => saves > 0));
    }
  } finally {
    resetRandom();
  }
  assert.ok(leaders.length >= 5, `seasons with a bullpen: ${leaders.length}`);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(
    Math.abs(mean(leaders) / LIVE_HOLDS_LEADER - 1) <= 0.25,
    `holds leader ${mean(leaders).toFixed(1)} a season against ${LIVE_HOLDS_LEADER} played`,
  );
  assert.ok(
    Math.abs(mean(clubSaves) / LIVE_CLUB_TOP_SAVES - 1) <= 0.25,
    `a club's top saves ${mean(clubSaves).toFixed(1)} against ${LIVE_CLUB_TOP_SAVES} played`,
  );
});

test('generated seasons keep runs, one closer a club-season and a sane saves book', () => {
  const history = createFictionalLeagueHistory(initTeams(), {
    endYear: 2025,
    seasons: 20,
    seed: 4242,
    legendsPerTeam: 2,
  });
  const closers = new Map<string, number>();
  for (const records of Object.values(history.yearlyStats))
    for (const record of records) {
      const stats = record.stats;
      if (stats.type === 'bat') {
        assert.ok(stats.r >= stats.hr, 'every home run is a run');
        assert.equal(stats.s + stats.d + stats.t + stats.hr, stats.h, 'hits add up');
        assert.ok(stats.ab <= stats.pa);
      } else {
        assert.ok(stats.r >= stats.er, 'earned runs are runs');
        if (stats.sv > 0) {
          const key = `${record.teamKey}:${record.year}`;
          closers.set(key, (closers.get(key) ?? 0) + 1);
        }
      }
    }
  assert.ok(closers.size > 0);
  assert.ok(
    [...closers.values()].every((count) => count === 1),
    'saves go to one closer a club-season; the rest of the bullpen holds leads',
  );
  const careerSaves = Object.values(history.careerStats)
    .map((stats) => (stats.type === 'pit' ? stats.sv : 0))
    .sort((first, second) => second - first);
  assert.ok(careerSaves[0]! <= 450, `all-time saves top ${careerSaves[0]}`);
  assert.ok(careerSaves.filter((saves) => saves >= 300).length <= 3);
});
