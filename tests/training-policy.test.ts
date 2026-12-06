import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  generateBatter,
  growPlayer,
  initTeams,
  normalizedTrainPolicy,
  resetRandom,
  TRAINING_POLICY_BALANCE,
  trainingFocus,
  withTrainingFocus,
  withTrainingPoliciesOnlyAt,
  type Player,
  type PlayerParams,
  type TrainPolicyId,
} from '../src/engine';
import { createOffseasonDevelopmentNotices } from '../src/state/notices';
import {
  loadGameFromSlot,
  migrateSaveData,
  migrateTeamsSpecialSchema,
  saveGameToSlot,
  type StorageBackend,
} from '../src/state/storage';
import { generateSchedule } from '../src/engine';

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

const withSeed = <T>(seed: number, run: () => T): T => {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return run();
  } finally {
    resetRandom();
  }
};

const growYears = (player: Player, years: number): Player => {
  let current = player;
  for (let year = 0; year < years; year += 1) current = growPlayer(current);
  return current;
};

const batter: Player = {
  id: 'golden-batter',
  name: '打者',
  age: 20,
  tk: 'draft',
  isP: false,
  pos: '捕手',
  positions: [{ pos: '捕手', apt: 100 }],
  mat: '通常',
  hand: { bat: '右', th: '右' },
  p: { cf: 45, cb: 41, pw: 52, dc: 40, sp: 47, df: 44, arm: 50, stam: 46, bnt: 40, ld: 38 },
  pot: { cf: 78, cb: 70, pw: 84, dc: 66, sp: 60, df: 72, arm: 75, stam: 64, bnt: 60, ld: 70 },
  potentialClass: 'standard',
  trainPolicy: 'balanced',
};
const pitcher = {
  id: 'golden-pitcher',
  name: '投手',
  age: 21,
  tk: 'draft',
  isP: true,
  role: '先発',
  mat: '晩成',
  hand: { th: '左', bat: '左' },
  p: {
    vel: 58,
    ctrl: 44,
    stam: 50,
    nobi: 46,
    fld: 42,
    pitches: [
      { type: '直球', shr: 58, brk: 0, ctl: 50 },
      { type: 'スライダー', shr: 45, brk: 48, ctl: 44 },
    ],
  },
  pot: { vel: 86, ctrl: 74, stam: 80, nobi: 70, fld: 60 },
  potentialClass: 'elite',
  trainPolicy: 'balanced',
} as unknown as Player;
const veteran: Player = {
  ...batter,
  id: 'golden-veteran',
  age: 33,
  pos: '一塁手',
  positions: [{ pos: '一塁手', apt: 100 }],
  p: { cf: 80, cb: 78, pw: 85, dc: 75, sp: 60, df: 66, arm: 64, stam: 60, bnt: 40 },
  pot: { cf: 82, cb: 80, pw: 86, dc: 77, sp: 62, df: 68, arm: 65, stam: 62, bnt: 60 },
};

test("'balanced' growth is bit-identical to the growth before training policies existed", () => {
  // Captured on the commit before 練習方針 took effect (same fixtures, same RNG). The
  // balanced path must not move; regenerate only if the development balance is retuned.
  const expected = {
    'golden-batter': {
      p: { cf: 59, cb: 52, pw: 66, dc: 50, sp: 53, df: 56, arm: 62, stam: 55, bnt: 40, ld: 46 },
      deltas: [3, 2, 2, 3, 3],
    },
    'golden-pitcher': {
      p: {
        vel: 75,
        ctrl: 58,
        stam: 65,
        nobi: 55,
        fld: 42,
        // Since 7a each pitch's 制球 moves with the overall 制球 (44 -> 58), and the 総合力
        // reads it (one year's delta 3 -> 4). Every other rating is as before.
        pitches: [
          { type: '直球', shr: 75, brk: 0, ctl: 64 },
          { type: 'スライダー', shr: 58, brk: 61, ctl: 58 },
        ],
      },
      deltas: [3, 2, 3, 4, 2],
    },
    'golden-veteran': {
      p: { cf: 73, cb: 70, pw: 72, dc: 69, sp: 48, df: 56, arm: 56, stam: 52, bnt: 40 },
      deltas: [-1, -2, -2, -2, -3],
    },
  };
  const actual = withSeed(20261130, () =>
    Object.fromEntries(
      [batter, pitcher, veteran].map((fixture) => {
        const grown = growYears(fixture, 5);
        assert.ok(
          (grown.growthLog ?? []).every((entry) => entry.policy === undefined),
          'balanced growth logs keep their old shape',
        );
        return [
          fixture.id,
          { p: grown.p, deltas: (grown.growthLog ?? []).map((entry) => entry.delta) },
        ];
      }),
    ),
  );
  assert.deepEqual(actual, expected);
});

test('an unknown or mismatched policy grows exactly like balanced', () => {
  const balanced = withSeed(7, () => growYears(batter, 4));
  for (const policy of ['velocity', 'stamina_t', 'not-a-policy'] as TrainPolicyId[]) {
    const grown = withSeed(7, () => growYears({ ...batter, trainPolicy: policy }, 4));
    assert.deepEqual(grown.p, balanced.p, policy);
  }
  const balancedPitcher = withSeed(8, () => growYears(pitcher, 4));
  const powerPitcher = withSeed(8, () => growYears({ ...pitcher, trainPolicy: 'power' }, 4));
  assert.deepEqual(powerPitcher.p, balancedPitcher.p);
});

test('the focus multiplier: +30% on focus growth, x0.9 elsewhere, nothing on decline', () => {
  assert.equal(TRAINING_POLICY_BALANCE.focusGrowthBonus, 0.3);
  assert.equal(TRAINING_POLICY_BALANCE.otherGrowthMultiplier, 0.9);
  const focus = trainingFocus({ isP: false, trainPolicy: 'contact' });
  assert.deepEqual([...focus], ['cf', 'cb']);
  assert.equal(withTrainingFocus(focus, 'cf', 2), 2 * 1.3);
  assert.equal(withTrainingFocus(focus, 'pw', 2), 2 * 0.9);
  assert.equal(withTrainingFocus(focus, 'pw', -2), -2);
  assert.equal(withTrainingFocus(focus, 'cf', 0), 0);
  assert.equal(withTrainingFocus([], 'pw', 2.123456789), 2.123456789);
  assert.deepEqual([...trainingFocus({ isP: true, trainPolicy: 'balanced' })], []);
  assert.deepEqual([...trainingFocus({ isP: true, trainPolicy: 'power' })], []);
});

test("one offseason under 'power': long hitting grows more, every other ability no more", () => {
  const players = withSeed(31, () =>
    Array.from({ length: 160 }, () => generateBatter('draft', 19, '遊撃手', 60)),
  );
  const others: Array<keyof PlayerParams> = ['cf', 'cb', 'dc', 'sp', 'df', 'arm', 'stam'];
  let pwGain = 0;
  let otherLoss = 0;
  players.forEach((player, index) => {
    const balanced = withSeed(1000 + index, () => growPlayer(player));
    const power = withSeed(1000 + index, () => growPlayer({ ...player, trainPolicy: 'power' }));
    // Same draws, so each ability can only move the way the multiplier pushes it.
    assert.ok(Number(power.p.pw) >= Number(balanced.p.pw), `${player.id} pw`);
    for (const parameter of others)
      assert.ok(
        Number(power.p[parameter]) <= Number(balanced.p[parameter]),
        `${player.id} ${parameter}`,
      );
    pwGain += Number(power.p.pw) - Number(balanced.p.pw);
    otherLoss += others.reduce(
      (total, parameter) => total + Number(balanced.p[parameter]) - Number(power.p[parameter]),
      0,
    );
    const entry = power.growthLog?.at(-1);
    assert.equal(entry?.policy, 'power');
  });
  assert.ok(pwGain > 0, 'the focus adds long hitting');
  assert.ok(otherLoss > 0, 'the other abilities pay for it');
});

test('a declining veteran is untouched by any policy', () => {
  const balanced = withSeed(55, () => growYears(veteran, 3));
  for (const policy of ['power', 'contact', 'speed', 'defense'] as TrainPolicyId[]) {
    const grown = withSeed(55, () => growYears({ ...veteran, trainPolicy: policy }, 3));
    assert.deepEqual(grown.p, balanced.p, policy);
  }
});

test('policies are checked on load: unknown or mismatched values become balanced', () => {
  assert.equal(normalizedTrainPolicy('power', false), 'power');
  assert.equal(normalizedTrainPolicy('power', true), 'balanced');
  assert.equal(normalizedTrainPolicy('control', true), 'control');
  assert.equal(normalizedTrainPolicy(undefined, true), 'balanced');
  assert.equal(normalizedTrainPolicy('focus_everything', false), 'balanced');

  const teams = withSeed(3, () => initTeams());
  const [first, second] = teams.giants.fielders;
  const [ace] = teams.giants.pitchers;
  const migrated = migrateTeamsSpecialSchema({
    ...teams,
    giants: {
      ...teams.giants,
      fielders: [
        { ...first!, trainPolicy: 'contact' },
        { ...second!, trainPolicy: 'mystery' as TrainPolicyId },
        ...teams.giants.fielders.slice(2),
      ],
      pitchers: [{ ...ace!, trainPolicy: 'speed' }, ...teams.giants.pitchers.slice(1)],
    },
  });
  assert.ok(migrated);
  assert.equal(migrated.giants.fielders[0]?.trainPolicy, 'contact');
  assert.equal(migrated.giants.fielders[1]?.trainPolicy, 'balanced');
  assert.equal(migrated.giants.pitchers[0]?.trainPolicy, 'balanced');
});

test('a training policy survives a save round trip', async () => {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  const save = withSeed(11, () => {
    const teams = initTeams();
    const [first] = teams.tigers.fielders;
    const [ace] = teams.tigers.pitchers;
    teams.tigers = {
      ...teams.tigers,
      fielders: [{ ...first!, trainPolicy: 'speed' }, ...teams.tigers.fielders.slice(1)],
      pitchers: [{ ...ace!, trainPolicy: 'control' }, ...teams.tigers.pitchers.slice(1)],
    };
    return migrateSaveData({
      teams,
      playerTeam: 'tigers',
      viewTeam: 'tigers',
      season: { year: 2027, schedule: generateSchedule(2027, { rainoutRate: 0, maxRainouts: 0 }) },
      lineup: [],
    });
  });
  assert.ok(save);
  assert.equal(await saveGameToSlot(save, 2, backend), true);
  const loaded = await loadGameFromSlot(2, backend);
  assert.equal(loaded?.teams.tigers.fielders[0]?.trainPolicy, 'speed');
  assert.equal(loaded?.teams.tigers.pitchers[0]?.trainPolicy, 'control');
});

test('players who left the club go back to balanced; own players keep their policy', () => {
  const teams = withSeed(5, () => initTeams());
  const [own] = teams.hawks.fielders;
  const [departed] = teams.lions.fielders;
  const prepared = {
    ...teams,
    hawks: {
      ...teams.hawks,
      fielders: [{ ...own!, trainPolicy: 'power' as const }, ...teams.hawks.fielders.slice(1)],
    },
    lions: {
      ...teams.lions,
      fielders: [
        { ...departed!, trainPolicy: 'defense' as const },
        ...teams.lions.fielders.slice(1),
      ],
    },
  };
  const result = withTrainingPoliciesOnlyAt(prepared, 'hawks');
  assert.equal(result.hawks.fielders[0]?.trainPolicy, 'power');
  assert.equal(result.lions.fielders[0]?.trainPolicy, 'balanced');
  assert.equal(result.giants, prepared.giants, 'untouched clubs keep their identity');
  assert.equal(withTrainingPoliciesOnlyAt(teams, 'hawks'), teams);
});

test('the offseason notices report what each policy produced', () => {
  const teams = withSeed(9, () => initTeams());
  const original = structuredClone(teams.carp);
  const young = original.fielders.find((player) => player.age <= 23) ?? original.fielders[0]!;
  const trained = { ...young, trainPolicy: 'power' as const };
  const grown = withSeed(19, () => growPlayer(trained));
  const grownTeam = {
    ...original,
    fielders: original.fielders.map((player) => (player.id === young.id ? grown : player)),
  };
  const notices = createOffseasonDevelopmentNotices(original, grownTeam, [], 'carp', 2027);
  const summary = notices.find((notice) => notice.id === 'training-policy:2027:carp');
  assert.ok(summary, 'a summary notice lists the trained players');
  assert.equal(summary.kind, 'growth');
  assert.match(summary.title, /練習方針の成果（1人）/);
  assert.ok(summary.body.includes(`${young.name}（長打力）長打力 `), summary.body);
  const balancedOnly = createOffseasonDevelopmentNotices(original, original, [], 'carp', 2027);
  assert.equal(
    balancedOnly.some((notice) => notice.id.startsWith('training-policy')),
    false,
  );
});
