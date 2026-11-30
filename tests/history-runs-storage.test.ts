import assert from 'node:assert/strict';
import test from 'node:test';

import { TINFO } from '../src/data';
import {
  calcOVR,
  createBatterStats,
  createPitcherStats,
  estimatedRuns,
  estimatedRunsAllowed,
  generateSchedule,
  initTeams,
  type BatterStats,
  type PitcherStats,
  type PlayerSeasonRecord,
} from '../src/engine';
import { contentRevision } from '../src/state/worldArchive';
import {
  SAVE_KEY,
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
  withEstimatedRunsForGeneratedSeasons,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';

function createBackend() {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  return { values, backend };
}

/** A batting line as the old generator wrote it: home runs, and runs left at zero. */
function oldGeneratedBatting(name: string): BatterStats {
  return {
    ...createBatterStats(name),
    g: 120,
    pa: 430,
    ab: 380,
    h: 110,
    s: 70,
    d: 22,
    t: 3,
    hr: 15,
    bb: 40,
    k: 80,
    rbi: 70,
    sb: 8,
    cs: 3,
    bnt: 5,
    sf: 4,
  };
}

function oldGeneratedPitching(name: string): PitcherStats {
  return {
    ...createPitcherStats(name),
    g: 24,
    gs: 24,
    w: 11,
    l: 7,
    ip3: 480,
    h: 140,
    bb: 45,
    k: 150,
    er: 50,
    pc: 2500,
  };
}

function seasonRecord(
  playerId: string,
  year: number,
  stats: BatterStats | PitcherStats,
): PlayerSeasonRecord {
  const player = initTeams().giants.fielders[0];
  return {
    playerId,
    playerName: stats.name,
    year,
    age: 28,
    teamKey: 'giants',
    teamName: TINFO.giants.n,
    teamAbbreviation: TINFO.giants.ab,
    isPitcher: stats.type === 'pit',
    ovr: calcOVR(player),
    params: { ...player.p },
    stats,
  };
}

/** A save holding generated 2024-2025 seasons from before runs were generated. */
function oldGeneratedSave(): GameSaveData {
  const migrated = migrateSaveData({
    teams: initTeams(),
    playerTeam: 'giants',
    viewTeam: 'giants',
    season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
    lineup: [],
  });
  assert.ok(migrated);
  const teams = migrated.teams;
  const hitter = teams.giants.fielders[0];
  const pitcher = teams.giants.pitchers[0];
  const legend = { ...teams.giants.fielders[1], id: 'legend:giants:0:2025', name: '神谷 隆志' };
  const live = {
    ...createBatterStats(hitter.name),
    g: 140,
    pa: 600,
    ab: 540,
    h: 160,
    hr: 20,
    r: 70,
  };
  // A generated bench season without a home run cannot be told from a live one: left alone.
  const bench = { ...createBatterStats('控え 選手'), g: 10, pa: 25, ab: 22, h: 5, s: 5 };
  const yearlyStats = {
    '2024': [
      seasonRecord(hitter.id, 2024, oldGeneratedBatting(hitter.name)),
      seasonRecord(pitcher.id, 2024, oldGeneratedPitching(pitcher.name)),
      seasonRecord(legend.id, 2024, oldGeneratedBatting(legend.name)),
      seasonRecord('bench-1', 2024, bench),
    ],
    '2025': [
      seasonRecord(hitter.id, 2025, live),
      seasonRecord(pitcher.id, 2025, oldGeneratedPitching(pitcher.name)),
    ],
  };
  const careerOf = (...lines: Array<BatterStats | PitcherStats>) => {
    const total = { ...lines[0] } as unknown as Record<string, number | string>;
    for (const line of lines.slice(1))
      for (const [key, value] of Object.entries(line))
        if (typeof value === 'number') total[key] = Number(total[key] ?? 0) + value;
    return total as unknown as BatterStats | PitcherStats;
  };
  const careers = {
    [hitter.id]: careerOf(oldGeneratedBatting(hitter.name), live),
    [pitcher.id]: careerOf(oldGeneratedPitching(pitcher.name), oldGeneratedPitching(pitcher.name)),
    [legend.id]: careerOf(oldGeneratedBatting(legend.name)),
  };
  return {
    ...migrated,
    yearlyStats,
    retiredPlayers: [legend],
    careerAccumulated: structuredClone(careers),
    leagueCareerAccumulated: structuredClone(careers),
  };
}

function checkFilledIn(loaded: GameSaveData, original: GameSaveData): void {
  const hitter = original.teams.giants.fielders[0];
  const pitcher = original.teams.giants.pitchers[0];
  const runs = estimatedRuns(oldGeneratedBatting(hitter.name));
  const runsAllowed = estimatedRunsAllowed(oldGeneratedPitching(pitcher.name).er);
  assert.ok(runs >= 15 && runs > 0, 'every home run is a run');
  assert.ok(runsAllowed >= 50, 'earned runs are runs');

  const year2024 = loaded.yearlyStats['2024'];
  const year2025 = loaded.yearlyStats['2025'];
  assert.equal(year2024[0].stats.r, runs, 'the generated batting line gets its estimate');
  assert.equal(year2024[1].stats.r, runsAllowed, 'and the generated pitching line its own');
  assert.equal(year2024[2].stats.r, runs, 'a retired legend is filled in too');
  assert.equal(year2024[3].stats.r, 0, 'a line that live play could produce is left alone');
  assert.equal(year2025[0].stats.r, 70, 'a live season keeps its runs');
  assert.equal(year2025[1].stats.r, runsAllowed);

  // Career lines take the same difference, for active and retired players alike.
  for (const careers of [loaded.careerAccumulated, loaded.leagueCareerAccumulated]) {
    assert.equal(careers[hitter.id]?.r, 70 + runs);
    assert.equal(careers[pitcher.id]?.r, runsAllowed * 2);
    assert.equal(careers['legend:giants:0:2025']?.r, runs);
  }
}

test('generated seasons saved before runs were kept get them on load, with their careers', async () => {
  const original = oldGeneratedSave();
  const { values, backend } = createBackend();
  // An older build wrote the whole save as one JSON root.
  values.set(SAVE_KEY(1), JSON.stringify(original));
  const loaded = await loadGameFromSlot(1, backend);
  assert.ok(loaded);
  checkFilledIn(loaded, original);

  // Saved in the archive format and loaded back, nothing moves a second time.
  assert.equal(await saveGameToSlot(loaded, 1, backend), true);
  const reloaded = await loadGameFromSlot(1, backend);
  assert.ok(reloaded);
  checkFilledIn(reloaded, original);
  assert.deepEqual(reloaded.yearlyStats, loaded.yearlyStats);
  assert.deepEqual(reloaded.careerAccumulated, loaded.careerAccumulated);
  assert.deepEqual(reloaded.leagueCareerAccumulated, loaded.leagueCareerAccumulated);
});

test('seasons archived in the chunked format before runs were kept are filled in on load', async () => {
  const original = oldGeneratedSave();
  const { values, backend } = createBackend();
  assert.equal(await saveGameToSlot(original, 1, backend), true);
  // Rewrite the stored chunks and careers to what an older build left: runs at zero.
  const root = JSON.parse(values.get(SAVE_KEY(1))!) as {
    current: GameSaveData;
    archive: {
      seasons: Record<string, { key: string; revision: string }>;
      retiredPlayerBuckets: Record<string, { key: string; revision: string }>;
    };
  };
  const rewrite = (
    ref: { key: string; revision: string },
    change: (chunk: Record<string, unknown>) => void,
  ) => {
    const chunk = JSON.parse(values.get(ref.key)!) as Record<string, unknown>;
    change(chunk);
    const serialized = JSON.stringify(chunk);
    values.set(ref.key, serialized);
    ref.revision = contentRevision(serialized);
  };
  for (const ref of Object.values(root.archive.seasons))
    rewrite(ref, (chunk) => {
      for (const record of chunk.yearlyStats as PlayerSeasonRecord[])
        if (record.stats.type === 'pit' || (record.stats.hr > 0 && record.stats.r !== 70))
          record.stats.r = 0;
    });
  for (const ref of Object.values(root.archive.retiredPlayerBuckets))
    rewrite(ref, (chunk) => {
      for (const entry of chunk.entries as Array<Record<string, { r: number } | undefined>>) {
        if (entry.careerStats) entry.careerStats.r = 0;
        if (entry.leagueCareerStats) entry.leagueCareerStats.r = 0;
      }
    });
  for (const careers of [root.current.careerAccumulated, root.current.leagueCareerAccumulated]) {
    const hitter = original.teams.giants.fielders[0];
    const pitcher = original.teams.giants.pitchers[0];
    careers[hitter.id]!.r = 70;
    careers[pitcher.id]!.r = 0;
  }
  values.set(SAVE_KEY(1), JSON.stringify(root));

  const loaded = await loadGameFromSlot(1, backend);
  assert.ok(loaded);
  checkFilledIn(loaded, original);
});

test('filling in runs leaves saves without such seasons untouched', () => {
  const save = oldGeneratedSave();
  const filled = withEstimatedRunsForGeneratedSeasons(save);
  assert.notEqual(filled, save);
  // Already filled in: the same object comes back.
  assert.equal(withEstimatedRunsForGeneratedSeasons(filled), filled);
});
