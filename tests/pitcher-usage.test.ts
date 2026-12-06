import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  applyPitcherWorkloads,
  configureRandom,
  generateSchedule,
  initSettledTeams,
  initTeams,
  isPitcherSelectable,
  pitcherAvailability,
  prepareTeamPitchersForGame,
  projectedFatigue,
  recoverPitcherForGame,
  resetRandom,
  resolveClosers,
  manageActiveRosters,
  simulateGame,
  strategicPitcherPlan,
  teamStrategyFor,
  type AccumulatedStats,
  type AtBatLogEntry,
  type PitcherStats,
  type TeamKey,
} from '../src/engine';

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

test('pitcher workload accumulates after appearances and recovers across calendar days', () => {
  const team = initTeams().giants;
  const reliever = team.pitchers.find((pitcher) => pitcher.role === 'リリーフ');
  assert.ok(reliever);
  const prepared = prepareTeamPitchersForGame(team, '2026-04-01');
  const entry: AtBatLogEntry = {
    inning: 7,
    isBot: false,
    batter: '打者',
    batterId: 'batter',
    bSide: 'tigers',
    pitcher: reliever.name,
    pitcherId: reliever.id,
    pSide: 'giants',
    result: 'K',
    pc: 16,
    rbi: 0,
    desc: '三振',
    snap: { home: 0, away: 0 },
  };
  const afterAppearance = applyPitcherWorkloads(prepared, [entry], '2026-04-01');
  const used = afterAppearance.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(used);
  assert.ok((used.fatigue ?? 0) >= 35);
  assert.equal(used.lastPitchedOn, '2026-04-01');
  assert.equal(used.consecutivePitchingGames, 1);

  const nextDay = prepareTeamPitchersForGame(afterAppearance, '2026-04-02');
  const partiallyRecovered = nextDay.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(partiallyRecovered);
  assert.ok((partiallyRecovered.fatigue ?? 0) < (used.fatigue ?? 0));
  assert.ok((partiallyRecovered.fatigue ?? 0) > 0);

  const afterRest = prepareTeamPitchersForGame(nextDay, '2026-04-05');
  const recovered = afterRest.pitchers.find((pitcher) => pitcher.id === reliever.id);
  assert.ok(recovered);
  assert.equal(recovered.fatigue, 0);
  assert.equal(recovered.consecutivePitchingGames, 0);
});

interface UsageSeason {
  reliefLeader: number;
  reliefInningsLeader: number;
  reliefSeventyPlus: number;
  strikeoutLeader: number;
  twoHundredStrikeouts: number;
  eraBelowTwo: number;
  closerBridges: number;
  meanSecondSlot: number;
}

/** One settled-league season played game by game, as the tails below measure it. */
function usageSeason(seed: number): UsageSeason {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    // The settled league every new world opens with.
    const teams = initSettledTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(
      Object.keys(teams).map((teamKey) => [teamKey, 0]),
    ) as Record<TeamKey, number>;
    let accumulated: AccumulatedStats = {};
    const rosterReviews = new Map<TeamKey, string>();
    // Games each arm spent in the first and second closer slot, and how often a closer who
    // left a close game late was followed by a middle reliever and then a closer again.
    const closerSlotGames = new Map<string, [number, number]>();
    let closerBridges = 0;
    for (const game of schedule) {
      manageActiveRosters(teams, [game.homeKey, game.awayKey], game.date, rosterReviews);
      // The closer slots this game plays with (the same plan simulateGame draws up).
      const slotIds = new Map<TeamKey, Set<string>>();
      for (const teamKey of [game.homeKey, game.awayKey]) {
        const team = prepareTeamPitchersForGame(teams[teamKey], game.date);
        const closers = resolveClosers(
          team,
          strategicPitcherPlan(team, teamStrategyFor(teamKey), accumulated).closerPriority,
        );
        closers.forEach((pitcher, slot) => {
          const games = closerSlotGames.get(pitcher.id) ?? [0, 0];
          games[slot] = (games[slot] ?? 0) + 1;
          closerSlotGames.set(pitcher.id, games);
        });
        slotIds.set(teamKey, new Set(closers.map((pitcher) => pitcher.id)));
      }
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
      accumulated = accumulateStatsAll(result, accumulated);
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
      for (const teamKey of [game.homeKey, game.awayKey]) {
        const changes = (result.managementLog ?? []).filter(
          (decision) => decision.type === 'pitchingChange' && decision.teamKey === teamKey,
        );
        const isCloser = (id: string) => slotIds.get(teamKey)?.has(id) ?? false;
        changes.forEach((change, index) => {
          const [next, after] = [changes[index + 1], changes[index + 2]];
          // A closer replaced from the ninth on (he often carries a tie into extra innings)
          // with a lead of three or fewer or a tie still to protect. A save situation that
          // only arises later in the inning may still call the closer in.
          if (
            next &&
            after &&
            next.inning >= 9 &&
            next.scoreDifference >= 0 &&
            next.scoreDifference <= 3 &&
            next.inning === after.inning &&
            isCloser(change.playerId) &&
            !isCloser(next.playerId) &&
            isCloser(after.playerId)
          )
            closerBridges += 1;
        });
      }
    }

    const pitching = Object.values(accumulated).filter(
      (line): line is PitcherStats => line.type === 'pit',
    );
    const relief = pitching.filter((line) => line.gs <= 2);
    const qualified = pitching.filter((line) => line.ip3 >= 143 * 3);
    // Only the day's closer is held back for the ninth, so the arm in the second slot works
    // like one of the bullpen's best (NPB setup men pitch 50-60 games), not only on the
    // closer's days off.
    const secondSlotGames = Object.keys(teams).map((teamKey) => {
      const ids = teams[teamKey as TeamKey].pitchers.map((pitcher) => pitcher.id);
      const second = [...ids].sort(
        (first, other) =>
          (closerSlotGames.get(other)?.[1] ?? 0) - (closerSlotGames.get(first)?.[1] ?? 0),
      )[0];
      const line = second ? accumulated[second] : undefined;
      return line?.type === 'pit' ? line.g : 0;
    });
    return {
      reliefLeader: Math.max(...relief.map((line) => line.g)),
      reliefInningsLeader: Math.max(...relief.map((line) => line.ip3 / 3)),
      reliefSeventyPlus: relief.filter((line) => line.g >= 70).length,
      strikeoutLeader: Math.max(...pitching.map((line) => line.k)),
      twoHundredStrikeouts: pitching.filter((line) => line.k >= 200).length,
      eraBelowTwo: qualified.filter((line) => (line.er * 27) / line.ip3 < 2).length,
      closerBridges,
      meanSecondSlot:
        secondSlotGames.reduce((total, games) => total + games, 0) / secondSlotGames.length,
    };
  } finally {
    resetRandom();
  }
}

const median = (values: readonly number[]): number =>
  [...values].sort((first, second) => first - second)[Math.floor(values.length / 2)]!;

test('a fixed full season keeps pitcher usage and performance tails in diagnostic ranges', () => {
  // Five seasons, judged by the median: a single season's leader is one draw from a wide
  // tail, so one seed can land outside a range the league as a whole sits well inside.
  // 7b: three seasons before. The money rules change the twenty winters each settled world
  // is built from, and two of these three worlds drew relief innings leaders of 103 and 97;
  // across 180 seasons of the long runs the leader averaged 86.7 innings (87.6 before 7b)
  // and reached 95 in 14% of seasons (21% before), so the median of three is near a coin
  // flip on the fixed worlds while the league's own range did not move.
  const seasons = [20260724, 20260725, 20260726, 20260727, 20260728].map(usageSeason);
  const mid = (key: keyof UsageSeason) => median(seasons.map((season) => season[key]));

  // Ranges from recent NPB seasons: relief appearance leaders run from the low 60s to
  // 80+, a few relievers reach 70 in some years, and qualified sub-2.00 ERAs range from
  // one pitcher in a hitters' year to about ten.
  assert.ok(
    mid('reliefLeader') >= 50 && mid('reliefLeader') <= 80,
    `relief leader ${mid('reliefLeader')}`,
  );
  assert.ok(mid('reliefInningsLeader') < 95, `relief innings leader ${mid('reliefInningsLeader')}`);
  assert.ok(mid('reliefSeventyPlus') <= 4);
  assert.ok(mid('strikeoutLeader') >= 150 && mid('strikeoutLeader') <= 240);
  assert.ok(mid('twoHundredStrikeouts') <= 2);
  assert.ok(
    mid('eraBelowTwo') >= 1 && mid('eraBelowTwo') <= 12,
    `sub-2.00 ERAs ${mid('eraBelowTwo')}`,
  );

  for (const season of seasons) {
    // A closer who runs out of pitches hands over to the second closer directly, never
    // through a middle reliever brought in for a batter or two.
    assert.equal(season.closerBridges, 0, 'closer -> middle reliever -> closer in one inning');
    assert.ok(
      season.meanSecondSlot >= 40,
      `second closer slot averages ${season.meanSecondSlot} games`,
    );
  }
});

test('projected fatigue and availability follow the recovery the game applies', () => {
  const team = initTeams().giants;
  const reliever = team.pitchers.find((pitcher) => pitcher.role === 'リリーフ')!;
  const starter = team.pitchers.find((pitcher) => pitcher.role === '先発')!;
  // No 鉄人: plain 16-a-day recovery.
  const plain = { ...reliever, specials: [], specialLevels: {} };
  const tired = {
    ...plain,
    fatigue: 90,
    fatigueUpdatedOn: '2026-05-01',
    lastPitchedOn: '2026-05-01',
    consecutivePitchingGames: 1,
  };
  assert.equal(projectedFatigue(tired, '2026-05-03'), 58);
  for (const player of [tired, { ...starter, fatigue: 77, fatigueUpdatedOn: '2026-04-28' }])
    for (const date of ['2026-05-01', '2026-05-02', '2026-05-04', '2026-05-09'])
      assert.equal(
        projectedFatigue(player, date),
        Math.round(recoverPitcherForGame(player, date).fatigue ?? 0),
      );

  assert.equal(pitcherAvailability(tired, '2026-05-02').status, 'rest');
  assert.equal(pitcherAvailability(tired, '2026-05-02').reason, 'fatigue');
  assert.equal(pitcherAvailability(tired, '2026-05-03').status, 'tired');
  assert.equal(pitcherAvailability(tired, '2026-05-06').status, 'ready');
  // Pitched the last two days: the third day is a rest day for a reliever.
  const streak = {
    ...plain,
    fatigue: 30,
    fatigueUpdatedOn: '2026-05-02',
    lastPitchedOn: '2026-05-02',
    consecutivePitchingGames: 2,
  };
  assert.deepEqual(pitcherAvailability(streak, '2026-05-03'), {
    status: 'rest',
    fatigue: 14,
    consecutive: 2,
    reason: 'streak',
  });
  assert.equal(pitcherAvailability(streak, '2026-05-04').status, 'ready');
  assert.equal(pitcherAvailability({ ...plain, injuryDays: 3 }, '2026-05-03').reason, 'injury');
  // Selection agrees: what reads as rest is what the game will not pick.
  for (const player of [tired, streak])
    for (const date of ['2026-05-02', '2026-05-03', '2026-05-04'])
      assert.equal(
        pitcherAvailability(player, date).status === 'rest',
        !isPitcherSelectable(recoverPitcherForGame(player, date)),
      );
});
