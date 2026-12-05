import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcOVR,
  calcStandings,
  configureRandom,
  cpuAutoSignMarketRounds,
  cpuAutoTradeBetweenTeams,
  finalizeCpuRosters,
  generateSchedule,
  initTeams,
  renewContracts,
  resetRandom,
  retirePlayers,
  runCpuDraft,
  settleFreeAgency,
  signFreeAgent,
  type Teams,
} from '../src/engine';
import type { NarrativeEvent } from '../src/narrative/types';
import { generateTradeOffers } from '../src/state/offseason';
import { openOffseasonProgress, type OffseasonProgress } from '../src/state/offseasonProgress';
import { resumeSeasonScreen } from '../src/state/seasonProgress';
import {
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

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

const seeded = (seed: number) => configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));

function memoryBackend(): StorageBackend {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
}

/** A save at the end of 2026: every game played and the Japan Series decided. */
function crownedSave(teams: Teams): GameSaveData {
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: 3,
    as: 2,
  }));
  const save = migrateSaveData({
    teams,
    playerTeam: 'tigers',
    viewTeam: 'tigers',
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    lineup: [],
    championHistory: [{ year: 2026, champion: 'hawks', runnerUp: 'tigers' }],
  });
  assert.ok(save);
  return save;
}

/** The winter opened and the user's first decisions made, as the offseason screen does. */
function winterInProgress(teams: Teams): OffseasonProgress {
  const opened = openOffseasonProgress({
    teams,
    year: 2026,
    seasonStats: {},
    outcome: { standings: calcStandings([]), champion: 'hawks', runnerUp: 'tigers' },
    playerTeam: 'tigers',
    overseas: [],
  });
  const events: NarrativeEvent[] = [...opened.events];
  const context = {
    year: 2026,
    date: '2026年オフ',
    emit: (event: NarrativeEvent) => events.push(event),
  };
  // Retire the oldest player, then sign the first free agent the club can take.
  const oldest = [...opened.teams.tigers.fielders, ...opened.teams.tigers.pitchers].sort(
    (first, second) => second.age - first.age,
  )[0]!;
  const retired = retirePlayers(opened.teams, 'tigers', [oldest.id], context);
  const target = opened.faMarket[0];
  const signed = target ? signFreeAgent(retired.teams, 'tigers', target, context) : retired.teams;
  // The trade step's offers (asked for once, without a random draw) and a released foreign
  // player are part of the progress too.
  const offers = generateTradeOffers(signed, 'tigers', {
    outcome: { standings: calcStandings([]), champion: 'hawks', runnerUp: 'tigers' },
  });
  return {
    ...opened,
    phase: 'fa',
    teams: signed,
    retired: retired.retiredPlayers,
    faMarket: opened.faMarket.filter((player) => player.id !== target?.id),
    signed: { fa: target ? [target] : [], foreign: [] },
    // One made, one called off by it, the rest still open: all three lists are saved.
    trades: { open: offers.slice(2), accepted: offers.slice(0, 1), withdrawn: offers.slice(1, 2) },
    released: opened.foreignMarket.slice(0, 1),
    events,
  };
}

/** The rest of the winter, as the screens play it when the user skips every step. */
function finishWinter(progress: OffseasonProgress): Teams {
  const outcome = {
    standings: calcStandings([]),
    champion: 'hawks' as const,
    runnerUp: 'tigers' as const,
  };
  const fa = settleFreeAgency(progress.teams, progress.faMarket, {
    excludedTeam: 'tigers',
    outcome,
  });
  const foreign = cpuAutoSignMarketRounds(
    fa.teams,
    progress.foreignMarket,
    'foreign',
    4,
    'tigers',
    undefined,
    outcome,
  );
  const traded = cpuAutoTradeBetweenTeams(foreign.teams, 'tigers', 8, undefined, outcome);
  const drafted = runCpuDraft(cpuAutoTradeBetweenTeams(traded, 'tigers', 3, undefined, outcome), 6);
  return renewContracts(
    finalizeCpuRosters(drafted.teams, { excludedTeam: 'tigers', outcome }).teams,
  );
}

/** JSON without the keys a save leaves out (undefined fields). */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Every player on a roster: who is where, and how good he is now. */
const rosterLines = (teams: Teams) =>
  Object.values(teams).flatMap((team) =>
    [...team.fielders, ...team.pitchers].map(
      (player) => `${team.key}:${player.id}:${calcOVR(player, player.pos)}:${player.age}`,
    ),
  );

test('the winter in progress survives a save without redrawing anything already shown', async () => {
  seeded(20261210);
  let progress: OffseasonProgress;
  let save: GameSaveData;
  try {
    const teams = initTeams();
    save = crownedSave(teams);
    progress = winterInProgress(teams);
  } finally {
    resetRandom();
  }
  const backend = memoryBackend();
  assert.equal(await saveGameToSlot({ ...save, offseason: progress }, 1, backend), true);
  const loaded = (await loadGameFromSlot(1, backend))!;
  assert.equal(resumeSeasonScreen(loaded), 'offseason');
  const resumed = loaded.offseason!;
  // The growth and its notices, the markets, the offers and the decisions come back as
  // they were: a reload shows the same winter instead of drawing a new one.
  assert.equal(resumed.phase, 'fa');
  assert.deepEqual(plain(resumed.opening), plain(progress.opening));
  assert.deepEqual(resumed.faMarket, plain(progress.faMarket));
  assert.deepEqual(resumed.foreignMarket, plain(progress.foreignMarket));
  assert.ok(
    progress.trades.open.length &&
      progress.trades.accepted.length &&
      progress.trades.withdrawn.length,
    'the winter has an open, a made and a called-off offer to save',
  );
  assert.deepEqual(resumed.trades, plain(progress.trades));
  assert.ok(progress.released.length, 'a released foreign player to save');
  assert.deepEqual(resumed.released, plain(progress.released));
  assert.deepEqual(resumed.retired, plain(progress.retired));
  assert.deepEqual(resumed.signed, plain(progress.signed));
  assert.deepEqual(resumed.events, plain(progress.events));
  assert.deepEqual(rosterLines(resumed.teams), rosterLines(progress.teams));
  // The rest of the winter plays on from the resumed rosters without losing anyone.
  seeded(20261211);
  try {
    const finished = finishWinter(resumed);
    const ids = Object.values(finished).flatMap((team) =>
      [...team.fielders, ...team.pitchers].map((player) => player.id),
    );
    assert.equal(new Set(ids).size, ids.length, 'nobody is on two rosters');
    const kept = new Set(ids);
    const signedFreeAgent = resumed.signed.fa[0];
    if (signedFreeAgent) assert.ok(kept.has(signedFreeAgent.id), 'the signing stands');
    assert.ok(
      resumed.retired.every((player) => !kept.has(player.id)),
      'retirements stand',
    );
  } finally {
    resetRandom();
  }
});

test('a save keeps the winter only for its own year and drops a broken one', () => {
  seeded(20261212);
  try {
    const teams = initTeams();
    const save = crownedSave(teams);
    const progress = winterInProgress(teams);
    assert.ok(migrateSaveData({ ...save, offseason: progress })?.offseason);
    // A winter from another year is not this one.
    assert.equal(
      migrateSaveData({ ...save, offseason: { ...progress, year: 2025 } })?.offseason,
      undefined,
    );
    // Unreadable progress reopens the winter instead of failing the load.
    const broken = { ...progress, phase: 'spring' } as unknown as OffseasonProgress;
    const loaded = migrateSaveData({ ...save, offseason: broken });
    assert.ok(loaded);
    assert.equal(loaded.offseason, undefined);
    assert.equal(
      resumeSeasonScreen(loaded),
      'offseason',
      'an old mid-winter save still opens the winter',
    );
    // A draft in progress keeps its class and picks.
    const withDraft: OffseasonProgress = {
      ...progress,
      phase: 'draft',
      draft: {
        round: 2,
        initialProspects: progress.faMarket.slice(0, 3),
        prospects: progress.faMarket.slice(1, 3),
        picks: [{ ...progress.faMarket[0]!, teamKey: 'tigers', round: 1 }],
        pendingFirstRoundTeams: [],
        bids: [
          {
            wave: 1,
            prospectId: progress.faMarket[0]!.id,
            prospectName: 'x',
            bidders: ['tigers'],
            winner: 'tigers',
          },
        ],
        waves: 1,
        lottery: null,
        finished: null,
      },
    };
    const draft = migrateSaveData({ ...save, offseason: withDraft })?.offseason?.draft;
    assert.equal(draft?.round, 2);
    assert.equal(draft?.picks[0]?.teamKey, 'tigers');
    assert.equal(draft?.initialProspects.length, 3);
  } finally {
    resetRandom();
  }
});

test('a save keeps the posting answers, the protected list and the compensations to choose', () => {
  seeded(20261213);
  try {
    const teams = initTeams();
    const save = crownedSave(teams);
    const progress = winterInProgress(teams);
    const [requested, signedAway] = progress.teams.tigers.pitchers;
    const withChoices: OffseasonProgress = {
      ...progress,
      postingRequests: [{ player: requested!, decision: 'refused' }, { player: signedAway! }],
      protectedIds: [requested!.id],
      pendingCompensations: [
        { formerTeam: 'tigers', signingTeam: 'hawks', freeAgent: { ...signedAway!, faRank: 'A' } },
      ],
    };
    const loaded = migrateSaveData({ ...save, offseason: withChoices })?.offseason;
    assert.deepEqual(
      loaded?.postingRequests?.map((request) => [request.player.id, request.decision]),
      [
        [requested!.id, 'refused'],
        [signedAway!.id, undefined],
      ],
    );
    assert.deepEqual(loaded?.protectedIds, [requested!.id]);
    assert.equal(loaded?.pendingCompensations?.[0]?.signingTeam, 'hawks');
    // A save from before these choices opens them empty, with the default protected list.
    const older = { ...progress } as Partial<OffseasonProgress>;
    delete older.postingRequests;
    delete older.pendingCompensations;
    const opened = migrateSaveData({ ...save, offseason: older as OffseasonProgress })?.offseason;
    assert.deepEqual(opened?.postingRequests, []);
    assert.deepEqual(opened?.pendingCompensations, []);
    assert.equal(opened?.protectedIds, undefined);
  } finally {
    resetRandom();
  }
});

test('a save keeps the retirement choices and a draft lottery still to be drawn', () => {
  seeded(20261215);
  try {
    const teams = initTeams();
    const save = crownedSave(teams);
    const progress = winterInProgress(teams);
    const veteran = progress.teams.tigers.fielders[0]!;
    const prospects = progress.faMarket.slice(0, 3);
    const withChoices: OffseasonProgress = {
      ...progress,
      phase: 'draft',
      retirement: {
        retireIds: [veteran.id],
        releaseIds: [],
        coachOffers: [{ role: 'batting', playerId: veteran.id }],
        jerseys: [],
      },
      draft: {
        round: 1,
        initialProspects: prospects,
        prospects: prospects.slice(1),
        picks: [{ ...prospects[0]!, teamKey: 'hawks', round: 1 }],
        pendingFirstRoundTeams: ['tigers'],
        bids: [
          {
            wave: 1,
            prospectId: prospects[0]!.id,
            prospectName: prospects[0]!.name,
            bidders: ['tigers', 'hawks'],
            winner: 'hawks',
          },
        ],
        waves: 1,
        lottery: null,
        finished: null,
        // The user's lot is still to be drawn: the board stands as it was before the wave.
        ceremony: {
          outcome: {
            won: false,
            contested: true,
            wave: 1,
            headline: '抽選',
            detail: '',
            others: [],
            prospectId: prospects[0]!.id,
          },
          prospectId: prospects[0]!.id,
          pickCount: 0,
          bidCount: 0,
          prospectIds: prospects.map((player) => player.id),
          round: 1,
        },
      },
    };
    const loaded = migrateSaveData({ ...save, offseason: withChoices })?.offseason;
    assert.deepEqual(loaded?.retirement?.retireIds, [veteran.id]);
    assert.deepEqual(loaded?.retirement?.coachOffers, [{ role: 'batting', playerId: veteran.id }]);
    assert.equal(loaded?.draft?.ceremony?.prospectId, prospects[0]!.id);
    assert.equal(loaded?.draft?.ceremony?.pickCount, 0);
    assert.deepEqual(
      loaded?.draft?.ceremony?.prospectIds,
      prospects.map((player) => player.id),
    );
  } finally {
    resetRandom();
  }
});

test('a save keeps the day’s trade inquiries and drops unreadable counts', () => {
  seeded(20261214);
  try {
    const save = crownedSave(initTeams());
    const loaded = migrateSaveData({
      ...save,
      tradeInquiries: {
        day: '2026-off',
        counts: { tigers: 2, carp: 0, nowhere: 3 } as Record<string, number>,
        asked: ['offer-a', 7 as unknown as string],
      },
    });
    assert.deepEqual(loaded?.tradeInquiries, {
      day: '2026-off',
      counts: { tigers: 2 },
      asked: ['offer-a'],
    });
    assert.equal(migrateSaveData(save)?.tradeInquiries, undefined);
  } finally {
    resetRandom();
  }
});
