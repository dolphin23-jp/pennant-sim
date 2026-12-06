// Fielder's choices, failed bunts, steals, errors and closers: the plays and decisions
// between the plate appearances.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  advBases,
  buildDesc,
  chargeError,
  closerRating,
  configureRandom,
  createPitcherStats,
  forceAtSecondShare,
  initTeams,
  resetRandom,
  resolveCloserOrder,
  resolveClosers,
  sacrificeBuntAttemptRate,
  sacrificeBuntDecision,
  simulateGame,
  stealAttemptRate,
  stealDecisionReason,
  strategicPitcherPlan,
  teamStrategyFor,
} from '../src/engine';
import { migrateSaveData } from '../src/state/storage';
import type { AccumulatedStats, GameState, Player, Team } from '../src/engine';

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

function player(id: string, params: Partial<Player['p']> = {}): Player {
  return {
    id,
    name: id,
    age: 27,
    tk: 'giants',
    isP: false,
    pos: '遊撃手',
    mat: '通常',
    hand: { th: '右', bat: '右' },
    p: { stam: 50, sp: 70, arm: 60, cf: 60, cb: 60, pw: 60, bnt: 50, ...params },
    pot: {},
    trainPolicy: 'balanced',
  };
}

test('野選では一塁走者が二塁で封殺され、打者は一塁に残る', () => {
  const runner = player('runner'),
    secondRunner = player('second'),
    hitter = player('batter');
  const fieldersChoice = advBases([runner, false, false], 'GO', hitter, 0, 'ground', 'second');
  assert.deepEqual(fieldersChoice.bases, [hitter, false, false]);
  assert.equal(fieldersChoice.runs, 0);
  // With first and second occupied the runner from second is forced on to third.
  const both = advBases([runner, secondRunner, false], 'GO', hitter, 1, 'ground', 'second');
  assert.deepEqual(both.bases, [hitter, false, secondRunner]);
  // A failed bunt with first and second occupied cuts the lead runner down at third.
  const atThird = advBases([runner, secondRunner, false], 'GO', hitter, 0, 'ground', 'third');
  assert.deepEqual(atThird.bases, [hitter, runner, false]);
  // The ordinary ground out still moves the runner up and retires the batter.
  assert.deepEqual(advBases([runner, false, false], 'GO', hitter, 0, 'ground').bases, [
    false,
    runner,
    false,
  ]);
});

test('野選の起こりやすさは内野手の肩と走者の足で決まる', () => {
  const strongArm = player('arm', { arm: 90 }),
    weakArm = player('weak', { arm: 30 }),
    slowRunner = player('slow', { sp: 35 }),
    fastRunner = player('fast', { sp: 110 });
  assert.ok(forceAtSecondShare(strongArm, slowRunner) > forceAtSecondShare(weakArm, slowRunner));
  assert.ok(forceAtSecondShare(strongArm, slowRunner) > forceAtSecondShare(strongArm, fastRunner));
  for (const share of [
    forceAtSecondShare(strongArm, slowRunner),
    forceAtSecondShare(weakArm, fastRunner),
  ])
    assert.ok(share > 0.1 && share < 0.65);
});

test('失策・野選・バント失敗のプレー文', () => {
  assert.equal(
    buildDesc('山田', 'E', '遊ゴ', 0, { fieldingSlot: '遊撃手' }),
    '山田、遊撃手の失策で出塁',
  );
  assert.equal(
    buildDesc('山田', 'E', '投ゴ', 0, { fieldingSlot: '投手' }),
    '山田、投手の失策で出塁',
  );
  assert.match(buildDesc('山田', 'E', null, 0), /失策で出塁/);
  // Runs that score without an RBI are still named, so the score change has its cause.
  assert.equal(
    buildDesc('山田', 'E', '遊ゴ', 0, { fieldingSlot: '遊撃手', runs: 2 }),
    '山田、遊撃手の失策で出塁（2点）',
  );
  assert.equal(buildDesc('山田', 'DP', '遊ゴ', 0, { runs: 1 }), '山田、遊ゴ併殺打の間に1点');
  assert.equal(buildDesc('山田', 'DP', '遊ゴ', 0, { runs: 0 }), '山田、遊ゴ併殺打');
  assert.equal(buildDesc('山田', 'BB', null, 1, { runs: 1 }), '山田、押し出し四球で1点');
  assert.equal(buildDesc('山田', 'HBP', null, 1, { runs: 1 }), '山田、押し出し死球で1点');
  assert.equal(buildDesc('山田', 'BB', null, 0), '山田、四球');
  assert.equal(
    buildDesc('山田', 'GO', '遊ゴ', 0, { forceOutAt: 'second' }),
    '山田、遊ゴ（二塁封殺）',
  );
  assert.equal(
    buildDesc('山田', 'GO', '投ゴ', 0, { forceOutAt: 'third', failedBunt: true }),
    '山田、送りバント失敗（三塁封殺）',
  );
  assert.equal(
    buildDesc('山田', 'FO', '捕飛', 0, { failedBunt: true }),
    '山田、送りバント失敗（捕飛）',
  );
});

test('投手の失策は投手成績に記録され、旧セーブの投手成績でもNaNにならない', () => {
  const stats: AccumulatedStats = {};
  const legacyLine = createPitcherStats('旧投手');
  delete legacyLine.e;
  stats.p1 = legacyLine;
  chargeError(stats, 'p1');
  chargeError(stats, 'p1');
  assert.equal(stats.p1?.type, 'pit');
  assert.equal(stats.p1?.e, 2);
  chargeError(stats, 'f1');
  assert.equal(stats.f1?.type, 'bat');
  assert.equal(stats.f1?.e, 1);

  const pitcher = { ...player('p2'), isP: true, role: 'リリーフ' as const };
  const game = {
    atBatLog: [
      {
        inning: 1,
        isBot: false,
        batter: 'b',
        batterId: 'b',
        bSide: 'tigers',
        pitcher: 'p2',
        pitcherId: pitcher.id,
        pSide: 'giants',
        result: 'E',
        rbi: 0,
        desc: 'b、投手の失策で出塁',
        snap: { home: 0, away: 0 },
        errorFielderId: pitcher.id,
      },
    ],
  } as unknown as GameState;
  const accumulated = accumulateStatsAll(game, {});
  assert.equal(accumulated.p2?.type, 'pit');
  assert.equal(accumulated.p2?.e, 1);
});

test('投手の失策数は保存と読み込みを経ても残り、旧セーブでは0で補われる', () => {
  configureRandom(mulberry32(91), () => 1_000);
  try {
    const teams = initTeams();
    const withError = { ...createPitcherStats('投手'), ip3: 30, e: 2 };
    const legacy = { ...createPitcherStats('旧投手'), ip3: 30 } as Record<string, unknown>;
    delete legacy.e;
    const migrated = migrateSaveData({
      teams,
      playerTeam: 'giants',
      viewTeam: 'giants',
      lineup: [],
      accumulated: { p1: withError, p2: legacy },
    });
    assert.ok(migrated);
    const roundTrip = migrateSaveData(JSON.parse(JSON.stringify(migrated)));
    assert.equal(roundTrip?.accumulated.p1?.e, 2);
    assert.equal(roundTrip?.accumulated.p2?.e, 0);
  } finally {
    resetRandom();
  }
});

test('送りバントは打力の低い打者ほど多く、強打者はほぼ打たせない', () => {
  const strategy = teamStrategyFor('dragons');
  const situation = {
    inning: 4,
    outs: 0,
    bases: [true, false, false] as [boolean, boolean, boolean],
    scoreDifference: 0,
  };
  const weak = player('weak', { pw: 35, cf: 45, cb: 45, bnt: 70 });
  const slugger = player('slugger', { pw: 100, cf: 75, cb: 75, bnt: 70 });
  const weakRate = sacrificeBuntAttemptRate(weak, strategy, situation);
  const sluggerRate = sacrificeBuntAttemptRate(slugger, strategy, situation);
  assert.ok(weakRate > 0.15, `weak hitter ${weakRate}`);
  assert.ok(sluggerRate < 0.01, `slugger ${sluggerRate}`);
  // A good bunter is asked more often than a poor one, and late in a one-run game more than
  // early; with a big deficit the manager swings away.
  const poorBunter = player('poor', { pw: 35, cf: 45, cb: 45, bnt: 25 });
  assert.ok(sacrificeBuntAttemptRate(poorBunter, strategy, situation) < weakRate);
  assert.ok(
    sacrificeBuntAttemptRate(weak, strategy, { ...situation, inning: 8 }) > weakRate,
    'late and close',
  );
  assert.ok(
    sacrificeBuntAttemptRate(weak, strategy, { ...situation, scoreDifference: -3 }) < weakRate,
  );
  // "Weak" is relative to the batter's own lineup.
  assert.ok(
    sacrificeBuntAttemptRate(weak, strategy, { ...situation, lineupHitterValue: 50 }) < weakRate,
  );
  assert.equal(
    sacrificeBuntDecision(weak, strategy, { ...situation, inning: 8 }).attemptReason,
    '終盤の同点・1点差で確実に送る',
  );
  assert.equal(
    sacrificeBuntDecision(slugger, strategy, situation).holdReason,
    '打力を生かして強攻',
  );
  // Behind by three the manager usually swings away, but when he does bunt the play-by-play
  // must not say he swung away.
  const trailing = sacrificeBuntDecision(weak, strategy, { ...situation, scoreDifference: -3 });
  assert.ok(trailing.rate > 0);
  assert.equal(trailing.holdReason, '複数点を追うため強攻を優先');
  assert.doesNotMatch(trailing.attemptReason, /強攻/);
  assert.equal(sacrificeBuntAttemptRate(weak, strategy, { ...situation, outs: 1 }), 0);
});

test('バント・盗塁の理由は、実際に企図したか見送ったかに合う', () => {
  // Every reason for holding back names it (強攻・打者に任せる・自重); no reason for an
  // attempt does.
  const holdWording = /強攻|任せる|自重/;
  configureRandom(mulberry32(20260726), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const keys = Object.keys(teams) as Array<keyof typeof teams>;
    const seen = { attempted: 0, held: 0 };
    for (let index = 0; index < 240; index += 1) {
      const home = keys[index % keys.length]!,
        away = keys[(index + 1 + (index % 5)) % keys.length]!;
      if (home === away) continue;
      const game = simulateGame(home, away, teams, null, null, index, index, {}, null, null);
      for (const decision of game.managementLog ?? []) {
        if (decision.type === 'pitchingChange') continue;
        seen[decision.attempted ? 'attempted' : 'held'] += 1;
        assert.equal(
          holdWording.test(decision.reason),
          !decision.attempted,
          `${decision.type} ${decision.attempted ? '企図' : '見送り'}: ${decision.reason}`,
        );
      }
    }
    assert.ok(seen.attempted > 100 && seen.held > 100, JSON.stringify(seen));
    assert.equal(
      stealDecisionReason('second', true, { inning: 3, outs: 0, scoreDifference: -2 }).includes(
        '自重',
      ),
      false,
    );
    assert.equal(
      stealDecisionReason('second', false, { inning: 3, outs: 0, scoreDifference: -2 }),
      '複数点を追うため自重',
    );
  } finally {
    resetRandom();
  }
});

test('二死からも二盗を企図するが、無死・一死より控えめで、足の速さで差が付く', () => {
  const strategy = teamStrategyFor('dragons');
  const teams = initTeams();
  const pitcher = teams.giants.pitchers[0] as Player;
  const catcher = teams.giants.fielders.find((entry) => entry.pos === '捕手');
  const rate = (speed: number, outs: number) =>
    stealAttemptRate(player(`r${speed}`, { sp: speed }), catcher, pitcher, strategy, {
      inning: 5,
      outs,
      scoreDifference: 0,
    });
  assert.ok(rate(100, 2) > 0, 'two-out steals happen');
  assert.ok(rate(100, 2) < rate(100, 1), 'but less often than with fewer outs');
  // The speed curve keeps separating the fastest runners instead of capping them together.
  assert.ok(rate(110, 0) > rate(95, 0) * 1.15);
  assert.ok(rate(95, 0) > rate(80, 0) * 1.3);
  assert.ok(rate(50, 0) < rate(80, 0) / 2, 'average speed rarely runs');
});

function bullpenTeam(): Team {
  configureRandom(mulberry32(77), () => 1_000);
  try {
    return initTeams().hawks;
  } finally {
    resetRandom();
  }
}

test('抑えは役割に関係なく救援投手の中から選べ、AIは最も優れた救援投手を抑えにする', () => {
  const team = bullpenTeam();
  const reliever = team.pitchers.find(
    (pitcher) => pitcher.role === 'リリーフ' && pitcher.activeRoster !== false,
  );
  assert.ok(reliever);
  // The manager may put any reliever first.
  assert.equal(resolveCloserOrder(team, [reliever.id])[0]?.id, reliever.id);
  assert.equal(resolveClosers(team, [reliever.id])[0]?.id, reliever.id);
  // A starter cannot close.
  const starter = team.pitchers.find((pitcher) => pitcher.role === '先発')!;
  assert.ok(!resolveCloserOrder(team, [starter.id]).some((pitcher) => pitcher.id === starter.id));

  // The AI's closers are the best two bullpen arms by their closer grade.
  const plan = strategicPitcherPlan(team, teamStrategyFor(team.key), {});
  const aiClosers = resolveClosers(team, plan.closerPriority);
  const healthyBullpen = team.pitchers.filter(
    (pitcher) =>
      pitcher.role !== '先発' && pitcher.activeRoster !== false && (pitcher.injuryDays ?? 0) <= 0,
  );
  const bestRating = Math.max(...healthyBullpen.map(closerRating));
  assert.ok(closerRating(aiClosers[0]!) >= bestRating - 2, 'the best reliever closes');
  assert.equal(aiClosers.length, 2);
});

test('旧セーブの抑え優先順（クローザー役の投手）はそのまま使われる', () => {
  const team = bullpenTeam();
  const labelled = team.pitchers.filter(
    (pitcher) =>
      pitcher.role === 'クローザー' &&
      pitcher.activeRoster !== false &&
      (pitcher.injuryDays ?? 0) <= 0,
  );
  assert.ok(labelled.length >= 2);
  const legacyPriority = [labelled[1]!.id, labelled[0]!.id];
  assert.deepEqual(
    resolveClosers(team, legacyPriority).map((pitcher) => pitcher.id),
    legacyPriority,
  );
});

test('抑えは9回の同点・3点差以内のリードで登板する（延長だけではない）', () => {
  configureRandom(mulberry32(4401), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const keys = Object.keys(teams) as Array<keyof typeof teams>;
    const closerEntries: number[] = [];
    for (let index = 0; index < 120; index += 1) {
      const home = keys[index % keys.length]!,
        away = keys[(index + 1 + (index % 5)) % keys.length]!;
      if (home === away) continue;
      const game = simulateGame(home, away, teams, null, null, index, index, {}, null, null);
      for (const decision of game.managementLog ?? [])
        // 8c: the reason names the score that called for the closer (「2点リードで抑えを投入」,
        // 「同点で抑えを投入」), no longer the rule 「…クローザーを投入」; the same entries.
        if (decision.type === 'pitchingChange' && /で抑えを投入$/.test(decision.reason))
          closerEntries.push(decision.inning);
    }
    assert.ok(closerEntries.length > 30, '抑えの登板が十分にある');
    assert.ok(
      closerEntries.filter((inning) => inning === 9).length > closerEntries.length / 2,
      '抑えの登板の大半は9回',
    );
    assert.ok(closerEntries.every((inning) => inning >= 9));
  } finally {
    resetRandom();
  }
});
