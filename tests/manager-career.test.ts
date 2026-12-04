// 監督キャリア: the owner dismisses a manager whose trust runs out (at ふつう and きびしい),
// other clubs offer the job, and the manager carries on at the club chosen.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC } from '../src/data';
import {
  bestLineup,
  calcStandings,
  configureRandom,
  generateSchedule,
  initSettledTeams,
  initTeams,
  isDismissal,
  isDismissalRisk,
  JOB_OFFER_COUNT,
  jobOffers,
  managedIn,
  managerTenures,
  REHIRE_TRUST,
  resetRandom,
  type Difficulty,
  type TeamKey,
} from '../src/engine';
import { summarizeAutoYear } from '../src/state/autoAdvanceReport';
import { buildCollectionBadges } from '../src/state/collection';
import {
  advanceOneYear,
  advanceYearPhase,
  applyChampionship,
  applySkip,
  initialState,
  takeNewJob,
  type RuntimeState,
} from '../src/state/runtime';
import { migrateSaveData } from '../src/state/storage';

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

test('the dismissal line and the warning follow the difficulty', () => {
  assert.equal(isDismissal(0, 'easy'), false);
  assert.equal(isDismissal(0, 'normal'), true);
  assert.equal(isDismissal(0, undefined), true);
  assert.equal(isDismissal(1, 'normal'), false);
  assert.equal(isDismissal(15, 'hard'), true);
  assert.equal(isDismissal(16, 'hard'), false);
  // The owner warns within 15 of the line, and never at やさしい.
  assert.equal(isDismissalRisk(15, 'normal'), true);
  assert.equal(isDismissalRisk(16, 'normal'), false);
  assert.equal(isDismissalRisk(30, 'hard'), true);
  assert.equal(isDismissalRisk(15, 'hard'), true, 'on the line mid-season is the gravest risk');
  assert.equal(isDismissalRisk(31, 'hard'), false);
  assert.equal(isDismissalRisk(5, 'easy'), false);
});

test('the job offers come from struggling clubs, the same ones every time', () => {
  const ranks = Object.fromEntries(
    [...CENTRAL, ...PACIFIC].map((key, index) => [key, (index % 6) + 1]),
  ) as Record<TeamKey, number>;
  const offers = jobOffers(ranks, 'giants', 2030);
  assert.equal(offers.length, JOB_OFFER_COUNT);
  assert.equal(new Set(offers).size, offers.length);
  assert.ok(!offers.includes('giants'));
  assert.ok(offers.every((key) => ranks[key] >= 4));
  assert.deepEqual(jobOffers(ranks, 'giants', 2030), offers);
  // With too few struggling clubs the league fills the list, the lowest-placed first.
  const fewStruggling = { ...ranks };
  for (const key of [...CENTRAL, ...PACIFIC]) fewStruggling[key] = 2;
  fewStruggling.carp = 6;
  const filled = jobOffers(fewStruggling, 'giants', 2030);
  assert.equal(filled.length, JOB_OFFER_COUNT);
  assert.equal(filled[0], 'carp');
});

test('a save from before clubs could change has one tenure at the user club', () => {
  const legacy = managerTenures({ history: [] }, 'tigers', 2026);
  assert.deepEqual(legacy, [{ teamKey: 'tigers', fromYear: 2026 }]);
  assert.ok(managedIn(legacy, 'tigers', 2040));
  assert.ok(!managedIn(legacy, 'tigers', 2025));
  const moved = [
    { teamKey: 'tigers' as TeamKey, fromYear: 2026, toYear: 2029, dismissed: true },
    { teamKey: 'carp' as TeamKey, fromYear: 2030 },
  ];
  assert.ok(managedIn(moved, 'tigers', 2029));
  assert.ok(!managedIn(moved, 'tigers', 2030));
  assert.ok(managedIn(moved, 'carp', 2030));
  assert.ok(!managedIn(moved, 'carp', 2029));
});

/** A season played out with the user's club last against a pennant goal. */
function lastPlaceSeason(trust: number, difficulty: Difficulty): RuntimeState {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const start: RuntimeState = {
    ...initialState,
    worldId: 'manager-career-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'tigers',
    viewTeam: 'tigers',
    lineup: bestLineup(teams.tigers),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    manager: {
      trust,
      expectation: { year: 2026, targetRank: 1, label: 'リーグ優勝', strengthRank: 1 },
      history: [],
      difficulty,
    },
  };
  const played = applySkip(start, 'season');
  // Whatever the dice said, the club finished last.
  const standings = { ...played.standings };
  for (const key of CENTRAL) {
    const rank = standings[key].rank ?? 1;
    standings[key] = { ...standings[key], rank: key === 'tigers' ? 6 : Math.min(rank, 5) };
  }
  return { ...played, standings };
}

const season = (() => {
  configureRandom(mulberry32(20261204), () => Date.UTC(2026, 0, 1));
  try {
    return lastPlaceSeason(5, 'normal');
  } finally {
    resetRandom();
  }
})();

test('trust run out at ふつう costs the job, with offers from other clubs', () => {
  configureRandom(mulberry32(1), () => Date.UTC(2026, 0, 1));
  try {
    const crowned = applyChampionship(season, 'hawks', 'giants');
    const manager = crowned.manager;
    assert.equal(manager.trust, 0);
    assert.equal(manager.difficulty, 'normal', 'the evaluation keeps the difficulty');
    const last = manager.history.at(-1)!;
    assert.equal(last.teamKey, 'tigers');
    assert.equal(last.dismissed, true);
    assert.ok(manager.dismissal);
    assert.equal(manager.dismissal.teamKey, 'tigers');
    assert.equal(manager.dismissal.year, 2026);
    assert.equal(manager.dismissal.offers.length, JOB_OFFER_COUNT);
    assert.ok(!manager.dismissal.offers.includes('tigers'));
    assert.deepEqual(manager.tenures, [
      { teamKey: 'tigers', fromYear: 2026, toYear: 2026, dismissed: true },
    ]);
    assert.ok(crowned.notices.some((notice) => notice.title === '阪神の監督を解任'));

    // おまかせ's report of the year stopped by the dismissal reads the season as it stands.
    const report = summarizeAutoYear(crowned, crowned, 2026);
    assert.ok(report);
    assert.ok(
      (report.watchedPlayers ?? []).some((player) => !player.seasonLine.includes('一軍出場なし')),
      'the season lines come from the running totals before the year closes',
    );

    // おまかせ stops before the winter until a club is chosen.
    const waiting = advanceYearPhase(crowned, 'offseason');
    assert.equal(waiting.season.year, 2026);
    assert.equal(advanceOneYear(crowned).season.year, 2026);

    // A club that did not offer cannot be taken.
    const notOffered = [...CENTRAL, ...PACIFIC].find(
      (key) => key !== 'tigers' && !manager.dismissal!.offers.includes(key),
    )!;
    assert.equal(takeNewJob(crowned, notOffered), crowned);

    const chosen = manager.dismissal.offers[0]!;
    const hired = takeNewJob(crowned, chosen);
    assert.equal(hired.playerTeam, chosen);
    assert.equal(hired.viewTeam, chosen);
    assert.equal(hired.manager.trust, REHIRE_TRUST);
    assert.equal(hired.manager.dismissal, undefined);
    assert.deepEqual(hired.manager.tenures, [
      { teamKey: 'tigers', fromYear: 2026, toYear: 2026, dismissed: true },
      { teamKey: chosen, fromYear: 2027 },
    ]);
    assert.deepEqual(hired.coachingStaff, {});
    assert.ok(hired.lineup.length > 0);
    const roster = new Set(hired.teams![chosen].fielders.map((player) => player.id));
    assert.ok(hired.lineup.every((player) => roster.has(player.id)));
    // The history keeps the old club's seasons.
    assert.equal(hired.manager.history.at(-1)!.teamKey, 'tigers');

    // The winter then opens at the new club, and its owner sets the goal.
    const winter = advanceYearPhase(hired, 'offseason');
    assert.equal(winter.season.year, 2027);
    assert.equal(winter.playerTeam, chosen);
    assert.equal(winter.manager.expectation?.year, 2027);
  } finally {
    resetRandom();
  }
});

test('やさしい never dismisses, and きびしい dismisses at 15', () => {
  configureRandom(mulberry32(2), () => Date.UTC(2026, 0, 1));
  try {
    const easy = applyChampionship(
      { ...season, manager: { ...season.manager, difficulty: 'easy', trust: 0 } },
      'hawks',
      'giants',
    );
    assert.equal(easy.manager.trust, 0);
    assert.equal(easy.manager.dismissal, undefined);
    assert.equal(easy.manager.history.at(-1)!.dismissed, undefined);

    const hard = applyChampionship(
      { ...season, manager: { ...season.manager, difficulty: 'hard', trust: 30 } },
      'hawks',
      'giants',
    );
    assert.ok(hard.manager.trust <= 15);
    assert.ok(hard.manager.dismissal);

    // Close to the line, the owner warns instead.
    const warned = applyChampionship(
      { ...season, manager: { ...season.manager, difficulty: 'normal', trust: 25 } },
      'hawks',
      'giants',
    );
    assert.equal(warned.manager.trust, 10);
    assert.equal(warned.manager.dismissal, undefined);
    const notice = warned.notices.find((entry) => entry.id === 'manager:2026:tigers');
    assert.match(notice?.body ?? '', /解任もありうる/);
    assert.equal(notice?.tone, 'warn');
  } finally {
    resetRandom();
  }
});

test('a save keeps the tenures and a dismissal still waiting for a club', () => {
  const teams = initSettledTeams(2026);
  const base = {
    teams,
    playerTeam: 'tigers' as TeamKey,
    viewTeam: 'tigers' as TeamKey,
    season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  };
  const expectation = { year: 2026, targetRank: 1, label: 'リーグ優勝', strengthRank: 1 };
  const save = migrateSaveData({
    ...base,
    manager: {
      trust: 0,
      expectation,
      history: [],
      tenures: [
        { teamKey: 'tigers', fromYear: 2026, toYear: 2026, dismissed: true },
        { teamKey: 'nowhere', fromYear: 2027 },
      ],
      dismissal: { year: 2026, teamKey: 'tigers', offers: ['carp', 'nowhere', 'lions'] },
    },
  });
  assert.deepEqual(save?.manager?.tenures, [
    { teamKey: 'tigers', fromYear: 2026, toYear: 2026, dismissed: true },
  ]);
  assert.deepEqual(save?.manager?.dismissal, {
    year: 2026,
    teamKey: 'tigers',
    offers: ['carp', 'lions'],
  });
});

test('the collection counts each club while the manager led it', () => {
  const champion = (year: number, club: TeamKey) => ({
    year,
    champion: club,
    runnerUp: 'hawks' as TeamKey,
    keyBatters: [],
    keyPitchers: [],
  });
  const input = {
    playerTeam: 'carp' as TeamKey,
    currentYear: 2032,
    startYear: 2026,
    teams: null,
    retiredPlayers: [],
    overseasPlayers: [],
    currentAccumulated: {},
    leagueCareerAccumulated: {},
    yearlyStats: {},
    // 阪神 won in 2028 (the manager's), and again in 2031 (after the manager left).
    championHistory: [champion(2028, 'tigers'), champion(2031, 'tigers')],
    awardHistory: [],
    honorHistory: [],
    achievementHistory: [],
    historySource: {
      teams: null,
      retiredPlayers: [],
      overseasPlayers: [],
      leagueCareerAccumulated: {},
      yearlyStats: {},
      championHistory: [],
      awardHistory: [],
      honorHistory: [],
      narrativeEvents: {},
    },
  } as unknown as Parameters<typeof buildCollectionBadges>[0];
  const tenures = [
    { teamKey: 'tigers' as TeamKey, fromYear: 2026, toYear: 2029, dismissed: true },
    { teamKey: 'carp' as TeamKey, fromYear: 2030 },
  ];
  const badge = (badges: ReturnType<typeof buildCollectionBadges>, id: string) =>
    badges.find((entry) => entry.id === id);
  const withTenures = buildCollectionBadges({ ...input, tenures });
  assert.equal(badge(withTenures, 'first-pennant')?.unlocked, true);
  // Without tenures only the current club counts.
  const currentOnly = buildCollectionBadges(input);
  assert.equal(badge(currentOnly, 'first-pennant')?.unlocked, false);
});
