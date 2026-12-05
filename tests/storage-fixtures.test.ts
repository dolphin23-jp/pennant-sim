import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CENTRAL } from '../src/data';
import type { Team, TeamKey } from '../src/engine';
import {
  LEGACY_MIGRATED_KEY,
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  SAVE_STORAGE_VERSION,
  loadGame,
  loadGameFromSlot,
  migrateSaveData,
  type StorageBackend,
} from '../src/state/storage';

/**
 * A save as the first build with save slots wrote it (July 2026: one JSON document, before
 * contracts, honors, the manager's career, the v4 archive and every ledger added since). It
 * was made with that build's own engine (initTeams, a week of games through skipGames) and
 * trimmed to two clubs, a few days of schedule and one box score to stay small. Old saves
 * must keep loading, so the fixture is never regenerated with a newer build.
 */
const FIXTURE = readFileSync(new URL('./fixtures/save-v3-2026-07.json', import.meta.url), 'utf8');

/** The parts of the old format the checks below read; the rest is left to migrateSaveData. */
interface OldPlayer {
  id: string;
  name: string;
  p: unknown;
  pot: unknown;
  salary?: unknown;
}

interface OldSave {
  [field: string]: unknown;
  ts: number;
  teams: Record<
    'giants' | 'tigers',
    { finance?: unknown; pitchers: OldPlayer[]; fielders: OldPlayer[] }
  >;
  lineup: OldPlayer[];
  pitcherPlan: unknown;
  rotN: unknown;
  season: { schedule: Array<Record<string, unknown>> };
  standings: unknown;
  accumulated: Record<string, Record<string, unknown>>;
  gameSummaries: Record<string, unknown>;
  gameBoxScores: Record<string, unknown>;
  championHistory: unknown;
  yearlyStats: Record<string, Array<{ playerId: string }>>;
  retiredPlayers: OldPlayer[];
  notices: Array<{ id?: string }>;
}

const fixture = (): OldSave => JSON.parse(FIXTURE) as OldSave;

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

test('the July 2026 save fixture is the old monolithic format', () => {
  const raw = fixture();
  assert.ok(FIXTURE.length < 200_000, 'the fixture stays small');
  // Fields every later build writes are absent, so their migrations are exercised.
  for (const field of ['worldId', 'manager', 'honorHistory', 'awardHistory', 'tactics', 'farm'])
    assert.equal(raw[field], undefined, field);
  assert.equal(raw.teams.giants.finance, undefined);
  assert.equal(raw.teams.giants.fielders[0].salary, undefined);
  assert.equal(raw.notices[1].id, undefined);
});

test('an old monolithic save still migrates with its rosters, season and history intact', () => {
  const raw = fixture();
  const save = migrateSaveData(raw);
  assert.ok(save);

  assert.equal(save.playerTeam, 'giants');
  assert.equal(save.viewTeam, 'giants');
  assert.equal(save.season.year, 2026);
  assert.equal(save.uiVersion, 2);
  assert.equal(save.ts, raw.ts);

  // Rosters: every player kept by id, and given what later builds expect of them.
  for (const teamKey of ['giants', 'tigers'] as const) {
    const before = raw.teams[teamKey];
    const after: Team = save.teams[teamKey];
    assert.deepEqual(
      after.pitchers.map((player) => player.id),
      before.pitchers.map((player) => player.id),
    );
    assert.deepEqual(
      after.fielders.map((player) => player.id),
      before.fielders.map((player) => player.id),
    );
    assert.ok(after.finance, `${teamKey} gets the budget saves before contracts lacked`);
    for (const player of [...after.pitchers, ...after.fielders]) {
      assert.equal(typeof player.salary, 'number', `${player.name} gets an estimated salary`);
      assert.equal(typeof player.jerseyNumber, 'number', `${player.name} gets a number`);
    }
  }
  const star = save.teams.giants.fielders[0]!;
  assert.equal(star.name, raw.teams.giants.fielders[0].name);
  assert.deepEqual(star.p, raw.teams.giants.fielders[0].p);
  assert.deepEqual(star.pot, raw.teams.giants.fielders[0].pot);
  assert.deepEqual(
    save.lineup.map((player) => player.id),
    raw.lineup.map((player) => player.id),
  );
  assert.deepEqual(save.pitcherPlan, raw.pitcherPlan);
  assert.deepEqual(save.rotN, raw.rotN);

  // The season so far.
  assert.equal(save.season.schedule.length, raw.season.schedule.length);
  assert.deepEqual(
    save.season.schedule.map((game) => [game.id, game.played, game.hs, game.as]),
    raw.season.schedule.map((game) => [game.id, game.played, game.hs, game.as]),
  );
  assert.deepEqual(save.standings, raw.standings);
  assert.deepEqual(Object.keys(save.gameSummaries ?? {}), Object.keys(raw.gameSummaries));
  assert.deepEqual(Object.keys(save.gameBoxScores ?? {}), Object.keys(raw.gameBoxScores));
  // Stat lines keep their numbers; fields added since come back as zero.
  const [playerId, line] = Object.entries(raw.accumulated)[0]!;
  const migrated = save.accumulated[playerId] as unknown as Record<string, unknown>;
  for (const [field, value] of Object.entries(line)) assert.equal(migrated[field], value, field);
  assert.equal(migrated.rispAb, 0);
  // The running monthly-MVP totals are rebuilt from the box score the save kept.
  assert.equal(save.mvpPeriodStats?.year, 2026);
  assert.ok(Object.keys(save.mvpPeriodStats?.periods ?? {}).length > 0);

  // History.
  // Fields added to champion records since are left unset (undefined, so not in the JSON).
  // A Japan Series runner-up from the champion's own league (early fictional histories drew
  // one from any club) is not kept: it could not have met the champion there.
  assert.deepEqual(
    JSON.parse(JSON.stringify(save.championHistory)),
    (raw.championHistory as Array<{ champion: TeamKey; runnerUp?: TeamKey | null }>).map(
      (record) => ({
        ...record,
        runnerUp:
          record.runnerUp && CENTRAL.includes(record.runnerUp) === CENTRAL.includes(record.champion)
            ? null
            : record.runnerUp,
      }),
    ),
  );
  const record = save.yearlyStats['2025']?.[0];
  assert.equal(record?.playerId, raw.yearlyStats['2025'][0].playerId);
  assert.equal(record?.stats.type === 'bat' ? record.stats.hr : null, 28);
  const retired = raw.retiredPlayers[0];
  assert.deepEqual(
    save.retiredPlayers.map((player) => player.id),
    [retired.id],
  );
  assert.equal(save.careerAccumulated[retired.id]?.g, 1450);

  // Notices: an id-less one gets a stable legacy id.
  assert.deepEqual(
    save.notices.map((notice) => notice.id),
    ['n1', 'legacy:1:2026-04-02:覚醒'],
  );

  // Everything added later starts empty or at its default.
  assert.deepEqual(save.awardHistory, []);
  assert.deepEqual(save.honorHistory, []);
  assert.deepEqual(save.favorites, []);
  assert.equal(save.manager, undefined);
  assert.deepEqual(save.announcedPace, { year: 2026, ids: [] });
});

test('an old single-slot save converts to the v4 archive and loads back the same', async () => {
  const { values, backend } = createBackend();
  values.set(LEGACY_SAVE_KEY, FIXTURE);

  const loaded = await loadGame(backend);
  assert.ok(loaded);
  assert.equal(values.get(LEGACY_MIGRATED_KEY), '1');
  assert.equal(values.get(LEGACY_SAVE_KEY), FIXTURE, 'the legacy save itself is left untouched');
  const root = JSON.parse(values.get(SAVE_KEY(1)) ?? '{}') as { storageVersion?: number };
  assert.equal(root.storageVersion, SAVE_STORAGE_VERSION);

  const expected = migrateSaveData(fixture());
  assert.ok(expected);
  assert.deepEqual(loaded, { ...expected, worldId: loaded.worldId });
  assert.deepEqual(await loadGameFromSlot(1, backend), loaded);
});
