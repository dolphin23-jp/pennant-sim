// 挑戦型の実績: badges for feats with a handicap, read from the owner's season records.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  bestLineup,
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  seededRandom,
  type ManagerSeason,
  type ManagerTenure,
  type MidTermGoal,
  type TeamKey,
} from '../src/engine';
import { buildChallengeBadges } from '../src/state/collection';
import type { HistorySource } from '../src/state/history';
import { applyChampionship, applySkip, initialState } from '../src/state/runtime';

const noHistory = {
  teams: null,
  retiredPlayers: [],
  overseasPlayers: [],
  leagueCareerAccumulated: {},
  yearlyStats: {},
  championHistory: [],
  awardHistory: [],
  honorHistory: [],
  narrativeEvents: {},
} as HistorySource;

function season(
  year: number,
  finalRank: number,
  extra: Partial<ManagerSeason> = {},
  teamKey: TeamKey = 'tigers',
): ManagerSeason {
  return {
    year,
    targetRank: 3,
    targetLabel: 'CS進出',
    finalRank,
    postseason: 'none',
    grade: 'B',
    trustBefore: 50,
    trustAfter: 50,
    budgetChange: 0,
    comment: '',
    teamKey,
    ...extra,
  };
}

const unlocked = (
  managerHistory: ManagerSeason[],
  tenures: ManagerTenure[] = [{ teamKey: 'tigers', fromYear: 2026 }],
  midTermHistory: MidTermGoal[] = [],
) =>
  Object.fromEntries(
    buildChallengeBadges(
      { managerHistory, midTermHistory, historySource: noHistory, championHistory: [] },
      tenures,
      [],
    ).map((badge) => [badge.id, badge.unlocked ? (badge.unlockedYear ?? true) : false]),
  );

test('nothing is unlocked by an ordinary career, and every badge is in the challenge set', () => {
  const badges = buildChallengeBadges(
    { managerHistory: [season(2026, 3)], historySource: noHistory, championHistory: [] },
    [{ teamKey: 'tigers', fromYear: 2026 }],
    [],
  );
  assert.equal(badges.length, 8);
  assert.ok(badges.every((badge) => badge.category === 'challenge' && !badge.unlocked));
});

test('下剋上 and 最下位から頂点へ follow the club from last place', () => {
  const rise = unlocked([season(2026, 6), season(2027, 1)]);
  assert.equal(rise.gekokujo, 2027);
  // Last, then 日本一 two years on.
  const climb = unlocked([
    season(2026, 6),
    season(2027, 4),
    season(2028, 2, { postseason: 'champion' }),
  ]);
  assert.equal(climb['last-to-top-3y'], 2028);
  assert.equal(climb.gekokujo, false);
  // Four years on is too late.
  const slow = unlocked([
    season(2026, 6),
    season(2027, 5),
    season(2028, 4),
    season(2029, 3),
    season(2030, 1, { postseason: 'champion' }),
  ]);
  assert.equal(slow['last-to-top-3y'], false);
  // The last place of another club does not count.
  const elsewhere = unlocked([season(2026, 6, {}, 'carp'), season(2027, 1)]);
  assert.equal(elsewhere.gekokujo, false);
  // A year closed: the season review gives the rank even before the manager's tenure.
  const reviewed = buildChallengeBadges(
    {
      managerHistory: [season(2027, 1)],
      historySource: {
        ...noHistory,
        narrativeEvents: {
          '2026': [
            { type: 'seasonReview', teamKey: 'tigers', rank: 6 } as never,
            { type: 'seasonReview', teamKey: 'carp', rank: 1 } as never,
          ],
        },
      },
      championHistory: [],
    },
    [{ teamKey: 'tigers', fromYear: 2027 }],
    [],
  );
  assert.equal(reviewed.find((badge) => badge.id === 'gekokujo')?.unlockedYear, 2027);
});

test('the handicap badges read the season record', () => {
  assert.equal(unlocked([season(2026, 1, { payrollRank: 6 })])['payroll-underdog'], 2026);
  assert.equal(unlocked([season(2026, 1, { payrollRank: 5 })])['payroll-underdog'], false);
  assert.equal(
    unlocked([season(2026, 2, { postseason: 'champion', homegrownOnly: true })])[
      'homegrown-champion'
    ],
    2026,
  );
  assert.equal(
    unlocked([season(2026, 1, { homegrownOnly: true })])['homegrown-champion'],
    false,
    'a pennant is not the Japan Series',
  );
  assert.equal(unlocked([season(2026, 1, { foreignFree: true })])['no-foreign-pennant'], 2026);
  assert.equal(unlocked([season(2026, 1, { foreignFree: false })])['no-foreign-pennant'], false);
  assert.equal(
    unlocked([season(2026, 1, { postseason: 'champion', difficulty: 'hard' })])['hard-champion'],
    2026,
  );
  // A season whose difficulty changed mid-way holds none.
  assert.equal(unlocked([season(2026, 1, { postseason: 'champion' })])['hard-champion'], false);
});

test('不死鳥 needs a title after a dismissal, and 有言実行 three plans met', () => {
  const tenures: ManagerTenure[] = [
    { teamKey: 'tigers', fromYear: 2026, toYear: 2027, dismissed: true },
    { teamKey: 'carp', fromYear: 2028 },
  ];
  const career = [
    season(2026, 1),
    season(2027, 6, { dismissed: true }),
    season(2028, 4, {}, 'carp'),
    season(2029, 1, {}, 'carp'),
  ];
  assert.equal(unlocked(career, tenures)['comeback-after-dismissal'], 2029);
  assert.equal(
    unlocked(career.slice(0, 3), tenures)['comeback-after-dismissal'],
    false,
    'the pennant before the dismissal does not count',
  );
  const plan = (fromYear: number, result: MidTermGoal['result']): MidTermGoal => ({
    kind: 'climax',
    teamKey: 'tigers',
    fromYear,
    toYear: fromYear + 2,
    result,
    settledYear: fromYear + 1,
  });
  const plans = [plan(2026, 'achieved'), plan(2028, 'failed'), plan(2031, 'achieved')];
  assert.equal(unlocked([], undefined, plans)['mid-term-thrice'], false);
  assert.equal(
    unlocked([], undefined, [...plans, plan(2034, 'achieved')])['mid-term-thrice'],
    2035,
  );
});

test('the owner records the season facts the badges read', () => {
  configureRandom(seededRandom(41), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const played = applySkip(
      {
        ...initialState,
        worldId: 'challenge-test',
        loading: false,
        screen: 'season',
        teams,
        playerTeam: 'tigers',
        viewTeam: 'tigers',
        lineup: bestLineup(teams.tigers),
        season: { year: 2026, schedule },
        standings: calcStandings(schedule),
        manager: {
          trust: 50,
          expectation: { year: 2026, targetRank: 3, label: 'CS進出', strengthRank: 3 },
          history: [],
          difficulty: 'hard',
        },
      },
      'season',
    );
    const record = applyChampionship(played, 'hawks', 'giants').manager.history.at(-1)!;
    assert.ok(record.payrollRank! >= 1 && record.payrollRank! <= 6);
    assert.equal(typeof record.foreignFree, 'boolean');
    assert.equal(typeof record.homegrownOnly, 'boolean');
    assert.equal(record.difficulty, 'hard');
    // Changed mid-season: the season holds no difficulty.
    const changed = applyChampionship(
      { ...played, manager: { ...played.manager, difficultyChangedYear: 2026 } },
      'hawks',
      'giants',
    ).manager.history.at(-1)!;
    assert.equal(changed.difficulty, undefined);
  } finally {
    resetRandom();
  }
});
