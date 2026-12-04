// The 「全試合」 and 「1か月」 buttons play their skip in parts (a month or a week each), so
// the screen can show how far it has got. The parts together are the one skip: the same
// games, stats, rosters, carried lineup, All-Star game, checkpoints and news.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initAllClubFacilities,
  initTeams,
  recommendedLineup,
  resetRandom,
} from '../src/engine';
import {
  applySkip,
  finishSkipRun,
  initialState,
  playSkipPart,
  skipRunDone,
  skipRunStillApplies,
  startSkipRun,
  type RuntimeState,
} from '../src/state/runtime';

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

/** A manual skip's inputs, all set: the saved lineup, 作戦方針 and a staff plan. */
function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026);
  const starters = teams.giants.pitchers.filter((pitcher) => pitcher.activeRoster !== false);
  return {
    ...initialState,
    worldId: 'skip-parts-world',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: recommendedLineup(teams.giants),
    tactics: {
      steal: 'aggressive',
      bunt: 'rarely',
      bullpen: 'early',
      closer: 'saveOnly',
      bench: 'standard',
    },
    pitcherPlan: {
      rotationOrder: starters.slice(0, 6).map((pitcher) => pitcher.id),
      closerPriority: starters.slice(-2).map((pitcher) => pitcher.id),
    },
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    clubFacilities: initAllClubFacilities(teams),
  };
}

const strip = (state: RuntimeState) => ({ ...state, autosaveSeq: 0 });

function inParts(start: RuntimeState, mode: 'month' | 'season'): [RuntimeState, number] {
  let run = startSkipRun(start, mode);
  let parts = 0;
  while (!skipRunDone(run)) {
    run = playSkipPart(run);
    parts += 1;
  }
  assert.ok(skipRunStillApplies(start, run));
  return [finishSkipRun(run), parts];
}

test('「全試合」 played a month at a time is the one whole-season skip', () => {
  const start = withSeed(4101, openingState);
  const whole = withSeed(4102, () => applySkip(start, 'season'));
  const [parts, count] = withSeed(4102, () => inParts(start, 'season'));
  assert.ok(count >= 5, `played in ${count} parts`);
  assert.ok(whole.season.schedule.every((game) => game.played));
  assert.equal(whole.allStarHistory.length, 1);
  assert.deepEqual(strip(parts), strip(whole));
});

test('「1か月」 played a week at a time is the one month skip', () => {
  const start = withSeed(4201, openingState);
  const whole = withSeed(4202, () => applySkip(start, 'month'));
  const [parts, count] = withSeed(4202, () => inParts(start, 'month'));
  assert.equal(count, 5);
  assert.deepEqual(strip(parts), strip(whole));
  // And the next month from there, the same again.
  const nextWhole = withSeed(4203, () => applySkip(whole, 'month'));
  const [nextParts] = withSeed(4203, () => inParts(whole, 'month'));
  assert.deepEqual(strip(nextParts), strip(nextWhole));
});

test('a month skip with fewer than a month of games left plays out the season, in parts too', () => {
  const opening = withSeed(4301, openingState);
  // All but the last few (12 or fewer, more than 5) of the user's games played.
  const late = withSeed(4302, () => {
    let state = opening;
    const left = (current: RuntimeState) =>
      current.season.schedule.filter(
        (game) => !game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'),
      ).length;
    while (left(state) > 37) state = applySkip(state, 'month');
    while (left(state) > 12) state = applySkip(state, 'week');
    assert.ok(left(state) > 5, `${left(state)} left`);
    return state;
  });
  const whole = withSeed(4303, () => applySkip(late, 'month'));
  const [parts, count] = withSeed(4303, () => inParts(late, 'month'));
  assert.ok(count >= 2, `played in ${count} parts`);
  assert.ok(whole.season.schedule.every((game) => game.played));
  assert.deepEqual(strip(parts), strip(whole));
  // Nothing of the user's left but the league not done: the month skip still finishes it.
  const run = startSkipRun(whole, 'month');
  assert.equal(skipRunDone(run), true);
});

test('a run stops applying once its inputs change', () => {
  const start = withSeed(4401, openingState);
  const run = withSeed(4402, () => playSkipPart(startSkipRun(start, 'month')));
  assert.ok(skipRunStillApplies(start, run));
  assert.equal(skipRunStillApplies({ ...start, lineup: [...start.lineup] }, run), false);
  assert.equal(skipRunStillApplies({ ...start, tactics: { ...start.tactics } }, run), false);
  assert.equal(skipRunStillApplies({ ...start, teams: { ...start.teams! } }, run), false);
  // おまかせ hands the lineup to the AI: a lineup change does not matter to it.
  const auto = withSeed(4402, () => playSkipPart(startSkipRun(start, 'season', true)));
  assert.ok(skipRunStillApplies({ ...start, lineup: [...start.lineup] }, auto));
});
