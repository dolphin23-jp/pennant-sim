import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  postseasonResults,
  recommendedLineup,
  resetRandom,
  seasonExpectation,
  seasonResultLabel,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import { clubMoves, summarizeAutoYear } from '../src/state/autoAdvanceReport';
import {
  applyPostseasonStep,
  clubPostseasonGames,
  clubSeriesId,
  currentPostseason,
  hidePostseasonGame,
  nextClubGame,
  openPostseason,
  postseasonBoxScore,
  recordedBoxScore,
} from '../src/state/postseasonFlow';
import { ownPostseasonProgress } from '../src/state/postseasonView';
import {
  AUTO_ADVANCE_PHASES,
  advanceOneYear,
  advanceYearPhase,
  applySkip,
  autoSeasonDone,
  finishAutoSeason,
  initialState,
  playAutoSeasonMonth,
  startAutoSeason,
  type RuntimeState,
} from '../src/state/runtime';
import { seasonEndAction, seasonEndSummary } from '../src/state/seasonEnd';
import { resumeSeasonScreen } from '../src/state/seasonProgress';
import {
  loadGameFromSlot,
  migrateSaveData,
  RATINGS_REVISION,
  saveGameToSlot,
  type GameSaveData,
  type StorageBackend,
} from '../src/state/storage';
import type { NarrativeEvent } from '../src/narrative/types';
import { endSummary } from '../src/components/live/liveEndSummary';
import { lineupsFor, seasonBeforeGame } from '../src/components/live/liveLineups';
import { buildLiveGame } from '../src/components/live/liveTimeline';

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

/** A finished 2026 season (the home club always wins), seen from `playerTeam`. */
function seasonOver(playerTeam: TeamKey | null = null): RuntimeState {
  const teams = initTeams();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: game.homeKey < game.awayKey ? 4 : 2,
    as: 3,
  }));
  const standings = calcStandings(schedule);
  // Without a club given, the user is the Central League's second place (First Stage).
  const team =
    playerTeam ??
    (Object.keys(standings) as TeamKey[]).find(
      (key) =>
        ['giants', 'tigers', 'carp', 'dragons', 'baystars', 'swallows'].includes(key) &&
        standings[key].rank === 2,
    )!;
  return {
    ...initialState,
    worldId: 'season-flow-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: team,
    viewTeam: team,
    lineup: recommendedLineup(teams[team]),
    season: { year: 2026, schedule },
    standings,
    manager: {
      trust: 60,
      expectation: seasonExpectation(teams, team, 2026),
      history: [],
    },
  };
}

const step = (state: RuntimeState, mode: Parameters<typeof applyPostseasonStep>[1]) =>
  applyPostseasonStep(state, mode);

/** What a finished postseason left behind, for comparing two ways of playing it. */
const outcome = (state: RuntimeState) => ({
  postseason: state.postseason,
  teams: state.teams,
  championHistory: state.championHistory,
  honorHistory: state.honorHistory,
  manager: state.manager,
  lineup: state.lineup,
});

test('one game at a time and the rest at once reach the same October', () => {
  const whole = withSeed(20261201, () => step(openPostseason(seasonOver()), 'all'));
  const byGame = withSeed(20261201, () => {
    let state = openPostseason(seasonOver());
    const team = state.playerTeam!;
    let guard = 0;
    while (clubSeriesId(currentPostseason(state), team) && guard < 30) {
      const before = clubPostseasonGames(currentPostseason(state), team).length;
      state = step(state, 'nextGame');
      // Each press plays exactly one of the user's games (and whatever else that day has).
      assert.equal(clubPostseasonGames(state.postseason!, team).length, before + 1);
      // Its play-by-play is kept for the live viewer.
      const latest = clubPostseasonGames(state.postseason!, team).at(-1)!;
      assert.ok(state.recentPlayLogs[latest.id], 'the game can be watched');
      assert.ok(postseasonBoxScore(state.postseason, latest.id), 'its box score opens');
      guard += 1;
    }
    return step(state, 'all');
  });
  assert.ok(postseasonResults(whole.postseason!), 'the postseason is over');
  assert.deepEqual(outcome(byGame), outcome(whole));
  assert.equal(whole.championHistory.filter((record) => record.year === 2026).length, 1);
  // Playing on after the end changes nothing.
  const again = step(whole, 'all');
  assert.deepEqual(outcome(again), outcome(whole));
});

test('stepping a series, a day and the rest mixes into the same results', () => {
  const whole = withSeed(20261202, () => step(openPostseason(seasonOver()), 'all'));
  const mixed = withSeed(20261202, () => {
    let state = openPostseason(seasonOver());
    state = step(state, 'nextGame');
    state = step(state, 'series');
    state = step(state, 'day');
    return step(state, 'all');
  });
  assert.deepEqual(outcome(mixed), outcome(whole));
});

/** A storage backend in memory, as the browser's would be. */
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

function saveOf(state: RuntimeState): GameSaveData {
  // As the game writes it (snapshotFromState): its players already have this build's ratings.
  const migrated = migrateSaveData({
    ...state,
    postseason: state.postseason ?? undefined,
    ratingsRevision: RATINGS_REVISION,
  });
  assert.ok(migrated);
  return migrated;
}

test('a partly played postseason survives a save and resumes without replaying', async () => {
  const backend = memoryBackend();
  const whole = withSeed(20261203, () => step(openPostseason(seasonOver()), 'all'));
  configureRandom(mulberry32(20261203), () => Date.UTC(2026, 0, 1));
  try {
    let state = openPostseason(seasonOver());
    state = step(step(state, 'nextGame'), 'nextGame');
    const played = state.postseason!;
    assert.equal(await saveGameToSlot(saveOf(state), 1, backend), true);
    const loaded = (await loadGameFromSlot(1, backend))!;
    assert.deepEqual(loaded.postseason, played, 'the bracket comes back as it was');
    assert.equal(resumeSeasonScreen(loaded), 'postseason');
    // Resume from what was loaded and play the rest: the games already seen stay, and the
    // rest come out exactly as without the reload.
    const resumed = step(
      { ...state, teams: loaded.teams, postseason: loaded.postseason ?? null },
      'all',
    );
    assert.deepEqual(resumed.postseason, whole.postseason);
    assert.deepEqual(resumed.championHistory, whole.championHistory);
  } finally {
    resetRandom();
  }
});

test('a save keeps the postseason only for its own year, and rejects a broken one', () => {
  const state = withSeed(20261204, () => step(openPostseason(seasonOver()), 'nextGame'));
  const save = saveOf(state);
  assert.ok(save.postseason);
  // Another year's bracket is dropped (a save made after the season moved on).
  assert.equal(
    migrateSaveData({ ...save, season: { ...save.season, year: 2027 } })?.postseason,
    undefined,
  );
  // A damaged bracket starts the postseason over instead of failing the load.
  const broken = JSON.parse(JSON.stringify(save)) as GameSaveData;
  (broken.postseason!.series.centralFirst as { first: string }).first = 'nobody';
  const loaded = migrateSaveData(broken);
  assert.ok(loaded);
  assert.equal(loaded.postseason, undefined);
  // Old saves (no bracket) load as before.
  const old = { ...save };
  delete old.postseason;
  assert.equal(migrateSaveData(old)?.postseason, undefined);
  assert.equal(resumeSeasonScreen(migrateSaveData(old)!), 'postseason');
});

test('resuming routes a finished season to the step in progress', () => {
  const base = saveOf(seasonOver());
  assert.equal(resumeSeasonScreen(base), 'postseason');
  const crowned = { ...base, championHistory: [{ year: 2026, champion: 'giants' as TeamKey }] };
  assert.equal(resumeSeasonScreen(crowned), 'offseason');
  // A finished bracket waits on its results until the winter begins.
  const withBracket = {
    ...crowned,
    postseason: currentPostseason({ ...seasonOver(), postseason: null }),
  };
  assert.equal(resumeSeasonScreen(withBracket), 'postseason');
  const wintering = {
    ...withBracket,
    offseason: { year: 2026 } as unknown as GameSaveData['offseason'],
  };
  assert.equal(resumeSeasonScreen(wintering), 'offseason');
  // An unfinished season always resumes on the season screen.
  const unfinished = {
    ...base,
    season: {
      ...base.season,
      schedule: base.season.schedule.map((game, index) =>
        index === base.season.schedule.length - 1 ? { ...game, played: false } : game,
      ),
    },
  };
  assert.equal(resumeSeasonScreen(unfinished), 'season');
});

test('the live viewer hides the game it replays, and what that game decided', () => {
  withSeed(20261205, () => {
    let state = openPostseason(seasonOver());
    const team = state.playerTeam!;
    state = step(state, 'series');
    const ps = state.postseason!;
    const own = clubPostseasonGames(ps, team);
    const last = own.at(-1)!;
    const hidden = hidePostseasonGame(ps, last.id);
    const seriesId = (Object.keys(ps.series) as (keyof typeof ps.series)[]).find((id) =>
      ps.series[id]!.games.some((game) => game.id === last.id),
    )!;
    assert.equal(hidden.series[seriesId]!.games.length, ps.series[seriesId]!.games.length - 1);
    assert.equal(hidden.series[seriesId]!.finished, false, 'the deciding game is not in yet');
    assert.equal(hidden.series[seriesId]!.winner, null);
    // Nothing else changes, and no game hides nothing.
    assert.deepEqual(hidePostseasonGame(ps, null), ps);
    assert.deepEqual(hidePostseasonGame(ps, 'regular:1'), ps);
  });
});

test('a postseason game in play is replayed with the box score the bracket keeps', () => {
  withSeed(20261207, () => {
    const state = step(openPostseason(seasonOver()), 'nextGame');
    const team = state.playerTeam!;
    const played = clubPostseasonGames(state.postseason!, team).at(-1)!;
    const log = state.recentPlayLogs[played.id]!;
    // Not filed with the season's games until the championship...
    assert.equal(state.gameBoxScores[played.id], undefined);
    // ...but 試合詳細 and the live viewer find it in the bracket.
    const box = recordedBoxScore(state, played.id);
    assert.ok(box, 'the box score is found');
    assert.equal(box, played.box);
    // The viewer's lineups then carry each batter's position, as in the season.
    const lineups = lineupsFor(log, box, seasonBeforeGame(state.leagueAccumulated, []));
    for (const batter of [...lineups.away.batters, ...lineups.home.batters])
      assert.ok(batter.position, `${batter.name} has a position`);
    // The end panel names the pitchers of record from it.
    const end = endSummary({
      game: buildLiveGame(log),
      box,
      summary: box,
      schedule: state.season.schedule,
      ownTeam: team,
    });
    const recorded = [
      box.decisions.winnerText && '勝',
      box.decisions.loserText && '敗',
      box.decisions.saveText && 'S',
    ].filter(Boolean);
    assert.deepEqual(
      end.decisions.map((decision) => decision.label),
      recorded,
    );
    assert.equal(end.record, null, 'no regular-season record line for an October game');
    // Once October is over the box scores are filed with the season's, and still found.
    const done = step(state, 'all');
    assert.ok(done.gameBoxScores[played.id]);
    assert.deepEqual(recordedBoxScore(done, played.id), done.gameBoxScores[played.id]);
    assert.equal(recordedBoxScore(done, 'postseason:none'), null);
  });
});

test('the next game, the fate line and the owner know which round the club went out in', () => {
  withSeed(20261206, () => {
    const start = openPostseason(seasonOver());
    const team = start.playerTeam!;
    const next = nextClubGame(start.postseason!, team)!;
    assert.equal(next.seriesId, 'centralFirst');
    assert.equal(next.game?.number, 1);
    assert.equal(ownPostseasonProgress(start.postseason!, team, 2, next.opponent).tone, 'waiting');
    const done = step(start, 'all');
    const evaluation = done.manager.history.find((season) => season.year === 2026)!;
    const ps = done.postseason!;
    const lostFirst = ps.series.centralFirst!.winner !== team;
    const wonAll = ps.series.japanSeries!.winner === team;
    const reachedJapan = [ps.series.japanSeries!.first, ps.series.japanSeries!.second].includes(
      team,
    );
    const expected = wonAll
      ? 'champion'
      : reachedJapan
        ? 'japanSeries'
        : lostFirst
          ? 'climaxFirst'
          : 'climaxFinal';
    assert.equal(evaluation.postseason, expected);
    assert.match(seasonResultLabel(evaluation), /^2位・/);
  });
});

test('every skip finishes the season once the user has no games left', () => {
  withSeed(20261207, () => {
    const start = seasonOver();
    const team = start.playerTeam!;
    // Reopen the last few days: some of them the user's, some only other clubs'.
    const schedule = start.season.schedule;
    const lastOwn = [...schedule]
      .reverse()
      .find((game) => game.homeKey === team || game.awayKey === team)!;
    const reopened: ScheduleGame[] = schedule.map((game) =>
      game.date >= lastOwn.date && game.id !== lastOwn.id
        ? { ...game, played: false, hs: null, as: null }
        : game,
    );
    // Make sure other clubs have games after the user's last one.
    const extra = schedule.find((game) => game.homeKey !== team && game.awayKey !== team)!;
    const makeup: ScheduleGame = {
      ...extra,
      id: `${extra.id}-makeup`,
      date: `${lastOwn.date.slice(0, 8)}${String(Number(lastOwn.date.slice(8)) + 1).padStart(2, '0')}`,
      played: false,
      hs: null,
      as: null,
    };
    const state: RuntimeState = {
      ...start,
      season: { ...start.season, schedule: [...reopened, makeup] },
      standings: calcStandings(reopened),
    };
    assert.equal(seasonEndAction(state)?.kind, 'finishLeague');
    for (const mode of ['week', 'month', 'season', 'next'] as const) {
      const after = applySkip(state, mode);
      assert.ok(
        after.season.schedule.every((game) => game.played),
        `${mode} plays every remaining game`,
      );
      // The season ends on the season screen; October opens from there.
      assert.equal(after.screen, 'season');
      assert.equal(seasonEndAction(after)?.kind, 'postseason');
      assert.equal(seasonEndSummary(after)?.team, team);
    }
  });
});

test('the season-end card reads the final place, the goal and the verdict', () => {
  const state = seasonOver();
  const summary = seasonEndSummary(state)!;
  assert.equal(summary.rank, 2);
  assert.equal(summary.place, '2位');
  assert.equal(summary.climax, true);
  assert.equal(summary.evaluation, null);
  assert.ok(summary.goal);
  assert.equal(seasonEndAction(state)?.kind, 'postseason');
  assert.equal(seasonEndAction(openPostseason(state))?.kind, 'postseason');
  const crowned = { ...state, championHistory: [{ year: 2026, champion: 'hawks' as TeamKey }] };
  assert.deepEqual(seasonEndAction(crowned), { kind: 'offseason', label: 'オフシーズンへ' });
});

test('a season played a month at a time is the same season as one whole skip', () => {
  const fresh = () => {
    const state = seasonOver('carp');
    // The whole season still to play, rainouts and their makeup games included.
    const schedule = generateSchedule(2026).map((game) => ({
      ...game,
      played: false,
      hs: null,
      as: null,
    }));
    return { ...state, season: { ...state.season, schedule }, standings: calcStandings(schedule) };
  };
  const whole = withSeed(20261209, () => applySkip(fresh(), 'season', true));
  const parts = withSeed(20261209, () => {
    let run = startAutoSeason(fresh());
    let months = 0;
    while (!autoSeasonDone(run)) {
      run = playAutoSeasonMonth(run);
      months += 1;
    }
    assert.ok(months >= 5, `played in ${months} parts`);
    return finishAutoSeason(run);
  });
  const strip = (state: RuntimeState) => ({ ...state, autosaveSeq: 0 });
  assert.ok(whole.season.schedule.every((game) => game.played));
  // The season crosses the All-Star break: both ways play the game once, the same game.
  assert.equal(whole.allStarHistory.length, 1);
  assert.equal(parts.allStarHistory.length, 1);
  assert.deepEqual(strip(parts), strip(whole));
});

test('a year in three parts is the same year as advanceOneYear', () => {
  const start = () => {
    const state = seasonOver('giants');
    // Hand over from mid-season: reopen the last month.
    const schedule = state.season.schedule.map((game) =>
      game.date >= '2026-09-15' ? { ...game, played: false, hs: null, as: null } : game,
    );
    return { ...state, season: { ...state.season, schedule }, standings: calcStandings(schedule) };
  };
  const whole = withSeed(20261208, () => advanceOneYear(start()));
  let afterPostseason: RuntimeState | null = null;
  const parts = withSeed(20261208, () =>
    AUTO_ADVANCE_PHASES.reduce((state, phase) => {
      const next = advanceYearPhase(state, phase);
      if (phase === 'postseason') afterPostseason = next;
      return next;
    }, start()),
  );
  const strip = (state: RuntimeState) => ({ ...state, autosaveSeq: 0 });
  assert.deepEqual(strip(parts), strip(whole));
  assert.equal(whole.season.year, 2027);
  assert.equal(whole.postseason, null, 'the year closed its postseason');

  // The report's line for the year: place, record, October, the owner, and the winter.
  const summary = summarizeAutoYear(afterPostseason!, parts, 2026)!;
  const final = afterPostseason!.standings.giants;
  assert.equal(summary.rank, final.rank);
  assert.deepEqual(summary.record, { w: final.w, l: final.l, d: final.d });
  assert.equal(summary.leagueOrder.length, 6);
  assert.equal(summary.leagueOrder[(final.rank ?? 1) - 1], 'giants');
  const evaluation = parts.manager.history.find((season) => season.year === 2026)!;
  assert.equal(summary.result, seasonResultLabel(evaluation));
  assert.equal(summary.grade?.grade, evaluation.grade);
  assert.equal(
    summary.champion,
    parts.championHistory.find((record) => record.year === 2026)?.champion,
  );
  assert.equal(summary.japanSeries, summary.champion === 'giants');
  // Retirements are the club's own, from the winter's ledger.
  const retired = (parts.narrativeEvents['2026'] ?? []).filter(
    (event) =>
      event.type === 'transaction' &&
      event.transactionKind === 'retirement' &&
      event.fromTeamKey === 'giants',
  );
  assert.equal(
    summary.moves.find((move) => move.label === '引退')?.names.length ?? 0,
    retired.length,
  );
});

test('a winter of moves reads as one line per kind for the club', () => {
  const event = (fields: Partial<NarrativeEvent> & { type: string }) =>
    ({
      id: Math.random().toString(36),
      year: 2026,
      date: '2026年オフ',
      ...fields,
    }) as NarrativeEvent;
  const events: NarrativeEvent[] = [
    event({
      type: 'transaction',
      transactionKind: 'faSigning',
      playerId: 'a',
      playerName: '甲',
      fromTeamKey: 'hawks',
      toTeamKey: 'tigers',
    } as never),
    event({
      type: 'transaction',
      transactionKind: 'faSigning',
      playerId: 'b',
      playerName: '乙',
      fromTeamKey: 'tigers',
      toTeamKey: 'giants',
    } as never),
    event({
      type: 'transaction',
      transactionKind: 'faSigning',
      playerId: 'c',
      playerName: '丙',
      fromTeamKey: 'tigers',
      toTeamKey: 'tigers',
    } as never),
    event({
      type: 'transaction',
      transactionKind: 'retirement',
      playerId: 'd',
      playerName: '丁',
      fromTeamKey: 'tigers',
      ageAtExit: 39,
    } as never),
    event({
      type: 'transaction',
      transactionKind: 'retirement',
      playerId: 'e',
      playerName: '戊',
      fromTeamKey: 'carp',
    } as never),
    event({ type: 'draft', teamKey: 'tigers', playerId: 'f', playerName: '己', round: 1 } as never),
    event({ type: 'draft', teamKey: 'tigers', playerId: 'g', playerName: '庚', round: 2 } as never),
    event({
      type: 'transaction',
      transactionKind: 'foreignSigning',
      playerId: 'h',
      playerName: 'ハント',
      toTeamKey: 'tigers',
      fromTeamKey: null,
    } as never),
  ];
  assert.deepEqual(clubMoves(events, 'tigers'), [
    { label: 'FA加入', names: ['甲（ソフトバンクから）'] },
    { label: 'FA流出', names: ['乙（巨人へ）'] },
    { label: '新外国人', names: ['ハント'] },
    { label: 'ドラフト1位', names: ['己'] },
    { label: '引退', names: ['丁（39歳）'] },
  ]);
});
