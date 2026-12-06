// 7d: the batting tail at NPB's level (.300 hitters and 30-homer seasons, with a 60-homer
// season now and then), and MLB as a career abroad: a player who leaves is メジャー挑戦中, not
// retired; the seasons there are generated from the ratings, kept on the player, and counted
// in 日米通算 milestones and 名球会; and a player who comes home brings back what MLB changed.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AT_BAT_BALANCE,
  FOREIGN_PLAYER_BALANCE,
  MLB_BALANCE,
  PLAYER_DEVELOPMENT_BALANCE,
} from '../src/data';
import {
  acquireSpecialFromPlay,
  advanceOverseasPlayers,
  applyMlbExperience,
  calcOVR,
  configureRandom,
  detectAchievements,
  detectCrossedIntermediateMilestones,
  generateBatter,
  generateMlbSeason,
  hitSkillMultiplier,
  initTeams,
  MLB_CHALLENGE_LABEL,
  mlbCareerStats,
  mlbYearlyRows,
  NICHIBEI_PREFIX,
  nichibeiCareerStats,
  resetRandom,
  type BatterStats,
  type MlbSeasonRecord,
  type Player,
} from '../src/engine';
import { migrateSaveData } from '../src/state/save/migrate';
import { buildHallOfFame, buildHallOfFameCandidates } from '../src/state/history';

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

function withRandom<T>(random: () => number, run: () => T): T {
  configureRandom(random, () => Date.UTC(2030, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const batterLine = (overrides: Partial<BatterStats> = {}): BatterStats => ({
  type: 'bat',
  name: '',
  g: 140,
  pa: 600,
  ab: 530,
  h: 150,
  s: 110,
  d: 25,
  t: 2,
  hr: 13,
  bb: 55,
  k: 90,
  rbi: 60,
  sb: 5,
  cs: 2,
  bnt: 2,
  sf: 4,
  r: 70,
  hbp: 5,
  gdp: 10,
  e: 3,
  ...overrides,
});

function fielder(overrides: Partial<Player> = {}): Player {
  const base = initTeams().giants.fielders[0]!;
  return {
    ...base,
    id: 'mlb-test-batter',
    age: 29,
    specials: [],
    specialLevels: {},
    growthLog: [],
    ...overrides,
  };
}

test('hit specials stack only up to the cap, so the best hitters do not run away', () => {
  const plain = fielder();
  assert.equal(hitSkillMultiplier(plain), 1);
  const stacked = fielder({
    specialLevels: { avg: 5, spray: 5, avg_gold: 1, spray_gold: 1 },
  });
  assert.equal(
    hitSkillMultiplier(stacked),
    AT_BAT_BALANCE.specials.maximumHitSkillMultiplier,
    'アベレージ5・広角打法5・安打製造機・広角砲 together stop at the cap',
  );
  assert.ok(hitSkillMultiplier(fielder({ specialLevels: { avg: 2 } })) > 1);
});

test('a regular with the power learns アーチスト from a season of play; a bench bat does not', () => {
  const slugger = fielder({ p: { ...fielder().p, pw: 135, cf: 60, cb: 60 } });
  const season = batterLine({ pa: 560 });
  // A draw of 0 meets any chance above zero.
  const learned = withRandom(
    () => 0,
    () => acquireSpecialFromPlay(slugger, season),
  );
  assert.equal(learned.learned?.id, 'slugger_gold');
  assert.equal(learned.player.specialLevels?.slugger_gold, 1);
  assert.ok((learned.player.specials ?? []).some((special) => special.id === 'slugger_gold'));

  const bench = withRandom(
    () => 0,
    () =>
      acquireSpecialFromPlay(
        slugger,
        batterLine({
          pa: PLAYER_DEVELOPMENT_BALANCE.specialAcquisition.minimumPlateAppearances - 1,
        }),
      ),
  );
  assert.equal(bench.learned, null);
  assert.equal(bench.player, slugger);

  // Below the rating each rule starts from, nothing is learned however the draw falls.
  const average = fielder({ p: { ...fielder().p, pw: 60, cf: 60, cb: 60 } });
  assert.equal(
    withRandom(
      () => 0,
      () => acquireSpecialFromPlay(average, season),
    ).learned,
    null,
  );
});

test('the slugger profile of a foreign batter raises the power its ratings are drawn around', () => {
  const draws = (shift?: { contact: number; power: number; speed: number }) =>
    withRandom(mulberry32(31), () =>
      Array.from({ length: 160 }, () =>
        generateBatter('foreign', 29, '一塁手', 73, shift ? { ratingShift: shift } : {}),
      ),
    );
  const mean = (players: Player[], key: 'pw' | 'cf') =>
    players.reduce((total, player) => total + Number(player.p[key] ?? 0), 0) / players.length;
  const plain = draws();
  const sluggers = draws(FOREIGN_PLAYER_BALANCE.sluggerProfile.shift);
  assert.ok(mean(sluggers, 'pw') > mean(plain, 'pw') + 12, 'more power');
  assert.ok(mean(sluggers, 'cf') < mean(plain, 'cf'), 'and less contact for it');
});

test('an MLB season is drawn from the ratings: a star plays every day, a fringe player in the minors', () => {
  const star = fielder({
    p: { ...fielder().p, cf: 140, cb: 140, pw: 140, dc: 130, sp: 120, df: 120, arm: 120 },
  });
  const fringe = fielder({
    p: { ...fielder().p, cf: 35, cb: 35, pw: 35, dc: 35, sp: 35, df: 35, arm: 35 },
  });
  assert.ok(calcOVR(star) >= MLB_BALANCE.regularOvr + 20);
  assert.ok(calcOVR(fringe) < MLB_BALANCE.benchOvr - 20);
  const random = mulberry32(5);
  const starSeason = generateMlbSeason(star, 2031, random);
  assert.equal(starSeason.level, 'majors');
  assert.equal(starSeason.regular, true);
  assert.equal(starSeason.year, 2031);
  assert.equal(starSeason.stats?.type, 'bat');
  assert.ok((starSeason.stats?.pa ?? 0) >= 400, `PA ${starSeason.stats?.pa}`);
  const fringeSeason = generateMlbSeason(fringe, 2031, random);
  assert.equal(fringeSeason.level, 'minors');
  assert.equal(fringeSeason.stats, undefined);
});

test('a player abroad gains one MLB season a year, once, and retiring there keeps the home club', () => {
  const abroad = fielder({
    tk: 'foreign',
    homeTeam: 'giants',
    abroadSince: 2030,
    mlbSeasons: 0,
    p: { ...fielder().p, cf: 120, cb: 120, pw: 120, dc: 110 },
  });
  const first = withRandom(mulberry32(9), () => advanceOverseasPlayers([abroad], 2031));
  const stayed = first.overseas.find((player) => player.id === abroad.id);
  assert.ok(stayed, 'one season is too soon to come back');
  assert.deepEqual(
    stayed.mlbStats?.map((season) => season.year),
    [2031],
  );
  // The same winter run again (a reload) does not draw the season twice.
  const again = withRandom(mulberry32(9), () => advanceOverseasPlayers([stayed], 2031));
  assert.equal(again.overseas.find((player) => player.id === abroad.id)?.mlbStats?.length ?? 0, 1);

  const veteran = { ...abroad, age: 40 };
  const ended = withRandom(mulberry32(11), () => advanceOverseasPlayers([veteran], 2031));
  const retired = ended.retired.find((player) => player.id === abroad.id);
  assert.ok(retired, 'past the playing age, a player abroad retires there');
  assert.equal(retired.mlbRetiredYear, 2031);
  assert.equal(retired.tk, 'giants');
  assert.equal(ended.overseas.length + ended.returning.length, 0);
  assert.equal(MLB_CHALLENGE_LABEL, 'メジャー挑戦中');
});

const majors = (year: number, regular: boolean, stats?: BatterStats): MlbSeasonRecord => ({
  year,
  age: 30,
  level: 'majors',
  regular,
  ...(stats ? { stats } : {}),
});
const minors = (year: number): MlbSeasonRecord => ({
  year,
  age: 30,
  level: 'minors',
  regular: false,
});

test('coming home: seasons as a regular sharpen the eye and bring 対エース○; the minors cost a little', () => {
  const regularYears = fielder({
    p: { ...fielder().p, dc: 70, cf: 90, cb: 80, pw: 85 },
    mlbStats: [
      majors(2031, true, batterLine()),
      majors(2032, true, batterLine()),
      majors(2033, true, batterLine()),
    ],
  });
  const back = withRandom(mulberry32(3), () => applyMlbExperience(regularYears, 2033));
  const gain = Math.min(
    MLB_BALANCE.returnEffects.maximumApproachGain,
    3 * MLB_BALANCE.returnEffects.approachGainPerRegularSeason,
  );
  assert.equal(back.p.dc, 70 + gain);
  assert.ok(Number(back.pot.dc ?? 0) >= 70 + gain, 'the ceiling keeps what MLB raised');
  assert.equal(back.specialLevels?.ace, 1);
  assert.equal(back.mlbReturn?.year, 2033);
  assert.equal(back.mlbReturn?.newSpecial, '対エース○');
  assert.deepEqual(back.mlbReturn?.changes, [{ param: 'dc', diff: gain }]);

  const minorYears = fielder({
    p: { ...fielder().p, dc: 70, cf: 90, cb: 80, pw: 85 },
    mlbStats: [minors(2031), minors(2032)],
  });
  const rusty = withRandom(mulberry32(4), () => applyMlbExperience(minorYears, 2032));
  // The best of 巧打・ミート・パワー (here 巧打) pays for two seasons in the minors.
  const loss = 90 - Number(rusty.p.cf);
  assert.ok(loss >= 2 && loss <= MLB_BALANCE.returnEffects.maximumRust, `lost ${loss}`);
  assert.equal(rusty.p.dc, 70);
  assert.equal(rusty.mlbReturn?.newSpecial, undefined);
});

test('MLB seasons make an MLB line, a 日米通算 line, and MLB rows for the year table', () => {
  const player = fielder({
    mlbStats: [
      majors(2031, true, batterLine({ h: 160, hr: 20 })),
      minors(2032),
      majors(2033, false, batterLine({ h: 40, hr: 4, pa: 200, ab: 180 })),
    ],
  });
  const mlb = mlbCareerStats(player)!;
  assert.equal(mlb.type, 'bat');
  assert.equal(mlb.type === 'bat' && mlb.h, 200);
  const npb = batterLine({ h: 1850, hr: 250, pa: 7000, ab: 6300 });
  const both = nichibeiCareerStats(npb, player)!;
  assert.equal(both.type === 'bat' && both.h, 2050);
  assert.equal(both.type === 'bat' && both.hr, 274);
  assert.equal(nichibeiCareerStats(npb, fielder()), npb, 'no MLB seasons, the NPB line alone');
  assert.deepEqual(
    mlbYearlyRows(player).map((row) => [row.year, row.teamAbbreviation]),
    [
      ['2033', 'MLB'],
      ['2031', 'MLB'],
    ],
  );
});

test('a milestone reached with MLB seasons counted is 日米通算', () => {
  const teams = initTeams();
  const base = teams.giants.fielders[0]!;
  const player: Player = {
    ...base,
    mlbStats: [majors(2031, true, batterLine({ h: 520, hr: 60 }))],
  };
  const withPlayer = {
    ...teams,
    giants: {
      ...teams.giants,
      fielders: teams.giants.fielders.map((each) => (each.id === base.id ? player : each)),
    },
  };
  const crossed = detectCrossedIntermediateMilestones(
    { [base.id]: batterLine({ h: 970, hr: 30 }) },
    { [base.id]: batterLine({ h: 985, hr: 31 }) },
    withPlayer,
    2034,
    '2034-05-01',
  );
  const hits = crossed.find((entry) => entry.id.startsWith('career-hits-mid'));
  assert.equal(hits?.threshold, 1500);
  assert.equal(hits?.label.startsWith('日米'), true, hits?.label);
  assert.equal(hits?.valueAfter, 1505);
  // Without the MLB seasons nothing was crossed.
  assert.equal(
    detectCrossedIntermediateMilestones(
      { [base.id]: batterLine({ h: 970, hr: 30 }) },
      { [base.id]: batterLine({ h: 985, hr: 31 }) },
      teams,
      2034,
      '2034-05-01',
    ).filter((entry) => entry.id.startsWith('career-hits-mid')).length,
    0,
  );
});

test('the 2000th hit counting MLB seasons is announced as 日米通算安打', () => {
  const teams = initTeams();
  const base = teams.giants.fielders[0]!;
  const player: Player = { ...base, mlbStats: [majors(2031, true, batterLine({ h: 520 }))] };
  const withPlayer = {
    ...teams,
    giants: {
      ...teams.giants,
      fielders: teams.giants.fielders.map((each) => (each.id === base.id ? player : each)),
    },
  };
  const events = detectAchievements({
    year: 2034,
    date: '2034-06-01',
    teams: withPlayer,
    beforeSeasonStats: {},
    afterSeasonStats: {},
    beforeCareerStats: { [base.id]: batterLine({ h: 1478 }) },
    afterCareerStats: { [base.id]: batterLine({ h: 1481 }) },
    yearlyStats: {},
  });
  const milestone = events.find((event) => event.kind === 'milestone');
  assert.equal(milestone?.metricLabel, `${NICHIBEI_PREFIX}安打`);
  assert.equal(milestone?.value, 2000);
});

test('名球会 counts a career that reached 2000 hits only with its MLB seasons, as 日米通算', () => {
  const teams = initTeams();
  const legend: Player = {
    ...teams.giants.fielders[0]!,
    mlbRetiredYear: 2034,
    mlbStats: [majors(2032, true, batterLine({ h: 180 })), majors(2033, true, batterLine())],
  };
  // 8b: a candidate waits five years after he retires (here from MLB, in 2034) for the
  // writers' vote; he is on the candidates' list meanwhile, not yet in the Hall.
  const source = {
    teams: {
      ...teams,
      giants: {
        ...teams.giants,
        fielders: teams.giants.fielders.filter((player) => player.id !== legend.id),
      },
    },
    retiredPlayers: [legend],
    overseasPlayers: [],
    leagueCareerAccumulated: { [legend.id]: batterLine({ h: 1700, pa: 6500, ab: 5900 }) },
    yearlyStats: {},
    championHistory: [],
    awardHistory: [],
    honorHistory: [],
    narrativeEvents: {},
  };
  const candidates = buildHallOfFameCandidates(source);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]!.status, 'waiting');
  assert.equal(candidates[0]!.eligibleYear, 2039);
  assert.ok(candidates[0]!.reasons.includes('日米通算2000安打'), candidates[0]!.reasons.join(','));
  assert.ok(candidates[0]!.careerLine.startsWith('日米通算 '));
  assert.equal(buildHallOfFame(source).length, 0);
});

test('a save from before 7d no longer files a player in MLB among the retired', () => {
  const teams = initTeams();
  const abroad: Player = { ...teams.giants.fielders[0]!, tk: 'foreign', homeTeam: 'giants' };
  const retiredForGood: Player = { ...teams.giants.fielders[1]!, id: 'long-retired' };
  const saveTeams = {
    ...teams,
    giants: {
      ...teams.giants,
      fielders: teams.giants.fielders.filter((player) => player.id !== abroad.id),
    },
  };
  const migrated = migrateSaveData({
    teams: saveTeams,
    playerTeam: 'giants',
    season: { year: 2030, schedule: [] },
    overseasPlayers: [abroad],
    retiredPlayers: [abroad, retiredForGood],
  });
  assert.ok(migrated);
  assert.deepEqual(
    (migrated.overseasPlayers ?? []).map((player) => player.id),
    [abroad.id],
  );
  assert.deepEqual(
    migrated.retiredPlayers.map((player) => player.id),
    ['long-retired'],
  );
});
