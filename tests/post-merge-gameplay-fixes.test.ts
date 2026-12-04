import assert from 'node:assert/strict';
import test from 'node:test';

import { FOREIGN_PLAYER_BALANCE, FREE_AGENCY_BALANCE } from '../src/data/index.ts';
import {
  calcStandings,
  configureRandom,
  DEFAULT_TEAM_TACTICS,
  generateDraftProspects,
  generateSchedule,
  initTeams,
  isForeignPlayer,
  recommendedLineup,
  repairLineup,
  resetRandom,
  seasonExpectation,
  selectSeasonHonors,
  signFreeAgent,
  withTeamContractDefaults,
  type AccumulatedStats,
  type BatterStats,
  type BuntTactic,
  type Player,
  type StandingRecord,
  type TeamKey,
} from '../src/engine/index.ts';
import {
  applyTrade,
  MINIMUM_DOMESTIC_FIELDERS,
  MINIMUM_DOMESTIC_PITCHERS,
  releaseDomesticPlayers,
  type TradeOffer,
} from '../src/state/offseason.ts';
import { previewSigning, releaseCandidates } from '../src/state/offseasonView.ts';
import {
  applyPostseasonStep,
  currentPostseason,
  nextClubGame,
  openPostseason,
} from '../src/state/postseasonFlow.ts';
import { initialState, type RuntimeState } from '../src/state/runtime.ts';
import { migrateSaveData, type GameSaveData } from '../src/state/storage.ts';
import { appendNarrativeEventsSafe } from '../src/narrative/ledger.ts';
import type { NarrativeEvent } from '../src/narrative/types.ts';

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

function fullSeasonStandings(): Record<TeamKey, StandingRecord> {
  const standings = calcStandings([]);
  for (const record of Object.values(standings)) record.g = 143;
  return standings;
}

const battingLine = (name: string, overrides: Partial<BatterStats> = {}): BatterStats => ({
  type: 'bat',
  name,
  g: 138,
  pa: 560,
  ab: 500,
  h: 158,
  s: 112,
  d: 26,
  t: 3,
  hr: 17,
  bb: 48,
  k: 88,
  rbi: 74,
  sb: 12,
  cs: 4,
  bnt: 2,
  sf: 4,
  r: 78,
  hbp: 6,
  gdp: 8,
  e: 4,
  ...overrides,
});

function makeForeignFielder(base: Player, index: number): Player {
  return {
    ...base,
    id: `foreign_bat_${index}`,
    name: `助っ人野手${index}`,
    origin: '外国人',
    signedVia: '外国人獲得',
    foreignProfile: {
      origin: 'アメリカ',
      arrivalYear: 2025,
      contractYearsRemaining: 1,
      npbSeasons: 1,
      adaptationFactor: 1,
    },
  };
}

test('selectSeasonHonors keeps rookieSeason draftees eligible for 新人王 even when serviceYears is 1', () => {
  const teams = initTeams();
  const hsRookie: Player = {
    ...teams.giants.fielders[0]!,
    id: 'hs_rookie_19',
    name: '高卒ルーキー',
    age: 19,
    origin: '高卒',
    rookieSeason: true,
    serviceYears: 1,
  };
  const socialRookie: Player = {
    ...teams.hawks.fielders[0]!,
    id: 'soc_rookie_25',
    name: '社会人ルーキー',
    age: 25,
    origin: '社会人',
    rookieSeason: true,
    serviceYears: 1,
  };
  teams.giants.fielders[0] = hsRookie;
  teams.hawks.fielders[0] = socialRookie;

  const stats: AccumulatedStats = {
    [hsRookie.id]: battingLine(hsRookie.name),
    [socialRookie.id]: battingLine(socialRookie.name, { hr: 21, rbi: 82 }),
  };
  const standings = fullSeasonStandings();
  const honors = selectSeasonHonors(2026, teams, stats, standings);
  const rookies = honors.filter((entry) => entry.honorId === 'rookieOfYear');
  assert.ok(rookies.some((entry) => entry.playerId === hsRookie.id));
  assert.ok(rookies.some((entry) => entry.playerId === socialRookie.id));
});

test('人的補償 protects 28 domestic players without wasting slots on foreign players or the signed FA', () =>
  withSeed(2026, () => {
    const baseTeams = withTeamContractDefaults(initTeams());
    const giants = baseTeams.giants;
    const foreignStars = giants.fielders.slice(0, 4).map((player, idx) => ({
      ...makeForeignFielder(player, idx + 1),
      ct: 92,
      pw: 92,
      sp: 80,
      df: 80,
      arm: 80,
      eye: 85,
    }));
    const domesticFielders = giants.fielders.map((player, idx) => ({
      ...player,
      origin: '大卒' as const,
      signedVia: undefined,
      note: undefined,
      foreignProfile: undefined,
      ct: 70 - idx,
      pw: 70 - idx,
    }));
    const domesticPitchers = giants.pitchers.map((player, idx) => ({
      ...player,
      origin: '大卒' as const,
      signedVia: undefined,
      note: undefined,
      foreignProfile: undefined,
      vl: 72 - idx,
      cl: 72 - idx,
      st: 70 - idx,
    }));
    const teams = {
      ...baseTeams,
      giants: {
        ...giants,
        budget: 999999,
        pitchers: domesticPitchers,
        fielders: [...foreignStars, ...domesticFielders],
      },
    };
    const starFa: Player = {
      ...teams.tigers.fielders[0]!,
      id: 'fa_rank_a_star',
      name: 'FA目玉選手',
      origin: '大卒',
      signedVia: undefined,
      note: undefined,
      foreignProfile: undefined,
      ct: 95,
      pw: 95,
      faFrom: 'tigers',
      faRank: 'A',
      ask: 30000,
      askYears: 3,
    };

    const domesticBefore = [...teams.giants.pitchers, ...teams.giants.fielders].filter(
      (player) => !isForeignPlayer(player),
    );
    assert.ok(domesticBefore.length > FREE_AGENCY_BALANCE.protectedPlayers);

    const domesticOnlyTeams = {
      ...teams,
      giants: {
        ...teams.giants,
        fielders: domesticFielders,
      },
    };
    const previewDomesticOnly = previewSigning(domesticOnlyTeams, 'giants', starFa);
    const previewWithForeign = previewSigning(teams, 'giants', starFa);
    assert.ok(previewDomesticOnly.compensation);
    assert.ok(previewWithForeign.compensation);
    assert.equal(
      previewWithForeign.compensation.player.id,
      previewDomesticOnly.compensation.player.id,
    );

    const signedTeams = signFreeAgent(teams, 'giants', starFa);
    assert.ok(
      !foreignStars.some((fp) =>
        [...signedTeams.tigers.pitchers, ...signedTeams.tigers.fielders].some(
          (tp) => tp.id === fp.id,
        ),
      ),
    );
  }));

test('repairLineup caps simultaneous foreign hitters in the 9-man batting order at 3', () =>
  withSeed(42, () => {
    const team = initTeams().giants;
    const fourForeign = team.fielders.slice(0, 4).map((player, idx) =>
      makeForeignFielder(
        {
          ...player,
          activeRoster: true,
          injuryDays: 0,
          ct: 88,
          pw: 90,
        },
        idx + 1,
      ),
    );
    const modifiedTeam = {
      ...team,
      fielders: [...fourForeign, ...team.fielders.slice(4)],
    };
    const invalidSavedLineup = [...fourForeign, ...modifiedTeam.fielders.slice(4, 9)];
    const repaired = repairLineup(modifiedTeam, invalidSavedLineup);
    assert.equal(repaired.lineup.length, 9);
    assert.ok(
      repaired.lineup.filter(isForeignPlayer).length <=
        FOREIGN_PLAYER_BALANCE.simultaneousHitterLimit,
    );
  }));

test('nextClubGame reports opponent: null while a 1st-place pennant winner awaits CS First Stage', () =>
  withSeed(77, () => {
    const teams = initTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
      ...game,
      played: true,
      hs: game.homeKey < game.awayKey ? 5 : 2,
      as: 3,
    }));
    const standings = calcStandings(schedule);
    const centralFirst = (Object.keys(standings) as TeamKey[]).find(
      (key) =>
        ['giants', 'tigers', 'carp', 'dragons', 'baystars', 'swallows'].includes(key) &&
        standings[key].rank === 1,
    )!;
    const base: RuntimeState = {
      ...initialState,
      worldId: 'ps-wait-test',
      loading: false,
      screen: 'season',
      teams,
      playerTeam: centralFirst,
      viewTeam: centralFirst,
      lineup: recommendedLineup(teams[centralFirst]),
      season: { year: 2026, schedule },
      standings,
      manager: {
        trust: 60,
        expectation: seasonExpectation(teams, centralFirst, 2026),
        history: [],
      },
    };
    const opened = openPostseason(base);
    const psState = currentPostseason(opened);
    assert.ok(psState);
    const waiting = nextClubGame(psState, centralFirst);
    assert.ok(waiting);
    assert.equal(waiting.seriesId, 'centralFinal');
    assert.equal(waiting.opponent, null);
    assert.equal(waiting.game, null);
  }));

test('applyPostseasonStep forwards the user club tactics in manual postseason games', () => {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: game.homeKey < game.awayKey ? 5 : 2,
    as: 3,
  }));
  const standings = calcStandings(schedule);
  const centralSecond = (Object.keys(standings) as TeamKey[]).find(
    (key) =>
      ['giants', 'tigers', 'carp', 'dragons', 'baystars', 'swallows'].includes(key) &&
      standings[key].rank === 2,
  )!;
  const makeState = (bunt: BuntTactic): RuntimeState =>
    openPostseason({
      ...initialState,
      worldId: 'ps-tactics-test',
      loading: false,
      screen: 'season',
      teams: structuredClone(teams),
      playerTeam: centralSecond,
      viewTeam: centralSecond,
      lineup: recommendedLineup(teams[centralSecond]),
      tactics: { ...DEFAULT_TEAM_TACTICS, bunt },
      season: { year: 2026, schedule },
      standings,
      manager: {
        trust: 60,
        expectation: seasonExpectation(teams, centralSecond, 2026),
        history: [],
      },
    });

  let diverged = false;
  for (let seed = 1; seed <= 12; seed += 1) {
    const standardResult = withSeed(seed, () =>
      applyPostseasonStep(makeState('standard'), 'series'),
    );
    const oftenResult = withSeed(seed, () => applyPostseasonStep(makeState('often'), 'series'));
    const standardGames = JSON.stringify(
      standardResult.postseason?.series.centralFirst?.games.map((g) => [g.homeScore, g.awayScore]),
    );
    const oftenGames = JSON.stringify(
      oftenResult.postseason?.series.centralFirst?.games.map((g) => [g.homeScore, g.awayScore]),
    );
    if (standardGames !== oftenGames) {
      diverged = true;
      break;
    }
  }
  assert.ok(diverged, 'manual postseason steps should honor state.tactics');
});

test('releaseCandidates and releaseDomesticPlayers trim bloated squads while respecting contracts and floors', () =>
  withSeed(99, () => {
    const teams = withTeamContractDefaults(initTeams());
    const giants = teams.giants;
    const modifiedGiants = {
      ...giants,
      pitchers: giants.pitchers.map((p, idx) => ({
        ...p,
        age: idx === 0 ? 36 : 26,
        contractYears: idx === 1 ? 3 : 1,
        rookieSeason: idx === 2,
      })),
      fielders: giants.fielders.map((f, idx) =>
        idx === 2
          ? makeForeignFielder(f, 1)
          : {
              ...f,
              age: idx === 0 ? 37 : 27,
              contractYears: idx === 1 ? 2 : 1,
              signedVia: undefined,
              note: undefined,
              foreignProfile: undefined,
            },
      ),
    };
    const pool = releaseCandidates(modifiedGiants);
    assert.ok(pool.length > 0);
    assert.ok(pool.every((p) => p.age < 35));
    assert.ok(pool.every((p) => (p.contractYears ?? 0) <= 1));
    assert.ok(pool.every((p) => !p.rookieSeason && !isForeignPlayer(p)));

    const events: NarrativeEvent[] = [];
    const allIds = [...modifiedGiants.pitchers, ...modifiedGiants.fielders].map((p) => p.id);
    const result = releaseDomesticPlayers({ ...teams, giants: modifiedGiants }, 'giants', allIds, {
      year: 2026,
      date: '2026年オフ',
      emit: (e) => events.push(e),
    });
    assert.equal(result.teams.giants.pitchers.length, MINIMUM_DOMESTIC_PITCHERS);
    assert.equal(result.teams.giants.fielders.length, MINIMUM_DOMESTIC_FIELDERS);
    assert.ok(result.teams.giants.pitchers.some((p) => p.id === modifiedGiants.pitchers[1]!.id));
    assert.ok(result.teams.giants.fielders.some((f) => f.id === modifiedGiants.fielders[1]!.id));
    assert.ok(result.teams.giants.fielders.some((f) => f.id === modifiedGiants.fielders[2]!.id));
    assert.equal(events.length, result.released.length);
    assert.equal(appendNarrativeEventsSafe({}, events).rejected.length, 0);
  }));

test('applyTrade preserves offseason edits made on rosters after trade offers were generated', () => {
  const teams = withTeamContractDefaults(initTeams());
  const incomingSnapshot = teams.tigers.fielders[0]!;
  const outgoingSnapshot = teams.giants.fielders[0]!;
  const conversionTarget: Player['conversionTarget'] = {
    pos: '一塁手',
    startedAge: incomingSnapshot.age,
  };
  const offer: TradeOffer = {
    id: 'tigers:stale-snapshot-test',
    fromTeam: 'tigers',
    give: [{ ...incomingSnapshot }],
    receive: [{ ...outgoingSnapshot }],
    cash: 0,
    summary: '',
  };
  const liveTeams = {
    ...teams,
    tigers: {
      ...teams.tigers,
      fielders: teams.tigers.fielders.map((f, idx) => (idx === 0 ? { ...f, conversionTarget } : f)),
    },
    giants: {
      ...teams.giants,
      fielders: teams.giants.fielders.map((f, idx) =>
        idx === 0 ? { ...f, trainPolicy: 'power' as const } : f,
      ),
    },
  };
  const after = applyTrade(liveTeams, 'giants', offer);
  const acquired = after.giants.fielders.find((f) => f.id === incomingSnapshot.id);
  assert.ok(acquired);
  assert.equal(acquired.conversionTarget, conversionTarget);
});

test('migrateSaveData preserves frozen 12-team draft order inside offseason draft snapshot', () =>
  withSeed(123, () => {
    const teams = initTeams();
    const prospects = generateDraftProspects().slice(0, 6);
    const order: TeamKey[] = [
      'swallows',
      'marines',
      'dragons',
      'fighters',
      'carp',
      'eagles',
      'baystars',
      'buffaloes',
      'giants',
      'lions',
      'tigers',
      'hawks',
    ];
    const raw = {
      version: 3,
      savedAt: '2026-11-30T00:00:00.000Z',
      worldId: 'draft-order-test',
      screen: 'offseason',
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: recommendedLineup(teams.giants),
      season: { year: 2026, schedule: [] },
      standings: calcStandings([]),
      accumulated: {},
      leagueAccumulated: {},
      careerAccumulated: {},
      leagueCareerAccumulated: {},
      yearlyStats: {},
      retiredPlayers: [],
      overseasPlayers: [],
      postseason: null,
      championHistory: [],
      awardHistory: [],
      honorHistory: [],
      achievementHistory: [],
      offseasonNotices: [],
      narrativeEvents: {},
      articleYears: [],
      offseason: {
        year: 2026,
        phase: 'draft',
        opening: { growthPlayers: [], developmentNotices: [], eventCount: 0, exits: [] },
        teams,
        faMarket: [],
        foreignMarket: [],
        overseas: [],
        retired: [],
        events: [],
        signed: { fa: [], foreign: [] },
        trades: { open: [], accepted: [], withdrawn: [] },
        released: [],
        draft: {
          round: 1,
          order,
          initialProspects: prospects,
          prospects,
          picks: [],
          pendingFirstRoundTeams: order,
          bids: [],
          waves: 0,
          lottery: null,
          finished: null,
        },
      },
    } as unknown as GameSaveData;
    const migrated = migrateSaveData(raw);
    assert.ok(migrated);
    assert.deepEqual(migrated.offseason?.draft?.order, order);
  }));
