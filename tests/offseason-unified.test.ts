// The winter is one winter however it is run. The offseason screen and おまかせ (年単位で
// 進める) train the same players at the same point (before the markets), run the same
// two CPU trade rounds and the same draft (each club's scouts, 新人の適応); and the winter
// off heals last season's injuries and rests everyone before any of it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC, PLAYER_DEVELOPMENT_BALANCE } from '../src/data';
import {
  applyProEntryAdaptation,
  calcStandings,
  configureRandom,
  generateDraftProspects,
  generateSchedule,
  initTeams,
  openOffseason,
  recommendedLineup,
  registerExistingNames,
  resetRandom,
  restPlayerOverWinter,
  restTeamsOverWinter,
  runCpuDraft,
  runFullOffseason,
  seasonExpectation,
  withTeamContractDefaults,
} from '../src/engine';
import type { Player, TeamKey, Teams } from '../src/engine';
import { advanceYearPhase, initialState, type RuntimeState } from '../src/state/runtime';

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

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

/** A run that starts from `teams` alone: the names already taken (which decide how many
 * draws a new name takes) are this league's, not whatever an earlier test generated. */
function fromLeague<T>(seed: number, teams: Teams, run: () => T): T {
  return withSeed(seed, () => {
    registerExistingNames(teams);
    return run();
  });
}

const everyone = (teams: Teams): Player[] =>
  Object.values(teams).flatMap((team) => [...team.pitchers, ...team.fielders]);

/** Hurt and tire a few players on every club, the way the last week of a season leaves
 * them. */
function wornOut(teams: Teams): Teams {
  const next = { ...teams };
  for (const key of Object.keys(teams) as TeamKey[]) {
    const team = teams[key];
    next[key] = {
      ...team,
      pitchers: team.pitchers.map((player, index) =>
        index === 0
          ? { ...player, injuryDays: 70, injurySeverity: 'heavy' as const, fatigue: 60 }
          : index === 1
            ? { ...player, fatigue: 90 }
            : player,
      ),
      fielders: team.fielders.map((player, index) =>
        index === 0
          ? { ...player, injuryDays: 12, injurySeverity: 'mid' as const, catcherStreak: 6 }
          : player,
      ),
    };
  }
  return next;
}

test('the winter off heals any injury the game hands out and rests everyone', () => {
  const longest = PLAYER_DEVELOPMENT_BALANCE.injury.recoveryDays.heavy.maximum;
  assert.ok(PLAYER_DEVELOPMENT_BALANCE.injury.winterRecoveryGames > longest);
  const [player] = initTeams().giants.pitchers;
  const hurt: Player = {
    ...player!,
    injuryDays: longest,
    injurySeverity: 'heavy',
    fatigue: 80,
    catcherStreak: 4,
  };
  const rested = restPlayerOverWinter(hurt);
  assert.equal(rested.injuryDays, 0);
  assert.equal(rested.injurySeverity, undefined);
  assert.equal(rested.fatigue, 0);
  assert.equal(rested.catcherStreak, 0);
  // An injury longer than the winter (none today) would carry the rest into spring.
  const winter = PLAYER_DEVELOPMENT_BALANCE.injury.winterRecoveryGames;
  const longer = restPlayerOverWinter({ ...hurt, injuryDays: winter + 30 });
  assert.equal(longer.injuryDays, 30);
  assert.equal(longer.injurySeverity, 'heavy');

  // Healthy, rested players and clubs keep their objects.
  const teams = initTeams();
  assert.equal(restPlayerOverWinter(teams.giants.fielders[0]!), teams.giants.fielders[0]);
  assert.equal(restTeamsOverWinter(teams), teams);
});

test('the winter opens with every player healed and rested, on either path', () => {
  const teams = withSeed(4401, () => wornOut(withTeamContractDefaults(initTeams())));
  assert.ok(everyone(teams).some((player) => (player.injuryDays ?? 0) > 0));
  const opened = withSeed(4402, () => openOffseason(teams, { year: 2026, userTeam: 'giants' }));
  const full = withSeed(4402, () =>
    runFullOffseason(teams, {
      year: 2026,
      seasonStats: {},
      draftOrder: [...CENTRAL, ...PACIFIC],
      userTeam: 'giants',
    }),
  );
  for (const result of [opened.teams, full.teams]) {
    for (const player of everyone(result)) {
      assert.equal(player.injuryDays ?? 0, 0, `${player.name} is still hurt`);
      assert.equal(player.fatigue ?? 0, 0, `${player.name} is still tired`);
      assert.equal(player.catcherStreak ?? 0, 0);
    }
  }
});

test('おまかせ trains the opened rosters once, before the markets, at no cost to any draw', () => {
  const teams = withSeed(4411, () => withTeamContractDefaults(initTeams()));
  const options = {
    year: 2026,
    seasonStats: {},
    draftOrder: [...CENTRAL, ...PACIFIC] as TeamKey[],
    userTeam: 'giants' as TeamKey,
  };
  const seen: Teams[] = [];
  const hooked = fromLeague(4412, teams, () =>
    runFullOffseason(teams, {
      ...options,
      develop: (opened) => {
        seen.push(opened);
        return opened;
      },
    }),
  );
  const plain = fromLeague(4412, teams, () => runFullOffseason(teams, options));
  assert.equal(seen.length, 1, 'trained once');
  // The hook sees the rosters before anyone signs: the winter's arrivals other than the
  // draft (free agents, foreign players) are not on them yet.
  assert.ok(hooked.freeAgentSignings + hooked.foreignSignings > 0, 'the markets signed someone');
  const before = new Set(everyone(seen[0]!).map((player) => player.id));
  const drafted = new Set(hooked.draftPicks.map((pick) => pick.id));
  const arrivals = everyone(hooked.teams).filter(
    (player) => !before.has(player.id) && !drafted.has(player.id),
  );
  assert.ok(arrivals.length > 0, 'signed after the hook ran');
  // And a hook that changes nothing changes nothing.
  assert.deepEqual(hooked, plain);
});

test('the おまかせ draft is the draft screen’s: the scouted class, adapted on entry', () => {
  const teams = withSeed(4421, () => withTeamContractDefaults(initTeams()));
  const order = [...CENTRAL, ...PACIFIC] as TeamKey[];
  const scoutingByTeam = Object.fromEntries(order.map((key, index) => [key, 52 + index * 3]));
  const year = 2026;
  const adapted = fromLeague(4422, teams, () =>
    runCpuDraft(teams, 6, undefined, order, { scoutingByTeam, year, adaptRookies: true }),
  );
  // The same draft by hand: the class the draft screen draws, the same scouts, then the
  // screen's 新人の適応 on the picks.
  const byHand = fromLeague(4422, teams, () => {
    const prospects = generateDraftProspects();
    return runCpuDraft(teams, 6, undefined, order, { scoutingByTeam, year, prospects });
  });
  assert.deepEqual(
    adapted.picks.map((pick) => [pick.id, pick.teamKey, pick.round]),
    byHand.picks.map((pick) => [pick.id, pick.teamKey, pick.round]),
    'the same picks',
  );
  const expected = applyProEntryAdaptation(byHand.picks, year).picks;
  assert.deepEqual(
    adapted.picks.map((pick) => ({ id: pick.id, p: pick.p, pot: pick.pot })),
    expected.map((pick) => ({ id: pick.id, p: pick.p, pot: pick.pot })),
    'adapted as the screen adapts them',
  );
  assert.ok(
    adapted.picks.every((pick) => pick.preProHistory),
    'with their amateur records',
  );
  // The rosters carry the adapted players.
  for (const pick of adapted.picks) {
    const signed = everyone(adapted.teams).find((player) => player.id === pick.id)!;
    assert.deepEqual([signed.p, signed.pot, signed.tk], [pick.p, pick.pot, pick.teamKey]);
  }
  // Without the options the generated league's past drafts as it always has.
  const bare = fromLeague(4422, teams, () => runCpuDraft(teams, 6, undefined, order));
  assert.ok(
    bare.picks.every((pick) => pick.preProHistory),
    'records attached after the draft',
  );
});

test('年単位で進める heals the injured and trains the club the way the screen does', () => {
  const state = withSeed(4431, () => {
    const teams = wornOut(initTeams());
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
      ...game,
      played: true,
      hs: game.homeKey < game.awayKey ? 4 : 2,
      as: 3,
    }));
    const value: RuntimeState = {
      ...initialState,
      worldId: 'offseason-unified-test',
      loading: false,
      screen: 'season',
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: recommendedLineup(teams.giants),
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
      championHistory: [{ year: 2026, champion: 'hawks' }],
      manager: { trust: 60, expectation: seasonExpectation(teams, 'giants', 2026), history: [] },
    };
    return value;
  });
  const next = withSeed(4432, () => advanceYearPhase(state, 'offseason'));
  assert.equal(next.season.year, 2027);
  for (const player of everyone(next.teams!)) {
    assert.equal(player.injuryDays ?? 0, 0, `${player.name} opens 2027 hurt`);
    assert.equal(player.fatigue ?? 0, 0);
  }
  // The rookies came in through 新人の適応: each pick has its amateur record and entry year.
  const rookies = everyone(next.teams!).filter((player) => player.rookieSeason);
  assert.ok(rookies.length >= 60, `${rookies.length} rookies`);
  assert.ok(rookies.every((player) => player.preProHistory?.entryYear === 2027));
});
