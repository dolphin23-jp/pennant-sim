// Invariants that must hold inside every simulated game. League-average balance checks
// (baseline/season-stats.json) cannot catch these: a season can land on a plausible
// batting average while individual games still break the rules of baseball.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  batterRunnerResponsibility,
  buildGameBoxScore,
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  simulateGame,
} from '../src/engine';
import type { AccumulatedStats, GameState, PitcherStats, Player, TeamKey } from '../src/engine';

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

const RUNNING_RESULTS = new Set(['SB', 'CS']);
const NON_AT_BAT_RESULTS = new Set(['BB', 'HBP', 'SH', 'SF']);
const REACHED_BASE_RESULTS = new Set(['1B', '2B', '3B', 'BB', 'HBP', 'E']);

/** Simulate a slice of a season through the ordinary game path. */
function simulateGames(count: number, seed: number): GameState[] {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
    TeamKey,
    number
  >;
  const games: GameState[] = [];
  let accumulated: AccumulatedStats = {};
  for (const game of schedule.slice(0, count)) {
    const result = simulateGame(
      game.homeKey,
      game.awayKey,
      teams,
      null,
      null,
      rotations[game.homeKey],
      rotations[game.awayKey],
      accumulated,
      null,
      null,
      game.date,
    );
    games.push(result);
    accumulated = accumulateStatsAll(result, accumulated);
    rotations[game.homeKey] += 1;
    rotations[game.awayKey] += 1;
  }
  return games;
}

/**
 * Replay a game half-inning by half-inning from its at-bat log, recovering the base and
 * out state before each event so rule violations become visible.
 */
function replay(
  game: GameState,
  onEvent: (context: { result: string; outs: number; onFirst: boolean; pitcherId: string }) => void,
): Map<string, number> {
  const outsByPitcher = new Map<string, number>();
  const halves = new Map<string, typeof game.atBatLog>();
  for (const entry of game.atBatLog) {
    const key = `${entry.inning}:${entry.isBot}`;
    if (!halves.has(key)) halves.set(key, []);
    halves.get(key)!.push(entry);
  }
  for (const entries of halves.values()) {
    let outs = 0;
    let onFirst = false;
    let onSecond = false;
    let onThird = false;
    for (const entry of entries) {
      onEvent({ result: entry.result, outs, onFirst, pitcherId: entry.pitcherId });
      const addOut = (n: number): void => {
        outsByPitcher.set(entry.pitcherId, (outsByPitcher.get(entry.pitcherId) ?? 0) + n);
        outs += n;
      };
      switch (entry.result) {
        case 'DP':
          // A half-inning ends at three outs, so a double play can only ever retire as
          // many runners as the inning has room for.
          addOut(Math.min(2, 3 - outs));
          onFirst = false;
          break;
        case 'SH':
          addOut(1);
          onThird = onThird || onSecond;
          onSecond = onFirst;
          onFirst = false;
          break;
        case 'SF':
          addOut(1);
          onThird = false;
          break;
        case 'K':
        case 'GO':
        case 'FO':
        case 'CS':
          addOut(1);
          // A caught-stealing runner came from first (stealing second) unless first is
          // empty, in which case it was the second-base runner going for third.
          if (entry.result === 'CS') {
            if (onFirst) onFirst = false;
            else onSecond = false;
          }
          if ((entry.result === 'GO' || entry.result === 'FO') && entry.rbi > 0) onThird = false;
          break;
        case 'SB':
          if (onFirst) {
            onSecond = true;
            onFirst = false;
          } else {
            onThird = true;
            onSecond = false;
          }
          break;
        case 'HR':
          onFirst = onSecond = onThird = false;
          break;
        case '3B':
          onFirst = onSecond = false;
          onThird = true;
          break;
        case '2B':
          onFirst = false;
          onSecond = true;
          break;
        default:
          if (onSecond && !onThird) onThird = true;
          onFirst = true;
          break;
      }
      if (outs >= 3) break;
    }
  }
  return outsByPitcher;
}

test('併殺は一塁に走者がいて2アウト未満の場面でのみ発生する', () => {
  const games = simulateGames(120, 4242);
  let doublePlays = 0;
  let illegal = 0;
  for (const game of games) {
    replay(game, ({ result, outs, onFirst }) => {
      if (result !== 'DP') return;
      doublePlays += 1;
      if (!onFirst || outs >= 2) illegal += 1;
    });
  }
  assert.ok(doublePlays > 0, '検証に足りる併殺が発生していること');
  assert.equal(illegal, 0, `成立条件を満たさない併殺が${illegal}件あった`);
  resetRandom();
});

test('投手に記録されるアウト数が、試合中に実際に発生したアウト数と一致する', () => {
  const games = simulateGames(120, 909);
  let mismatches = 0;
  for (const game of games) {
    const realOuts = replay(game, () => {});
    const recorded = accumulateStatsAll(game, {});
    for (const [pitcherId, outs] of realOuts) {
      const ip3 = (recorded[pitcherId] as PitcherStats | undefined)?.ip3 ?? 0;
      if (ip3 !== outs) mismatches += 1;
    }
  }
  assert.equal(mismatches, 0, `投球回と実アウト数が不一致の投手が${mismatches}人いた`);
  resetRandom();
});

test('盗塁企図は打席数・打数・投球数を増やさない', () => {
  const games = simulateGames(60, 5150);
  let stealEvents = 0;
  for (const game of games) {
    const stolen = game.atBatLog.filter((entry) => RUNNING_RESULTS.has(entry.result));
    stealEvents += stolen.length;
    for (const entry of stolen) {
      assert.equal(entry.pc, undefined, '盗塁イベントに投球数が付いていない');
    }
  }
  assert.ok(stealEvents > 0, '検証に足りる盗塁企図が発生していること');

  // A pitcher's pitch count must equal the sum of their plate-appearance pitches only.
  for (const game of games) {
    const stats = accumulateStatsAll(game, {});
    const expected = new Map<string, number>();
    for (const entry of game.atBatLog) {
      if (RUNNING_RESULTS.has(entry.result)) continue;
      expected.set(entry.pitcherId, (expected.get(entry.pitcherId) ?? 0) + (entry.pc || 3));
    }
    for (const [pitcherId, pitches] of expected) {
      assert.equal((stats[pitcherId] as PitcherStats).pc, pitches);
    }
  }
  resetRandom();
});

test('犠打・犠飛は打席数に入るが打数には入らない', () => {
  const games = simulateGames(200, 7777);
  let sacrifices = 0;
  for (const game of games) {
    const stats = accumulateStatsAll(game, {});
    const expected = new Map<string, { pa: number; ab: number; sh: number; sf: number }>();
    for (const entry of game.atBatLog) {
      if (RUNNING_RESULTS.has(entry.result)) continue;
      const line = expected.get(entry.batterId) ?? { pa: 0, ab: 0, sh: 0, sf: 0 };
      line.pa += 1;
      if (!NON_AT_BAT_RESULTS.has(entry.result)) line.ab += 1;
      if (entry.result === 'SH') line.sh += 1;
      if (entry.result === 'SF') line.sf += 1;
      expected.set(entry.batterId, line);
    }
    for (const [batterId, line] of expected) {
      sacrifices += line.sh + line.sf;
      const recorded = stats[batterId];
      assert.equal(recorded?.type, 'bat');
      if (recorded?.type !== 'bat') continue;
      assert.equal(recorded.pa, line.pa);
      assert.equal(recorded.ab, line.ab);
      assert.equal(recorded.bnt, line.sh);
      assert.equal(recorded.sf, line.sf);
    }
  }
  assert.ok(sacrifices > 0, '検証に足りる犠打・犠飛が発生していること');
  resetRandom();
});

test('得点者IDの総数がチーム得点と一致する', () => {
  const games = simulateGames(150, 31337);
  for (const game of games) {
    const scored = game.atBatLog.reduce(
      (total, entry) => total + (entry.scoredIds ?? []).length,
      0,
    );
    assert.equal(
      scored,
      game.score.home + game.score.away,
      '記録された得点者の人数と最終スコアが一致する',
    );
  }
  resetRandom();
});

test('1プレーで複数の走者が生還したときは、先頭の走者から本塁を踏んだ順に記録される', () => {
  // The scoring sequence is read in this order to find the go-ahead run, and with it the
  // losing pitcher, so a trailing runner listed first can charge the loss to the wrong arm.
  const games = simulateGames(300, 20260727);
  let multiRunPlays = 0;
  for (const game of games) {
    let half = '';
    let lastBatted = new Map<string, number>();
    game.atBatLog.forEach((entry, index) => {
      const key = `${entry.inning}:${entry.isBot}`;
      if (key !== half) {
        half = key;
        lastBatted = new Map();
      }
      if (!RUNNING_RESULTS.has(entry.result)) lastBatted.set(entry.batterId, index);
      // Runners cannot pass each other, so whoever batted earlier in the half is further on.
      const order = (entry.runsScored ?? []).map((run) => lastBatted.get(run.runnerId) ?? -1);
      if (order.length > 1) multiRunPlays += 1;
      assert.deepEqual(
        order,
        [...order].sort((first, second) => first - second),
        `${entry.desc}: 先頭の走者から順に生還する`,
      );
    });
  }
  assert.ok(multiRunPlays > 50, '検証に足りる複数得点のプレーがあること');
  resetRandom();
});

test('引き分け試合には勝利投手・敗戦投手・セーブを付けず、ホールドは付ける', () => {
  // Ties are rare, so scan enough games to be sure at least one shows up.
  const games = simulateGames(858, 20260725);
  const ties = games.filter((game) => game.score.home === game.score.away);
  assert.ok(ties.length > 0, '検証に足りる引き分けが発生していること');
  let holds = 0;
  for (const game of ties) {
    assert.equal(game.winnerPitcherId ?? null, null);
    assert.equal(game.loserPitcherId ?? null, null);
    assert.equal(game.savePitcherId ?? null, null);
    // NPBのホールドは試合の勝敗と無関係：同点を守って降板した中継ぎにも付く。
    // 試合を投げ終えた投手（各チームの最後の投手）には付かない。
    const appearances = game.appearances ?? [];
    for (const side of ['home', 'away'] as const) {
      const finisher = [...appearances].reverse().find((entry) => entry.side === side);
      assert.ok(!(game.holdPitcherIds ?? []).includes(finisher?.pitcherId ?? ''));
    }
    holds += (game.holdPitcherIds ?? []).length;
  }
  assert.ok(holds > 0, '引き分け試合でもホールドが記録されること');
  resetRandom();
});

test('熟練度は全12球団に同じ条件で適用される', () => {
  // Every club's players must appear in the accumulated stats that drive in-season
  // mastery; if only the user's team were tracked, CPU clubs would be frozen at the
  // opening mastery value all year.
  const games = simulateGames(200, 616);
  let accumulated: AccumulatedStats = {};
  for (const game of games) accumulated = accumulateStatsAll(game, accumulated);

  // Rosters come from the games themselves; re-running initTeams() would mint different
  // player IDs than the ones that actually played.
  const rosters = new Map<TeamKey, Set<string>>();
  for (const game of games) {
    for (const side of ['home', 'away'] as const) {
      const team = game.teams[side];
      const ids = rosters.get(team.key) ?? new Set<string>();
      for (const player of [...team.fielders, ...team.pitchers]) ids.add(player.id);
      rosters.set(team.key, ids);
    }
  }
  assert.equal(rosters.size, 12, '12球団すべてが登場していること');

  for (const [teamKey, ids] of rosters) {
    const tracked = [...ids].filter((id) => accumulated[id]).length;
    assert.ok(
      tracked > 0,
      `${teamKey}の選手が熟練度の入力となる累積成績に含まれている（特定球団だけ除外されていない）`,
    );
  }
  resetRandom();
});

test('失策で出塁した走者の得点は自責点にならない', () => {
  const games = simulateGames(200, 8080);
  let errorsSeen = 0;
  let unearnedSeen = 0;
  for (const game of games) {
    for (const entry of game.atBatLog) {
      if (entry.errorFielderId) errorsSeen += 1;
      for (const run of entry.runsScored ?? []) {
        if (!run.earned) unearnedSeen += 1;
        // Every charged run names a pitcher who actually appeared in the game.
        const pitched = game.atBatLog.some((other) => other.pitcherId === run.chargedPitcherId);
        assert.ok(pitched, '失点は実際に登板した投手へ記録される');
      }
    }
    // A run scored by a runner who reached on an error is never earned. How a runner got
    // on is only meaningful within his own half-inning, and reaching cleanly later in the
    // same inning clears the flag.
    const halves = new Map<string, typeof game.atBatLog>();
    for (const entry of game.atBatLog) {
      const key = `${entry.inning}:${entry.isBot}`;
      if (!halves.has(key)) halves.set(key, []);
      halves.get(key)!.push(entry);
    }
    for (const entries of halves.values()) {
      const reachedOnError = new Map<string, boolean>();
      for (const entry of entries) {
        for (const run of entry.runsScored ?? []) {
          if (reachedOnError.get(run.runnerId)) {
            assert.equal(run.earned, false, '失策で出塁した走者の生還は非自責');
          }
        }
        if (REACHED_BASE_RESULTS.has(entry.result) || entry.errorFielderId) {
          reachedOnError.set(entry.batterId, Boolean(entry.errorFielderId));
        }
      }
    }
  }
  assert.ok(errorsSeen > 0, '検証に足りる失策が発生していること');
  assert.ok(unearnedSeen > 0, '検証に足りる非自責点が発生していること');
  resetRandom();
});

test('野選で出塁した打者は封殺された走者の責任を引き継ぐ（9.16(g)）', () => {
  const earlier = { pitcherId: 'p1', reachedOnError: false };
  const onError = { pitcherId: 'p1', reachedOnError: true };
  const runner = { id: 'r1' } as Player;
  const lead = { id: 'r2' } as Player;
  const lookup =
    (entries: Record<string, { pitcherId: string; reachedOnError: boolean }>) => (id: string) =>
      entries[id];
  // Reaching cleanly or on an error, the batter answers to the pitcher who faced him.
  assert.deepEqual(
    batterRunnerResponsibility(
      { pitcherId: 'p2', result: '1B', basesBefore: [runner, false, false] },
      lookup({ r1: earlier }),
    ),
    { pitcherId: 'p2', reachedOnError: false },
  );
  assert.deepEqual(
    batterRunnerResponsibility(
      { pitcherId: 'p2', result: 'E', basesBefore: [false, false, false] },
      lookup({}),
    ),
    { pitcherId: 'p2', reachedOnError: true },
  );
  // Safe on a fielder's choice that retires the previous pitcher's runner at second.
  assert.deepEqual(
    batterRunnerResponsibility(
      { pitcherId: 'p2', result: 'GO', forceOutAt: 'second', basesBefore: [runner, false, false] },
      lookup({ r1: earlier }),
    ),
    earlier,
  );
  // A failed bunt that cuts down the runner from second at third; he had reached on an error.
  assert.deepEqual(
    batterRunnerResponsibility(
      { pitcherId: 'p2', result: 'GO', forceOutAt: 'third', basesBefore: [runner, lead, false] },
      lookup({ r1: earlier, r2: onError }),
    ),
    onError,
  );
});

test('失点は走者を出した投手に記録され、野選の打者走者は封殺された走者の投手が負う', () => {
  // Replay each half-inning with runner identities (runners cannot pass each other, so the
  // runners left on base fill the occupied bases lead runner first) and check every run.
  const games = simulateGames(858, 20260725);
  let runsChecked = 0;
  let inheritedOnFieldersChoice = 0;
  for (const game of games) {
    let half = '';
    let runners: Array<string | null> = [null, null, null];
    // `fromEarlierPitcher`: safe on a fielder's choice that retired another pitcher's runner.
    let responsibility = new Map<
      string,
      { pitcherId: string; error: boolean; fromEarlierPitcher?: boolean }
    >();
    const pinchRunners = (game.substitutions ?? []).filter(
      (substitution) => substitution.kind === 'pinchRunner',
    );
    for (const entry of game.atBatLog) {
      const key = `${entry.inning}:${entry.isBot}`;
      if (key !== half) {
        half = key;
        runners = [null, null, null];
        responsibility = new Map();
      }
      // A pinch runner takes over the runner replaced, and that runner's pitcher keeps
      // the responsibility (a runner cannot do anything else while on base, so the
      // swap can be made at any point of the stay).
      for (const substitution of pinchRunners) {
        if (`${substitution.inning}:${substitution.isBot}` !== key) continue;
        const base = runners.indexOf(substitution.outId);
        if (base < 0) continue;
        runners[base] = substitution.inId;
        const carried = responsibility.get(substitution.outId);
        if (carried) {
          responsibility.set(substitution.inId, carried);
          responsibility.delete(substitution.outId);
        }
      }
      const running = RUNNING_RESULTS.has(entry.result);
      for (const run of entry.runsScored ?? []) {
        // The batter scoring on his own home run is always the current pitcher's.
        const expected =
          run.runnerId === entry.batterId && !running
            ? { pitcherId: entry.pitcherId, error: false }
            : responsibility.get(run.runnerId);
        assert.ok(expected, `${entry.desc}: 生還した走者の出塁が記録されている`);
        assert.equal(run.chargedPitcherId, expected.pitcherId, `${entry.desc}: 失点の責任投手`);
        if (expected.error) assert.equal(run.earned, false, `${entry.desc}: 失策の走者は非自責`);
        if (expected.fromEarlierPitcher) inheritedOnFieldersChoice += 1;
        runsChecked += 1;
      }
      const retired =
        entry.result === 'GO' && entry.forceOutAt
          ? runners[entry.forceOutAt === 'second' ? 0 : 1]
          : entry.result === 'DP'
            ? runners[0]
            : entry.result === 'CS'
              ? entry.batterId
              : null;
      const batterSafe =
        !running &&
        (REACHED_BASE_RESULTS.has(entry.result) || Boolean(retired && entry.forceOutAt));
      const scored = new Set((entry.runsScored ?? []).map((run) => run.runnerId));
      const remaining = [runners[2], runners[1], runners[0]].filter(
        (id): id is string => Boolean(id) && id !== retired && !scored.has(id!),
      );
      if (batterSafe && !scored.has(entry.batterId)) {
        remaining.push(entry.batterId);
        const replaced = entry.forceOutAt && retired ? responsibility.get(retired) : undefined;
        responsibility.set(
          entry.batterId,
          replaced
            ? { ...replaced, fromEarlierPitcher: replaced.pitcherId !== entry.pitcherId }
            : { pitcherId: entry.pitcherId, error: entry.result === 'E' },
        );
      }
      const occupied = [2, 1, 0].filter((base) => entry.basesAfter?.[base]);
      runners = [null, null, null];
      if (occupied.length === remaining.length)
        remaining.forEach((id, index) => (runners[occupied[index]!] = id));
    }
  }
  assert.ok(runsChecked > 5_000, '検証に足りる得点があること');
  assert.ok(inheritedOnFieldersChoice > 0, '野選で前の投手の走者を引き継いだ得点があること');
  resetRandom();
});

test('自責点は失点を上回らず、失点の合計は両チームの得点と一致する', () => {
  const games = simulateGames(150, 2468);
  for (const game of games) {
    const stats = accumulateStatsAll(game, {});
    // Re-tally straight from the log so the accumulator cannot quietly ignore the
    // earned flag it is handed.
    const expected = new Map<string, { r: number; er: number }>();
    for (const entry of game.atBatLog) {
      for (const run of entry.runsScored ?? []) {
        const line = expected.get(run.chargedPitcherId) ?? { r: 0, er: 0 };
        line.r += 1;
        if (run.earned) line.er += 1;
        expected.set(run.chargedPitcherId, line);
      }
    }
    let chargedRuns = 0;
    for (const line of Object.values(stats)) {
      if (line.type !== 'pit') continue;
      assert.ok(line.er <= line.r, '自責点が失点を超えない');
      chargedRuns += line.r;
    }
    for (const [pitcherId, line] of expected) {
      const recorded = stats[pitcherId];
      assert.equal(recorded?.type, 'pit');
      if (recorded?.type !== 'pit') continue;
      assert.equal(recorded.r, line.r, '失点が打席ログの集計と一致する');
      assert.equal(recorded.er, line.er, '自責点が打席ログの集計と一致する');
    }
    assert.equal(
      chargedRuns,
      game.score.home + game.score.away,
      '投手に記録された失点の合計が最終スコアと一致する',
    );
  }
  resetRandom();
});

test('勝利投手・敗戦投手・セーブは公式の成立条件を満たす', () => {
  const games = simulateGames(858, 13579);
  let reliefWins = 0;
  let saves = 0;
  for (const game of games) {
    if (game.score.home === game.score.away) continue;
    const appearances = game.appearances ?? [];
    const homeWon = game.score.home > game.score.away;
    const winningSide = homeWon ? 'home' : 'away';

    assert.ok(game.winnerPitcherId, '決着した試合には必ず勝利投手がいる');
    assert.ok(game.loserPitcherId, '決着した試合には必ず敗戦投手がいる');
    assert.notEqual(game.winnerPitcherId, game.loserPitcherId);

    const winner = appearances.find((entry) => entry.pitcherId === game.winnerPitcherId);
    const loser = appearances.find((entry) => entry.pitcherId === game.loserPitcherId);
    assert.equal(winner?.side, winningSide, '勝利投手は勝ったチームの投手');
    assert.notEqual(loser?.side, winningSide, '敗戦投手は負けたチームの投手');
    if (winner && !winner.isStarter) reliefWins += 1;
    // A starter only gets the win after five innings.
    if (winner?.isStarter)
      assert.ok(winner.outsRecorded >= 15, '先発の勝利投手は5回以上投げている');

    if (game.savePitcherId) {
      saves += 1;
      assert.notEqual(game.savePitcherId, game.winnerPitcherId, 'セーブは勝利投手には付かない');
      const saver = appearances.find((entry) => entry.pitcherId === game.savePitcherId);
      assert.equal(saver?.side, winningSide, 'セーブは勝ったチームの投手');
      assert.equal(
        appearances.filter((entry) => entry.side === winningSide).at(-1)?.pitcherId,
        game.savePitcherId,
        'セーブは試合を締めた投手に付く',
      );
    }
    for (const id of game.holdPitcherIds ?? []) {
      assert.notEqual(id, game.winnerPitcherId, 'ホールドは勝利投手には付かない');
      assert.notEqual(id, game.savePitcherId, 'ホールドはセーブ投手には付かない');
    }
  }
  assert.ok(reliefWins > 0, '救援勝利が発生していること');
  assert.ok(saves > 0, 'セーブが発生していること');
  resetRandom();
});

test('打球はすべて種別と守備位置を持ち、失策は守備側の選手に記録される', () => {
  const games = simulateGames(120, 24680);
  const contactResults = new Set(['1B', '2B', '3B', 'HR', 'GO', 'FO', 'DP', 'E']);
  let contacted = 0;
  for (const game of games) {
    // Everyone who took the field: the starters and whoever came in for them.
    const entered = (side: 'home' | 'away') =>
      new Set([
        ...(game.startingLineups?.[side] ?? game.lineups[side]).map((player) => player.id),
        ...(game.substitutions ?? [])
          .filter((substitution) => substitution.side === side)
          .map((substitution) => substitution.inId),
      ]);
    const defenders: Record<string, Set<string>> = {
      [game.teams.home.key]: entered('home'),
      [game.teams.away.key]: entered('away'),
    };
    for (const pitcher of game.teams.home.pitchers) defenders[game.teams.home.key]!.add(pitcher.id);
    for (const pitcher of game.teams.away.pitchers) defenders[game.teams.away.key]!.add(pitcher.id);
    for (const entry of game.atBatLog) {
      if (!contactResults.has(entry.result)) continue;
      contacted += 1;
      assert.ok(entry.battedBall, `${entry.result}に打球種別が付いている`);
      assert.ok(entry.dir, `${entry.result}に打球方向が付いている`);
      if (entry.errorFielderId) {
        assert.ok(
          defenders[entry.pSide]?.has(entry.errorFielderId),
          '失策は守備側の選手に記録される',
        );
      }
    }
  }
  assert.ok(contacted > 0, '検証に足りるインプレー打球が発生していること');
  resetRandom();
});

test('継投時の登板・降板スコアは、その時点の実際のスコアと一致する', () => {
  const games = simulateGames(300, 97531);
  let checked = 0;
  for (const game of games) {
    for (const appearance of game.appearances ?? []) {
      if (appearance.isStarter) continue;
      const firstIndex = game.atBatLog.findIndex(
        (entry) => entry.pitcherId === appearance.pitcherId,
      );
      if (firstIndex < 0) continue;
      const previous = game.atBatLog
        .slice(0, firstIndex)
        .reverse()
        .find((entry) => entry.snap);
      const scoreBefore = previous?.snap ?? { home: 0, away: 0 };
      assert.deepEqual(appearance.scoreOnEntry, scoreBefore, '登板時のスコアは直前の実スコア');
      checked += 1;
    }
  }
  assert.ok(checked > 100, '検証に足りる救援登板があること');
  resetRandom();
});

test('勝利投手は最終的な勝ち越し時点の記録上の投手、セーブは公式の3条件のいずれかを満たす', () => {
  const games = simulateGames(858, 86420);
  let starterWinsChecked = 0;
  for (const game of games) {
    if (game.score.home === game.score.away) continue;
    const winningSide = game.score.home > game.score.away ? 'home' : 'away';
    const lead = (score: { home: number; away: number }) =>
      winningSide === 'home' ? score.home - score.away : score.away - score.home;
    const scoring = game.scoringSequence ?? [];
    let goAhead = -1;
    for (let index = scoring.length - 1; index >= 0; index -= 1) {
      const event = scoring[index]!;
      const before =
        index > 0
          ? lead({ home: scoring[index - 1]!.homeScore, away: scoring[index - 1]!.awayScore })
          : 0;
      if (
        event.scoringSide === winningSide &&
        before <= 0 &&
        lead({ home: event.homeScore, away: event.awayScore }) > 0
      ) {
        goAhead = index;
        break;
      }
    }
    const winners = (game.appearances ?? []).filter((entry) => entry.side === winningSide);
    const pitcherOfRecord = [...winners]
      .reverse()
      .find((entry) => (entry.entrySeq ?? 0) <= goAhead);
    assert.ok(pitcherOfRecord);
    if (!pitcherOfRecord.isStarter || pitcherOfRecord.outsRecorded >= 15) {
      assert.equal(
        game.winnerPitcherId,
        pitcherOfRecord.pitcherId,
        '勝ち越し時点の記録上の投手が勝利投手',
      );
    }
    // A starter whose lead was lost after he left cannot be the winner.
    const winner = winners.find((entry) => entry.pitcherId === game.winnerPitcherId);
    if (winner?.isStarter) {
      starterWinsChecked += 1;
      assert.equal(pitcherOfRecord, winner, '先発の勝利はリードが最後まで保たれた場合のみ');
    }

    if (game.savePitcherId) {
      const saver = winners.find((entry) => entry.pitcherId === game.savePitcherId)!;
      const leadOnEntry = lead(saver.scoreOnEntry);
      assert.ok(
        (leadOnEntry > 0 && leadOnEntry <= 3 && saver.outsRecorded >= 3) ||
          (leadOnEntry > 0 && leadOnEntry - saver.enteredRunners <= 2) ||
          saver.outsRecorded >= 9,
        'セーブは「3点以内で1回以上」「同点の走者が塁上・打席・次打者」「3回以上」のいずれか',
      );
    }
  }
  assert.ok(starterWinsChecked > 100, '先発勝利が十分に発生していること');
  resetRandom();
});

test('サヨナラは決勝点で試合が終わり、本塁打以外なら1点差で決着する', () => {
  const games = simulateGames(858, 11223);
  let walkOffs = 0;
  for (const game of games) {
    const last = game.atBatLog.at(-1);
    if (!last || !last.isBot || last.inning < 9 || game.score.home <= game.score.away) continue;
    if (!last.runsScored?.length || last.result === 'HR') continue;
    walkOffs += 1;
    assert.equal(game.score.home - game.score.away, 1, 'サヨナラは1点差で終了する');
    const [hitBase] = ['1B', '2B', '3B'].filter((hit) => hit === last.result);
    if (
      hitBase &&
      last.basesBefore?.[2] &&
      last.snap.home - last.runsScored.length === game.score.away
    ) {
      assert.equal(last.result, '1B', '三塁走者がサヨナラの走者なら打者は単打');
    }
  }
  assert.ok(walkOffs > 5, 'サヨナラ試合が十分に発生していること');
  resetRandom();
});

test('ゴロアウトで押し出された走者は一塁に残らず、内野フライは犠飛にならない、延長は12回まで', () => {
  const games = simulateGames(300, 55667);
  let forcedGroundOuts = 0;
  let fieldersChoices = 0;
  for (const game of games) {
    assert.ok(game.innings.length <= 12, '延長は12回まで');
    const plateAppearances = game.atBatLog.filter((entry) => entry.basesBefore);
    plateAppearances.forEach((entry, index) => {
      assert.ok(
        !(entry.result === 'SF' && entry.battedBall === 'popup'),
        '内野フライは犠飛にならない',
      );
      if (entry.result !== 'GO' || !entry.basesBefore?.[0] || (entry.outsBefore ?? 0) >= 2) return;
      const next = plateAppearances[index + 1];
      if (!next || next.inning !== entry.inning || next.isBot !== entry.isBot) return;
      forcedGroundOuts += 1;
      // A fielder's choice puts the batter on first in place of the runner forced at second
      // (he may steal before the next plate appearance, so read the play's own record).
      if (entry.forceOutAt) {
        fieldersChoices += 1;
        assert.equal(entry.basesAfter?.[0], true, '野選では打者が一塁に残る');
        const following = game.atBatLog[game.atBatLog.indexOf(entry) + 1];
        if (following && following.inning === entry.inning && following.isBot === entry.isBot)
          assert.equal(following.outsBefore, (entry.outsBefore ?? 0) + 1, '野選のアウトは1つ');
        return;
      }
      assert.equal(next.basesBefore?.[0], false, 'ゴロアウトで一塁走者は二塁へ進む');
    });
  }
  assert.ok(forcedGroundOuts > 50, '一塁走者ありのゴロアウトが十分に発生していること');
  assert.ok(fieldersChoices > 10, '二塁封殺の野選が発生していること');
  resetRandom();
});

test('失策はすべて守備側の選手（投手を含む）に記録され、ボックススコアと個人成績が一致する', () => {
  const games = simulateGames(300, 4711);
  let errorPlays = 0;
  let pitcherErrors = 0;
  for (const game of games) {
    const errorEntries = game.atBatLog.filter((entry) => entry.errorFielderId);
    for (const entry of game.atBatLog)
      if (entry.result === 'E') assert.ok(entry.errorFielderId, '出塁失策には失策者が付く');
    errorPlays += errorEntries.length;
    const box = buildGameBoxScore(game, 'g', '2026-04-01', 2026, {});
    assert.equal(box.homeErrors + box.awayErrors, errorEntries.length, 'ボックススコアの失策数');

    const stats = accumulateStatsAll(game, {});
    const charged = new Map<string, number>();
    for (const entry of errorEntries)
      charged.set(entry.errorFielderId!, (charged.get(entry.errorFielderId!) ?? 0) + 1);
    for (const [fielderId, count] of charged) {
      const line = stats[fielderId];
      assert.ok(line, '失策者の成績行がある');
      assert.equal(line.e, count, '個人の失策数が試合の失策数と一致する');
      if (line.type === 'pit') pitcherErrors += count;
    }
    for (const line of Object.values(stats))
      for (const [key, value] of Object.entries(line))
        if (typeof value === 'number') assert.ok(Number.isFinite(value), `${key} が有限値である`);
  }
  assert.ok(errorPlays > 50, '検証に足りる失策が発生していること');
  assert.ok(pitcherErrors > 0, '投手の失策も記録されていること');
  resetRandom();
});

test('塁上の走者・アウト・得点の数が、すべてのプレーで辻褄が合う', () => {
  const games = simulateGames(200, 8642);
  let checked = 0;
  for (const game of games) {
    const last = game.atBatLog.at(-1);
    game.atBatLog.forEach((entry, index) => {
      if (!entry.basesAfter || entry.outsBefore === undefined) return;
      // A walk-off ends the game with the winning run, whatever the other runners did.
      if (entry === last) return;
      const next = game.atBatLog[index + 1];
      const sameHalf = next && next.inning === entry.inning && next.isBot === entry.isBot;
      if (!sameHalf) return;
      const before =
        entry.result === 'SB' || entry.result === 'CS'
          ? // A steal play has no batter; the runner list before is the previous play's.
            (game.atBatLog[index - 1]?.basesAfter ?? entry.basesBefore)
          : entry.basesBefore;
      if (!before) return;
      const batter = entry.result === 'SB' || entry.result === 'CS' ? 0 : 1;
      const occupied = (bases: readonly boolean[]) => bases.filter(Boolean).length;
      const outsOnPlay = (next.outsBefore ?? 0) - entry.outsBefore;
      const runsOnPlay = (entry.runsScored ?? []).length;
      assert.equal(
        occupied(before) + batter,
        occupied(entry.basesAfter) + outsOnPlay + runsOnPlay,
        `${entry.result}（${entry.desc}）の前後で走者・アウト・得点が合わない`,
      );
      checked += 1;
    });
  }
  assert.ok(checked > 10_000, '検証に足りるプレーがあること');
  resetRandom();
});
