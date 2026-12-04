// 作戦方針: the user's tactics move his own club's decisions in the direction they say, the
// standard setting is today's managing to the random draw, CPU clubs are untouched, and the
// setting survives a save.
import assert from 'node:assert/strict';
import test from 'node:test';

import { PITCHER_USAGE_BALANCE } from '../src/data';
import {
  calcStandings,
  configureRandom,
  DEFAULT_TEAM_TACTICS,
  decidedByTactic,
  generateSchedule,
  initTeams,
  lineupHitterValue,
  normalizeTeamTactics,
  recommendedLineup,
  resetRandom,
  resolveClosers,
  resolveStarterRotation,
  sacrificeBuntDecision,
  simHalf,
  simulateGame,
  skipGames,
  stealAttemptRate,
  stealSuccessRate,
  stealThirdAttemptRate,
  strategicBestLineup,
  strategicPitcherPlan,
  TACTIC_REASON,
  teamStrategyFor,
} from '../src/engine';
import type {
  AtBatLogEntry,
  GameState,
  Player,
  Side,
  TeamKey,
  Teams,
  TeamTactics,
} from '../src/engine';
import { applySkip, initialState, type RuntimeState } from '../src/state/runtime';
import {
  createEmptyRotations,
  exportSaveData,
  importSaveData,
  loadGameFromSlot,
  migrateSaveData,
  saveGameToSlot,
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

const EXTREME: TeamTactics = {
  steal: 'aggressive',
  bunt: 'often',
  bullpen: 'early',
  closer: 'saveOnly',
  bench: 'active',
};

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
    p: { stam: 50, sp: 70, arm: 60, cf: 60, cb: 60, pw: 60, bnt: 50, ctrl: 50, ...params },
    pot: {},
    trainPolicy: 'balanced',
  };
}

/** What a game decided, without the rosters and Sets the state also carries. */
const gameRecord = (game: GameState) =>
  JSON.stringify({
    score: game.score,
    innings: game.innings,
    atBatLog: game.atBatLog,
    managementLog: game.managementLog,
    changes: game.changes,
    appearances: game.appearances,
    decisions: [game.winnerPitcherId, game.loserPitcherId, game.savePitcherId],
  });

function playGames(seed: number, tactics: (home: TeamKey, away: TeamKey) => TeamTactics | null) {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const keys = Object.keys(teams) as TeamKey[];
    const records: string[] = [];
    for (let index = 0; index < 24; index += 1) {
      const home = keys[index % keys.length]!,
        away = keys[(index + 1 + (index % 5)) % keys.length]!;
      if (home === away) continue;
      const game = simulateGame(
        home,
        away,
        teams,
        null,
        null,
        index,
        index,
        {},
        null,
        null,
        undefined,
        'regular',
        { homeTactics: tactics(home, away), awayTactics: tactics(away, home) },
      );
      records.push(gameRecord(game));
    }
    return records;
  } finally {
    resetRandom();
  }
}

test('標準の作戦方針は、今日の采配と同じ乱数・同じ判断になる', () => {
  assert.deepEqual(normalizeTeamTactics(undefined), DEFAULT_TEAM_TACTICS);
  assert.equal(decidedByTactic(0.2, 0.3, 0.3), false);
  // Both clubs on the standard setting against no setting at all: every play, decision,
  // reason and pitching change is the same.
  const plain = playGames(20260801, () => null);
  const standard = playGames(20260801, () => ({ ...DEFAULT_TEAM_TACTICS }));
  assert.equal(plain.length, standard.length);
  plain.forEach((record, index) => assert.equal(standard[index], record, `game ${index}`));

  // A month of the user's games through the skip, standard setting against none.
  const month = (tactics: TeamTactics | null) => {
    configureRandom(mulberry32(4242), () => Date.UTC(2026, 0, 1));
    try {
      const teams = initTeams();
      const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
      const result = skipGames(
        schedule,
        teams,
        createEmptyRotations(),
        'tigers',
        'month',
        {},
        {},
        null,
        false,
        null,
        tactics,
      );
      return JSON.stringify({
        schedule: result.sched.filter((game) => game.played),
        summaries: result.gameSummaries,
        playLogs: result.playLogs,
      });
    } finally {
      resetRandom();
    }
  };
  assert.equal(month({ ...DEFAULT_TEAM_TACTICS }), month(null));
});

test('盗塁の方針は企図率を動かし、積極的は成功の見込みが低い走者ほど多く走らせる', () => {
  const strategy = teamStrategyFor('tigers');
  const pitcher = player('pitcher', { ctrl: 60 });
  const catcher = { ...player('catcher', { arm: 65 }), pos: '捕手' as const };
  const context = { inning: 5, outs: 0, scoreDifference: 0 };
  const rates = (speed: number) => {
    const runner = player(`runner-${speed}`, { sp: speed });
    return {
      success: stealSuccessRate(runner, catcher, pitcher),
      standard: stealAttemptRate(runner, catcher, pitcher, strategy, context),
      aggressive: stealAttemptRate(runner, catcher, pitcher, strategy, context, 'aggressive'),
      cautious: stealAttemptRate(runner, catcher, pitcher, strategy, context, 'cautious'),
      third: {
        standard: stealThirdAttemptRate(runner, catcher, pitcher, strategy, context),
        aggressive: stealThirdAttemptRate(
          runner,
          catcher,
          pitcher,
          strategy,
          context,
          'aggressive',
        ),
        cautious: stealThirdAttemptRate(runner, catcher, pitcher, strategy, context, 'cautious'),
      },
    };
  };
  const slow = rates(70),
    fast = rates(105);
  assert.ok(slow.success < fast.success);
  for (const runner of [slow, fast]) {
    assert.ok(runner.aggressive > runner.standard, JSON.stringify(runner));
    assert.ok(runner.cautious < runner.standard, JSON.stringify(runner));
    assert.ok(runner.third.aggressive > runner.third.standard);
    assert.ok(runner.third.cautious < runner.third.standard);
  }
  // 積極的 adds the most attempts where the chance is lowest (so the success rate falls);
  // 慎重 keeps the most where it is highest (so the success rate rises).
  assert.ok(slow.aggressive / slow.standard > fast.aggressive / fast.standard);
  assert.ok(fast.cautious / fast.standard > slow.cautious / slow.standard);
});

test('送りバントの方針は、送る打者の線引きと企図率を動かす', () => {
  const strategy = teamStrategyFor('tigers');
  const situation = {
    inning: 4,
    outs: 0,
    bases: [true, false, false] as [boolean, boolean, boolean],
    scoreDifference: 0,
    lineupHitterValue: 70,
  };
  const weak = player('weak', { cf: 50, cb: 50, pw: 45, bnt: 70 });
  // A batter a little above the line where bunting stops paying: he swings away today.
  const decent = player('decent', { cf: 85, cb: 85, pw: 84, bnt: 70 });
  for (const batter of [weak, decent]) {
    const standard = sacrificeBuntDecision(batter, strategy, situation);
    const often = sacrificeBuntDecision(batter, strategy, situation, 'often');
    const rarely = sacrificeBuntDecision(batter, strategy, situation, 'rarely');
    assert.equal(standard.standardRate, standard.rate);
    assert.equal(often.standardRate, standard.rate, 'the standard rate rides along');
    assert.ok(often.rate >= standard.rate && standard.rate >= rarely.rate);
  }
  assert.equal(sacrificeBuntDecision(decent, strategy, situation).rate, 0);
  assert.ok(sacrificeBuntDecision(decent, strategy, situation, 'often').rate > 0.02);
  const weakStandard = sacrificeBuntDecision(weak, strategy, situation).rate;
  assert.ok(sacrificeBuntDecision(weak, strategy, situation, 'often').rate > weakStandard * 1.2);
  assert.ok(sacrificeBuntDecision(weak, strategy, situation, 'rarely').rate < weakStandard * 0.7);
  // Not a bunt situation under any setting.
  assert.equal(sacrificeBuntDecision(weak, strategy, { ...situation, outs: 1 }, 'often').rate, 0);
});

interface LateSituation {
  /** 1-based inning; the home club (the user's) is in the field. */
  inning: number;
  lead: number;
  onMound: 'starter' | 'firstCloser' | 'reliever';
  /** Pitches thrown by the pitcher on the mound. */
  pitches: number;
  starterRuns?: number;
  starterHits?: number;
  tactics?: TeamTactics;
}

/** Play the top half of an inning from a set-up situation; who threw first, and why. */
function playHalf(situation: LateSituation) {
  configureRandom(mulberry32(5150), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const home = teams.giants,
      away = teams.tigers,
      homeStrategy = teamStrategyFor('giants'),
      plan = strategicPitcherPlan(home, homeStrategy, {});
    const [firstCloser, secondCloser] = resolveClosers(home, plan.closerPriority) as [
      Player,
      Player,
    ];
    const starter = resolveStarterRotation(home, plan.rotationOrder)[0]!;
    const awayStarter = resolveStarterRotation(away)[0]!;
    const reliever = home.pitchers.find(
      (pitcher) =>
        pitcher.role !== '先発' &&
        pitcher.activeRoster !== false &&
        pitcher.id !== firstCloser.id &&
        pitcher.id !== secondCloser.id,
    )!;
    const onMound = { starter, firstCloser, reliever }[situation.onMound];
    const score = {
      home: 1 + Math.max(0, situation.lead),
      away: 1 + Math.max(0, -situation.lead),
    };
    const outing = (pitcher: Player, isStarter: boolean, runsCharged: number) => ({
      pitcherId: pitcher.id,
      side: 'home' as const,
      isStarter,
      enteredInning: isStarter ? 1 : situation.inning,
      enteredOuts: 0,
      enteredRunners: 0,
      scoreOnEntry: isStarter ? { home: 0, away: 0 } : { ...score },
      scoreOnExit: { ...score },
      entrySeq: 0,
      outsRecorded: isStarter ? (situation.inning - 1) * 3 : 0,
      runsCharged,
    });
    const hit = (index: number): AtBatLogEntry => ({
      inning: 1 + (index % Math.max(1, situation.inning - 1)),
      isBot: false,
      batter: 'b',
      batterId: `hitter-${index}`,
      bSide: 'tigers',
      pitcher: starter.name,
      pitcherId: starter.id,
      pSide: 'giants',
      result: '1B',
      rbi: 0,
      desc: 'b、中安打',
      snap: { home: 0, away: 0 },
    });
    const gameState: GameState = {
      stage: 'regular',
      teams: { home, away },
      lineups: { home: strategicBestLineup(home).lineup, away: strategicBestLineup(away).lineup },
      park: home.park,
      matchupCounts: {},
      score,
      innings: [],
      atBatLog: Array.from({ length: situation.starterHits ?? 0 }, (_, index) => hit(index)),
      changes: [],
      curP: { home: onMound, away: awayStarter },
      pc: { home: situation.pitches, away: 0 },
      batIdx: { home: 0, away: 0 },
      usedR: { home: new Set([starter.id, onMound.id]), away: new Set([awayStarter.id]) },
      starterH: starter,
      starterA: awayStarter,
      appearances: [
        outing(starter, true, situation.starterRuns ?? 0),
        ...(onMound === starter ? [] : [outing(onMound, false, 0)]),
      ],
      scoringSequence: [],
      managementLog: [],
      postGameEvents: { awakenings: [], injuries: [] },
    };
    const half = simHalf(
      gameState,
      'away',
      situation.inning - 1,
      {},
      {
        battingStrategy: teamStrategyFor('tigers'),
        fieldingStrategy: homeStrategy,
        closerPriority: plan.closerPriority,
        bullpenPriority: plan.bullpenPriority,
        fieldingTactics: situation.tactics ?? null,
      },
    );
    const change = (gameState.managementLog ?? []).find(
      (decision) => decision.type === 'pitchingChange' && decision.playIndex === 0,
    );
    return {
      first: half.atBats[0]!.pitcherId,
      reason: change?.reason ?? '',
      starter: starter.id,
      reliever: reliever.id,
      firstCloser: firstCloser.id,
      secondCloser: secondCloser.id,
    };
  } finally {
    resetRandom();
  }
}

const withBullpen = (bullpen: TeamTactics['bullpen']): TeamTactics => ({
  ...DEFAULT_TEAM_TACTICS,
  bullpen,
});
const withCloser = (closer: TeamTactics['closer']): TeamTactics => ({
  ...DEFAULT_TEAM_TACTICS,
  closer,
});

/** The starter's pitch limit this half (the day's variation included): the fewest pitches at
 * which the standard rules take him out in the sixth of a one-run game. */
function starterLimit(): number {
  const pulled = (pitches: number) => {
    const half = playHalf({ inning: 6, lead: 1, onMound: 'starter', pitches, starterHits: 4 });
    return half.first !== half.starter;
  };
  let low = 20,
    high = 220;
  assert.ok(!pulled(low) && pulled(high));
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (pulled(middle)) high = middle;
    else low = middle;
  }
  // Sanity: a starter's usual limit, give or take his stamina and the day's variation.
  assert.ok(high > PITCHER_USAGE_BALANCE.pitchCount.starterBase - 10 && high < 140, `${high}`);
  return high;
}

test('継投の方針は先発の球数の目安と早めの交代を動かす', () => {
  const limit = starterLimit();
  const sixth = (pitches: number, tactics?: TeamTactics, starterRuns = 0) =>
    playHalf({
      inning: 6,
      lead: 1,
      onMound: 'starter',
      pitches,
      starterHits: 4,
      starterRuns,
      tactics,
    });
  // 早め: out ten pitches before the usual limit, and the play-by-play says why.
  assert.equal(sixth(limit - 10).first, sixth(limit - 10).starter, '標準なら続投');
  const early = sixth(limit - 10, withBullpen('early'));
  assert.notEqual(early.first, early.starter);
  assert.equal(early.reason, TACTIC_REASON.earlyHook);
  // 先発に任せる: still in eight pitches past it.
  assert.notEqual(sixth(limit + 8).first, sixth(limit + 8).starter, '標準なら交代');
  const long = sixth(limit + 8, withBullpen('starterLong'));
  assert.equal(long.first, long.starter);
  // The early hook: three runs before the sixth pull him under 早め, not under 標準.
  const fourth = (tactics?: TeamTactics, runs = 3, pitches = limit - 25) =>
    playHalf({
      inning: 4,
      lead: 0,
      onMound: 'starter',
      pitches,
      starterRuns: runs,
      starterHits: 6,
      tactics,
    });
  assert.equal(fourth().first, fourth().starter);
  assert.notEqual(fourth(withBullpen('early')).first, fourth(withBullpen('early')).starter);
  // Four runs pull him under 標準 but not under 先発に任せる.
  assert.notEqual(fourth(undefined, 4, limit - 15).first, fourth(undefined, 4, limit - 15).starter);
  const kept = fourth(withBullpen('starterLong'), 4, limit - 15);
  assert.equal(kept.first, kept.starter);
  // In the ninth a one-run, three-hit starter finishes under 標準; 早め gives the ball to the
  // closer, 先発に任せる keeps a two-run starter in.
  const ninth = (tactics: TeamTactics | undefined, runs: number, hits: number) =>
    playHalf({
      inning: 9,
      lead: 2,
      onMound: 'starter',
      pitches: limit - 40,
      starterRuns: runs,
      starterHits: hits,
      tactics,
    });
  assert.equal(ninth(undefined, 1, 3).first, ninth(undefined, 1, 3).starter);
  const closerTakesOver = ninth(withBullpen('early'), 1, 3);
  assert.equal(closerTakesOver.first, closerTakesOver.firstCloser);
  assert.equal(closerTakesOver.reason, TACTIC_REASON.earlyHook);
  assert.equal(ninth(undefined, 2, 5).first, ninth(undefined, 2, 5).firstCloser);
  const finishes = ninth(withBullpen('starterLong'), 2, 5);
  assert.equal(finishes.first, finishes.starter);
});

test('E1cの保証は作戦方針の下でも守られる', () => {
  const limit = starterLimit();
  // A no-hitter in the ninth keeps the ball past his usual limit, even under 早め.
  for (const tactics of [undefined, withBullpen('early'), withBullpen('starterLong')]) {
    const bid = playHalf({ inning: 9, lead: 1, onMound: 'starter', pitches: limit + 12, tactics });
    assert.equal(bid.first, bid.starter, `no-hitter under ${tactics?.bullpen ?? 'none'}`);
  }
  // An exhausted closer hands over straight to the second closer, never a one-batter bridge.
  for (const tactics of [
    withBullpen('early'),
    withBullpen('starterLong'),
    withCloser('saveOnly'),
  ]) {
    const handoff = playHalf({ inning: 9, lead: 1, onMound: 'firstCloser', pitches: 40, tactics });
    assert.equal(handoff.first, handoff.secondCloser, JSON.stringify(tactics));
  }
  // Today's closer is kept for the ninth, however early the hook.
  const eighth = playHalf({
    inning: 8,
    lead: 1,
    onMound: 'reliever',
    pitches: 40,
    tactics: { ...EXTREME },
  });
  assert.notEqual(eighth.first, eighth.firstCloser);
});

test('抑えの起用「セーブ機会のみ」は同点の9回に抑えを温存する', () => {
  // A tie in the ninth with the reliever spent: the closer under 同点でも, a reliever under
  // セーブ機会のみ, and the play-by-play names the setting.
  const tiedToo = playHalf({ inning: 9, lead: 0, onMound: 'reliever', pitches: 40 });
  assert.equal(tiedToo.first, tiedToo.firstCloser);
  const saveOnly = playHalf({
    inning: 9,
    lead: 0,
    onMound: 'reliever',
    pitches: 40,
    tactics: withCloser('saveOnly'),
  });
  assert.notEqual(saveOnly.first, saveOnly.firstCloser);
  assert.equal(saveOnly.reason, TACTIC_REASON.closerHeld);
  // A fresh reliever is not forced out for the closer in a tie...
  const fresh = playHalf({
    inning: 9,
    lead: 0,
    onMound: 'reliever',
    pitches: 0,
    tactics: withCloser('saveOnly'),
  });
  assert.equal(fresh.first, fresh.reliever);
  // ...but a save situation is still the closer's.
  const save = playHalf({
    inning: 9,
    lead: 1,
    onMound: 'reliever',
    pitches: 0,
    tactics: withCloser('saveOnly'),
  });
  assert.equal(save.first, save.firstCloser);
});

test('CPU球団の采配は、相手の作戦方針に左右されず標準のまま', () => {
  const holdWording = /強攻|任せる|自重/;
  configureRandom(mulberry32(20260802), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const keys = (Object.keys(teams) as TeamKey[]).filter((key) => key !== 'tigers');
    const seen = { cpu: 0, user: 0, tactic: 0 };
    for (let index = 0; index < 30; index += 1) {
      const opponent = keys[index % keys.length]!;
      const userHome = index % 2 === 0;
      const home = userHome ? 'tigers' : opponent,
        away = userHome ? opponent : 'tigers';
      // The pitchers as they took the field: a post-game awakening can change ratings.
      const pitchersBefore = new Map(
        [...teams[home].pitchers, ...teams[away].pitchers].map((entry) => [
          entry.id,
          structuredClone(entry),
        ]),
      );
      const game = simulateGame(
        home,
        away,
        teams,
        null,
        null,
        index,
        index,
        {},
        null,
        null,
        undefined,
        'regular',
        userHome ? { homeTactics: EXTREME } : { awayTactics: EXTREME },
      );
      const sideOf = (teamKey: TeamKey): Side =>
        game.teams.home.key === teamKey ? 'home' : 'away';
      // The lineups as they stood at each decision: the starters, with each substitution
      // applied when the (chronological) management log reaches it.
      const current: Record<Side, Player[]> = {
        home: [...(game.startingLineups?.home ?? game.lineups.home)],
        away: [...(game.startingLineups?.away ?? game.lineups.away)],
      };
      for (const decision of game.managementLog ?? []) {
        const user = decision.teamKey === 'tigers';
        if (!user) assert.doesNotMatch(decision.reason, /^方針：/, decision.reason);
        if (decision.reason.startsWith('方針：')) seen.tactic += 1;
        if (decision.type === 'pitchingChange') continue;
        assert.equal(holdWording.test(decision.reason), !decision.attempted, decision.reason);
        if (decision.type !== 'bunt' && decision.type !== 'steal') {
          const side = sideOf(decision.teamKey);
          const substitution = (game.substitutions ?? []).find(
            (entry) => entry.side === side && entry.inId === decision.playerId,
          )!;
          const incoming = game.teams[side].fielders.find(
            (entry) => entry.id === decision.playerId,
          )!;
          current[side][substitution.slot] = {
            ...incoming,
            _assignedPos: substitution.vacated === 'DH' ? undefined : substitution.vacated,
            _isDH: substitution.vacated === 'DH' ? true : undefined,
          };
          continue;
        }
        // Recompute the decision from what the game logged: CPU clubs with their own
        // strategy and no setting, the user's club with its setting.
        const battingSide = sideOf(decision.teamKey),
          fieldingSide: Side = battingSide === 'home' ? 'away' : 'home',
          lineup = current[battingSide],
          batter = lineup.find((entry) => entry.id === decision.playerId)!,
          strategy = teamStrategyFor(decision.teamKey);
        let probability: number;
        if (decision.type === 'bunt') {
          probability = sacrificeBuntDecision(
            batter,
            strategy,
            {
              inning: decision.inning,
              outs: decision.outs,
              bases: decision.bases,
              scoreDifference: decision.scoreDifference,
              lineupHitterValue: lineupHitterValue(lineup),
            },
            user ? EXTREME.bunt : 'standard',
          ).rate;
        } else {
          const catcher = current[fieldingSide].find(
            (entry) => !entry._isDH && (entry._assignedPos === '捕手' || entry.pos === '捕手'),
          );
          const play = game.atBatLog.filter(
            (entry) => entry.inning === decision.inning && entry.isBot === (battingSide === 'home'),
          )[decision.playIndex ?? 0]!;
          const pitcher = pitchersBefore.get(play.pitcherId)!;
          const context = {
            inning: decision.inning,
            outs: decision.outs,
            scoreDifference: decision.scoreDifference,
          };
          const tactic = user ? EXTREME.steal : 'standard';
          probability = decision.bases[0]
            ? stealAttemptRate(batter, catcher, pitcher, strategy, context, tactic)
            : stealThirdAttemptRate(batter, catcher, pitcher, strategy, context, tactic);
        }
        assert.equal(decision.probability, probability, `${decision.type} ${decision.teamKey}`);
        seen[user ? 'user' : 'cpu'] += 1;
      }
    }
    assert.ok(seen.cpu > 100 && seen.user > 100 && seen.tactic > 10, JSON.stringify(seen));
  } finally {
    resetRandom();
  }
});

function newGame(tactics: TeamTactics): RuntimeState {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'tactics-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'tigers',
    viewTeam: 'tigers',
    lineup: recommendedLineup(teams.tigers),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    tactics,
  };
}

test('作戦方針は自分で進めた試合で使われ、おまかせ進行では標準の采配に戻る', () => {
  const reasons = (state: RuntimeState) =>
    Object.values(state.recentPlayLogs).flatMap((log) =>
      log.halves.flatMap((half) =>
        half.events.flatMap((event) =>
          'decision' in event && event.decision.teamKey === 'tigers' ? [event.decision.reason] : [],
        ),
      ),
    );
  const run = (manage: boolean) => {
    configureRandom(mulberry32(777), () => Date.UTC(2026, 0, 1));
    try {
      return applySkip(newGame({ ...EXTREME }), 'week', manage);
    } finally {
      resetRandom();
    }
  };
  const played = run(false);
  assert.ok(reasons(played).some((reason) => reason.startsWith('方針：')));
  assert.deepEqual(played.tactics, EXTREME, 'the setting stays as it was');
  const delegated = run(true);
  assert.ok(reasons(delegated).length > 0);
  assert.ok(reasons(delegated).every((reason) => !reason.startsWith('方針：')));
});

const createBackend = () => {
  const values = new Map<string, string>();
  const backend: StorageBackend = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
    },
  };
  return backend;
};

test('作戦方針はセーブに残り、旧セーブや壊れた値は標準として読み込まれる', async () => {
  configureRandom(mulberry32(31), () => Date.UTC(2026, 0, 1));
  try {
    const teams: Teams = initTeams();
    const base = {
      teams,
      playerTeam: 'tigers',
      viewTeam: 'tigers',
      season: { year: 2026, schedule: generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }) },
      lineup: [],
    };
    // A save from before the setting existed reads as the standard setting.
    const legacy = migrateSaveData(base);
    assert.ok(legacy);
    assert.deepEqual(legacy.tactics, DEFAULT_TEAM_TACTICS);
    // Unknown values fall back one setting at a time.
    assert.deepEqual(
      migrateSaveData({ ...base, tactics: { steal: 'turbo', bunt: 'rarely', bullpen: 7 } })
        ?.tactics,
      { ...DEFAULT_TEAM_TACTICS, bunt: 'rarely' },
    );
    // A chosen setting survives saving, loading, export and import.
    const chosen: TeamTactics = {
      steal: 'cautious',
      bunt: 'rarely',
      bullpen: 'starterLong',
      closer: 'saveOnly',
      bench: 'none',
    };
    // A save from before 控えの起用 existed keeps its other settings and uses the bench as
    // standard.
    assert.deepEqual(
      migrateSaveData({
        ...base,
        tactics: { steal: 'cautious', bunt: 'rarely', bullpen: 'starterLong', closer: 'saveOnly' },
      })?.tactics,
      { ...chosen, bench: 'standard' },
    );
    const save = migrateSaveData({ ...base, tactics: chosen });
    assert.ok(save);
    const backend = createBackend();
    assert.equal(await saveGameToSlot(save, 2, backend), true);
    assert.deepEqual((await loadGameFromSlot(2, backend))?.tactics, chosen);
    assert.deepEqual(importSaveData(exportSaveData(save))?.tactics, chosen);
  } finally {
    resetRandom();
  }
});
