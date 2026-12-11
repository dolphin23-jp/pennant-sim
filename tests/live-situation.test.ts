import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  buildGameBoxScore,
  buildPlayLog,
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  simulateGame,
} from '../src/engine';
import type {
  AccumulatedStats,
  AtBatResult,
  BatterStats,
  GameBoxScore,
  GamePlayLog,
  PitcherStats,
  PlayLogPlay,
  ScheduleGame,
  TeamKey,
} from '../src/engine';
import {
  decisionFromText,
  endSummary,
  matchupText,
  outcomeFor,
  recordAfterGame,
  topPerformers,
} from '../src/components/live/liveEndSummary';
import {
  lineupsFor,
  pitchingLine,
  readSkipLineups,
  seasonBeforeGame,
  storeSkipLineups,
} from '../src/components/live/liveLineups';
import {
  basesLabel,
  boardAt,
  featAtEnd,
  noHitCaption,
  noHitStage,
  noHitWatch,
  pitchCountAt,
} from '../src/components/live/liveScoreboard';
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

/** The opening games of a season, each with its play log, box score and the league's
 * season totals before it; `totals` is the season after the last of them. */
function playedSeason(count: number, seed: number) {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >;
    let totals: AccumulatedStats = {};
    const games = schedule.slice(0, count).map((game) => {
      // accumulateStatsAll adds to the stat objects it is given: keep a copy as it was.
      const before = structuredClone(totals);
      const result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        null,
        null,
        rotations[game.homeKey],
        rotations[game.awayKey],
        totals,
        null,
        null,
        game.date,
      );
      totals = accumulateStatsAll(result, totals);
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
      return {
        log: buildPlayLog(game.id, game.date, result),
        box: buildGameBoxScore(result, game.id, game.date, 2026, before),
        before,
      };
    });
    return { games, totals };
  } finally {
    resetRandom();
  }
}

const season = playedSeason(30, 17);

// ---- A hand-made game for the situations a simulated sample may not reach ---------------

type PlaySpec = [AtBatResult, number?];

/** A game where each half is a list of results; runs are the second element. Outs, bases
 * and scores follow from the results, the way the viewer reads an old log. */
function handLog(
  halves: Array<{ inning: number; isBot: boolean; plays: PlaySpec[]; pitcher?: string }>,
) {
  let away = 0;
  let home = 0;
  return {
    gameId: 'hand-1',
    date: '2026-05-01',
    awayKey: 'giants',
    homeKey: 'tigers',
    halves: halves.map((half) => ({
      inning: half.inning,
      isBot: half.isBot,
      battingTeam: half.isBot ? 'tigers' : 'giants',
      runs: half.plays.reduce((sum, [, runs]) => sum + (runs ?? 0), 0),
      events: half.plays.map(([result, runs = 0], index) => {
        if (half.isBot) home += runs;
        else away += runs;
        const side = half.isBot ? 'h' : 'a';
        const play: PlayLogPlay = {
          batter: `${side}打者${index + 1}`,
          batterId: `${side}${(index % 9) + 1}`,
          pitcher: half.pitcher ?? (half.isBot ? '先発A' : '先発H'),
          pitcherId: half.pitcher ?? (half.isBot ? 'pA' : 'pH'),
          result,
          desc: result === 'E' ? '遊撃手の失策で出塁' : result,
          rbi: runs,
          pc: 3,
          away,
          home,
        };
        return { play };
      }),
    })),
  } satisfies GamePlayLog;
}

const threeUp = (): PlaySpec[] => [['K'], ['GO'], ['FO']];

// ---- Scoreboard: R/H/E, bases, outs, pitch count ---------------------------------------

test('the board at the last out has the box score runs, hits and errors', () => {
  for (const { log, box } of season.games) {
    const live = buildLiveGame(log);
    const board = boardAt(live, live.frames.length - 1, true);
    assert.deepEqual(board.runs, { away: box.awayScore, home: box.homeScore });
    assert.deepEqual(board.hits, { away: box.awayHits, home: box.homeHits }, log.gameId);
    assert.deepEqual(board.errors, { away: box.awayErrors, home: box.homeErrors }, log.gameId);
    assert.equal(board.innings, live.innings);
  }
});

test('during a plate appearance the board shows the state before its play', () => {
  const live = buildLiveGame(season.games[0]!.log);
  for (const [index, frame] of live.frames.entries()) {
    const during = boardAt(live, index, false);
    const after = boardAt(live, index, true);
    assert.deepEqual(during.bases, frame.basesBefore);
    assert.equal(during.outs, frame.outsBefore);
    assert.deepEqual(after.bases, frame.bases);
    assert.equal(after.outs, frame.outs);
    const previous = live.frames[index - 1];
    assert.deepEqual(during.hits, previous?.hits ?? { away: 0, home: 0 });
    assert.deepEqual(during.runs, { away: previous?.away ?? 0, home: previous?.home ?? 0 });
    // The new half's lamp is lit at 0 before its first play.
    const side = frame.isBot ? 'home' : 'away';
    assert.notEqual(during.line[side][frame.inning - 1], null);
  }
  const before = boardAt(live, -1, false);
  assert.deepEqual(before.bases, [false, false, false]);
  assert.equal(before.outs, 0);
  assert.ok(before.line.away.every((runs) => runs === null));
});

test('each pitcher’s count adds up to his box score pitches', () => {
  for (const { log, box } of season.games) {
    const live = buildLiveGame(log);
    const last = new Map<string, number | null>();
    for (const frame of live.frames) {
      const id = frame.pitcherId!;
      const during = pitchCountAt(frame, 1, false);
      const after = pitchCountAt(frame, 0, true);
      assert.ok(after !== null && during !== null);
      if (frame.result !== 'SB' && frame.result !== 'CS') {
        assert.equal(during, frame.pitcherPitchesBefore! + 1);
        assert.equal(after, frame.pitcherPitchesBefore! + frame.pitches);
      } else assert.equal(after, frame.pitcherPitchesBefore);
      last.set(id, after);
    }
    for (const line of box.pitcherLines)
      assert.equal(last.get(line.playerId), line.pitches, `${log.gameId} ${line.name}`);
  }
});

test('old play logs without pitch counts or bases still give a board', () => {
  const { log } = season.games[3]!;
  const stripped: GamePlayLog = {
    ...log,
    halves: log.halves.map((half) => ({
      ...half,
      events: half.events.map((event) => {
        if (!('play' in event)) return event;
        const { pc, basesBefore, basesAfter, outsBefore, pitcherId, ...play } = event.play;
        void [pc, basesBefore, basesAfter, outsBefore, pitcherId];
        return { play };
      }),
    })),
  };
  const live = buildLiveGame(stripped);
  for (const [index, frame] of live.frames.entries()) {
    assert.equal(pitchCountAt(frame, 1, false), null);
    const board = boardAt(live, index, true);
    assert.equal(board.bases.length, 3);
    if (frame.result === 'HR') assert.deepEqual(board.bases, [false, false, false]);
    if (frame.result === 'BB' && !frame.basesBefore[0]) assert.equal(board.bases[0], true);
  }
  // Hits do not depend on the newer fields.
  const full = buildLiveGame(log);
  assert.deepEqual(live.frames.at(-1)!.hits, full.frames.at(-1)!.hits);
});

test('extra innings get their column only once they are reached', () => {
  const halves = [];
  for (let inning = 1; inning <= 10; inning += 1) {
    halves.push({
      inning,
      isBot: false,
      plays: inning === 10 ? [['HR', 1], ...threeUp()] : threeUp(),
    });
    halves.push({ inning, isBot: true, plays: threeUp() });
  }
  const live = buildLiveGame(handLog(halves as never));
  assert.equal(live.innings, 10);
  assert.equal(boardAt(live, -1, false).innings, 9);
  const ninth = live.frames.findIndex((frame) => frame.inning === 9);
  assert.equal(boardAt(live, ninth, true).innings, 9);
  assert.equal(boardAt(live, ninth, true).line.away.length, 9);
  const tenth = live.frames.findIndex((frame) => frame.inning === 10);
  assert.equal(boardAt(live, tenth, false).innings, 10);
  assert.equal(boardAt(live, tenth, false).line.away[9], 0);
  assert.equal(boardAt(live, live.frames.length - 1, true).line.away[9], 1);
});

test('the diamond reads its runners in Japanese', () => {
  assert.equal(basesLabel([false, false, false]), '走者なし');
  assert.equal(basesLabel([true, false, false]), '走者 一塁');
  assert.equal(basesLabel([false, true, false]), '走者 二塁');
  assert.equal(basesLabel([true, false, true]), '走者 一・三塁');
  assert.equal(basesLabel([true, true, true]), '満塁');
});

// ---- No-hitter watch ----------------------------------------------------------------------

function noHitGame(home: (inning: number) => PlaySpec[], innings = 9) {
  const halves = [];
  for (let inning = 1; inning <= innings; inning += 1) {
    halves.push({
      inning,
      isBot: false,
      plays: inning === 1 ? [['HR', 1], ...threeUp()] : threeUp(),
    });
    halves.push({ inning, isBot: true, plays: home(inning) });
  }
  return buildLiveGame(handLog(halves as never));
}

test('a hitless side gets the no-hitter caption from the 7th inning, from the plays so far', () => {
  const live = noHitGame(() => threeUp());
  for (const [index, frame] of live.frames.entries()) {
    const watch = noHitWatch(live, index, false);
    if (!frame.isBot || frame.inning < 7) {
      assert.equal(watch, null, `${frame.inning}${frame.isBot ? '裏' : '表'}`);
      continue;
    }
    assert.ok(watch);
    assert.equal(watch.fielding, 'giants');
    assert.equal(watch.perfect, true);
    assert.equal(watch.pitcher, '先発A');
    assert.equal(noHitCaption(watch), '先発A、完全試合ペース');
  }
  // Once the last out is in the game is over: no caption, whatever happened.
  assert.equal(noHitWatch(live, live.frames.length - 1, true), null);
});

test('a walk keeps the no-hitter but not the perfect game; a hit or a run ends it', () => {
  const walked = noHitGame((inning) => (inning === 3 ? [['BB'], ...threeUp()] : threeUp()));
  const seventh = walked.frames.findIndex((frame) => frame.isBot && frame.inning === 7);
  const watch = noHitWatch(walked, seventh, false)!;
  assert.equal(watch.perfect, false);
  assert.equal(noHitCaption(watch), '先発A、ノーヒットノーラン継続中');

  const broken = noHitGame((inning) => (inning === 8 ? [['1B'], ...threeUp()] : threeUp()));
  const hit = broken.frames.findIndex(
    (frame) => frame.isBot && frame.inning === 8 && frame.result === '1B',
  );
  // Before the hit is in, the caption still shows; after it, it is gone.
  assert.ok(noHitWatch(broken, hit, false));
  assert.equal(noHitWatch(broken, hit, true), null);
  assert.equal(noHitWatch(broken, hit + 1, false), null);

  const scored = noHitGame((inning) =>
    inning === 2 ? [['BB'], ['E'], ['SF', 1], ...threeUp()] : threeUp(),
  );
  const late = scored.frames.findIndex((frame) => frame.isBot && frame.inning === 7);
  assert.equal(noHitWatch(scored, late, false), null);
});

test('a no-hitter shared by relievers is captioned as one', () => {
  const halves = [];
  for (let inning = 1; inning <= 9; inning += 1) {
    halves.push({ inning, isBot: false, plays: threeUp() });
    halves.push({
      inning,
      isBot: true,
      plays: threeUp(),
      pitcher: inning >= 6 ? '中継ぎB' : undefined,
    });
  }
  const live = buildLiveGame(handLog(halves as never));
  const seventh = live.frames.findIndex((frame) => frame.isBot && frame.inning === 7);
  const watch = noHitWatch(live, seventh, false)!;
  assert.equal(watch.pitcher, null);
  assert.equal(noHitCaption(watch), '継投で完全試合ペース');
});

test('a hitless game tightens by stage: the 7th and 8th, the 9th, then two out in it', () => {
  const live = noHitGame(() => threeUp());
  const stageAt = (inning: number, play: number, resolved: boolean) => {
    const index = live.frames.findIndex((frame) => frame.isBot && frame.inning === inning) + play;
    return noHitStage(live, index, resolved, noHitWatch(live, index, resolved));
  };
  assert.equal(stageAt(6, 0, false), null);
  assert.equal(stageAt(7, 0, false), 'late');
  assert.equal(stageAt(8, 2, true), 'late');
  assert.equal(stageAt(9, 0, false), 'ninth');
  // The second out is "あと1人" only once it is in.
  assert.equal(stageAt(9, 1, false), 'ninth');
  assert.equal(stageAt(9, 1, true), 'last');
  assert.equal(stageAt(9, 2, false), 'last');
  // The last out ends the game, and the pressure with it.
  assert.equal(stageAt(9, 2, true), null);
});

test('the game ends on the feat only when the beaten side never got a hit', () => {
  assert.deepEqual(featAtEnd(noHitGame(() => threeUp())), { perfect: true, combined: false });
  const walked = noHitGame((inning) => (inning === 3 ? [['BB'], ...threeUp()] : threeUp()));
  assert.deepEqual(featAtEnd(walked), { perfect: false, combined: false });
  const broken = noHitGame((inning) => (inning === 9 ? [['1B'], ...threeUp()] : threeUp()));
  assert.equal(featAtEnd(broken), null);

  // Shared by a reliever.
  const halves = [];
  for (let inning = 1; inning <= 9; inning += 1) {
    halves.push({
      inning,
      isBot: false,
      plays: inning === 1 ? [['HR', 1], ...threeUp()] : threeUp(),
    });
    halves.push({
      inning,
      isBot: true,
      plays: threeUp(),
      pitcher: inning >= 8 ? '抑えC' : undefined,
    });
  }
  assert.deepEqual(featAtEnd(buildLiveGame(handLog(halves as never))), {
    perfect: true,
    combined: true,
  });

  // Hitless for ten innings and beaten on a walk-off: the home club's pitchers threw it.
  const walkOff = [];
  for (let inning = 1; inning <= 10; inning += 1) {
    walkOff.push({ inning, isBot: false, plays: threeUp() });
    walkOff.push({ inning, isBot: true, plays: inning === 10 ? [['HR', 1]] : threeUp() });
  }
  assert.deepEqual(featAtEnd(buildLiveGame(handLog(walkOff as never))), {
    perfect: true,
    combined: false,
  });

  // A scoreless tie is not one, nor is a game called before the 9th.
  const tie = [];
  for (let inning = 1; inning <= 9; inning += 1) {
    tie.push({ inning, isBot: false, plays: threeUp() });
    tie.push({ inning, isBot: true, plays: threeUp() });
  }
  assert.equal(featAtEnd(buildLiveGame(handLog(tie as never))), null);
  assert.equal(featAtEnd(noHitGame(() => threeUp(), 7)), null);
});

// ---- Lineups ------------------------------------------------------------------------------

test('lineups come from the box score, with each season line as it stood before the game', () => {
  const index = season.games.length - 1;
  const { log, box, before } = season.games[index]!;
  const lineups = lineupsFor(log, box, seasonBeforeGame(season.totals, [box]));
  for (const side of ['away', 'home'] as const) {
    const team = side === 'away' ? log.awayKey : log.homeKey;
    const lineup = lineups[side];
    assert.equal(lineup.team, team);
    assert.deepEqual(
      lineup.batters.map((batter) => batter.order),
      lineup.batters.map((_, at) => at + 1),
    );
    assert.ok(lineup.batters.length >= 8);
    for (const batter of lineup.batters) {
      assert.ok(batter.position && '捕一二三遊左中右指'.includes(batter.position));
      const sofar = before[batter.playerId] as BatterStats | undefined;
      const expected =
        sofar && sofar.ab > 0 ? (sofar.h / sofar.ab).toFixed(3).replace(/^0/, '') : '.---';
      assert.equal(batter.avg, expected, batter.name);
      assert.equal(batter.hr, sofar?.hr ?? 0);
    }
    const starterLine = box.pitcherLines.find(
      (line) => line.teamKey === team && line.role === 'start',
    )!;
    assert.equal(lineup.starter?.playerId, starterLine.playerId);
    const sofar = before[starterLine.playerId] as PitcherStats | undefined;
    assert.equal(
      lineup.starter?.line,
      pitchingLine(
        sofar
          ? { g: sofar.g, w: sofar.w, l: sofar.l, ip3: sofar.ip3, er: sofar.er }
          : { g: 0, w: 0, l: 0, ip3: 0, er: 0 },
      ),
    );
  }
  // The DH is listed as 指, never as his glove position.
  assert.ok(
    [...lineups.away.batters, ...lineups.home.batters].some((batter) => batter.position === '指'),
  );
});

test('an older game takes its later games off the totals too', () => {
  const index = 10;
  const { log, box, before } = season.games[index]!;
  const later = season.games.slice(index).map((game) => game.box);
  const sofar = seasonBeforeGame(season.totals, later);
  for (const line of box.batterLines) {
    const expected = before[line.playerId] as BatterStats | undefined;
    assert.deepEqual(sofar.batting(line.playerId), {
      ab: expected?.ab ?? 0,
      h: expected?.h ?? 0,
      hr: expected?.hr ?? 0,
    });
  }
  for (const line of box.pitcherLines) {
    const expected = before[line.playerId] as PitcherStats | undefined;
    assert.deepEqual(sofar.pitching(line.playerId), {
      g: expected?.g ?? 0,
      w: expected?.w ?? 0,
      l: expected?.l ?? 0,
      ip3: expected?.ip3 ?? 0,
      er: expected?.er ?? 0,
    });
  }
  // The lineup card shows the starting nine; substitutes are in the box score only.
  assert.equal(
    lineupsFor(log, box, sofar).away.batters.length,
    box.batterLines.filter((line) => line.teamKey === log.awayKey && !line.substitution).length,
  );
});

test('without a box score the lineups come from the order the batters came up', () => {
  const { log, box } = season.games[5]!;
  const lineups = lineupsFor(log, null, null);
  for (const side of ['away', 'home'] as const) {
    const team = side === 'away' ? log.awayKey : log.homeKey;
    const expected = box.batterLines
      .filter((line) => line.teamKey === team && !line.substitution)
      .sort((a, b) => a.battingOrder - b.battingOrder)
      .map((line) => line.playerId);
    assert.deepEqual(
      lineups[side].batters.map((batter) => batter.playerId),
      expected,
    );
    assert.ok(
      lineups[side].batters.every((batter) => batter.position === null && batter.avg === null),
    );
    const starter = box.pitcherLines.find((line) => line.teamKey === team && line.role === 'start');
    assert.equal(lineups[side].starter?.playerId, starter?.playerId);
    assert.equal(lineups[side].starter?.line, null);
  }
});

test('the starter line reads like the dashboard’s probable starters', () => {
  assert.equal(pitchingLine(null), null);
  assert.equal(pitchingLine({ g: 0, w: 0, l: 0, ip3: 0, er: 0 }), '今季初登板');
  assert.equal(pitchingLine({ g: 4, w: 2, l: 1, ip3: 70, er: 16 }), '2勝1敗 防6.17');
  assert.equal(pitchingLine({ g: 1, w: 0, l: 0, ip3: 0, er: 1 }), '0勝0敗 防-.--');
});

test('the skip-lineups choice is remembered, and survives storage that refuses it', () => {
  const globals = globalThis as { window?: unknown };
  const previous = globals.window;
  try {
    const store = new Map<string, string>();
    globals.window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    };
    assert.equal(readSkipLineups(), false);
    storeSkipLineups(true);
    assert.equal(store.get('pennant-sim:liveSkipLineups'), '1');
    assert.equal(readSkipLineups(), true);
    storeSkipLineups(false);
    assert.equal(readSkipLineups(), false);
    // A private window: reading and writing throw, the choice lasts for the session.
    globals.window = {
      localStorage: {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('denied');
        },
      },
    };
    storeSkipLineups(true);
    assert.equal(readSkipLineups(), true);
  } finally {
    globals.window = previous;
    storeSkipLineups(false);
  }
});

// ---- End panel ----------------------------------------------------------------------------

test('decisions are read from the box score’s wording', () => {
  assert.deepEqual(decisionFromText('勝', '勝：井上 和也（3勝1敗、防御率2.10）'), {
    label: '勝',
    name: '井上 和也',
    detail: '3勝1敗、防御率2.10',
  });
  assert.deepEqual(decisionFromText('S', 'S：黒田 樹（5セーブ、防御率1.20）'), {
    label: 'S',
    name: '黒田 樹',
    detail: '5セーブ、防御率1.20',
  });
  assert.equal(decisionFromText('敗', null), null);
});

test('the end summary has the result, the pitchers of record and up to three performers', () => {
  for (const { log, box } of season.games) {
    const live = buildLiveGame(log);
    const end = endSummary({ game: live, box, summary: box, schedule: [], ownTeam: log.homeKey });
    assert.deepEqual(end.final, { away: box.awayScore, home: box.homeScore });
    assert.equal(end.outcome, outcomeFor(end.final, live, log.homeKey));
    const tie = box.awayScore === box.homeScore;
    assert.equal(
      end.decisions.some((decision) => decision.label === '勝'),
      !tie,
    );
    if (!tie)
      assert.equal(
        end.decisions[0]!.name,
        box.pitcherLines.find((line) => line.decision === 'W')!.name,
      );
    assert.ok(end.performers.length <= 3);
    const ids = end.performers.map((performer) => performer.playerId);
    assert.equal(new Set(ids).size, ids.length);
    if (box.walkoff) {
      const hero = box.notableEvents.find(
        (event) => event.type === 'walkoff' || event.type === 'walkoffHr',
      );
      if (hero?.playerId) assert.ok(ids.includes(hero.playerId), 'the walk-off hitter stands out');
    }
    if (box.extraInnings) assert.ok(end.notes.some((note) => note.startsWith('延長')));
  }
});

test('a tie is said once, and a scoreless tie is no shutout', () => {
  const halves = [];
  for (let inning = 1; inning <= 9; inning += 1) {
    halves.push({ inning, isBot: false, plays: threeUp() });
    halves.push({ inning, isBot: true, plays: threeUp() });
  }
  const live = buildLiveGame(handLog(halves as never));
  const own = endSummary({ game: live, box: null, summary: null, schedule: [], ownTeam: 'giants' });
  assert.equal(own.outcome, 'tie');
  assert.deepEqual(own.notes, []);
  const neutral = endSummary({ game: live, box: null, summary: null, schedule: [], ownTeam: null });
  assert.deepEqual(neutral.notes, ['引き分け']);
});

test('top performers favour the winners and show their line', () => {
  const { box } = season.games.find(({ box }) => box.awayScore !== box.homeScore)!;
  const winner = box.awayScore > box.homeScore ? box.awayKey : box.homeKey;
  const performers = topPerformers(box, winner);
  assert.ok(performers.length > 0);
  for (const performer of performers) {
    const batter = box.batterLines.find((line) => line.playerId === performer.playerId);
    if (batter) assert.ok(performer.line.startsWith(`${batter.ab}打数${batter.h}安打`));
    else assert.match(performer.line, /回/);
  }
  assert.equal(performers[0]!.team, winner);
});

const scheduled = (
  id: string,
  date: string,
  awayKey: TeamKey,
  homeKey: TeamKey,
  as: number | null,
  hs: number | null,
): ScheduleGame => ({
  id,
  date,
  awayKey,
  homeKey,
  played: as !== null,
  as,
  hs,
  seriesType: 'league',
  isInterleague: false,
});

test('the record after the game counts that day, and the rank before leaves only this game out', () => {
  const schedule = [
    scheduled('g1', '2026-04-01', 'giants', 'tigers', 1, 3),
    scheduled('g2', '2026-04-01', 'carp', 'dragons', 2, 1),
    scheduled('g3', '2026-04-02', 'tigers', 'giants', 2, 5),
    scheduled('g4', '2026-04-02', 'carp', 'baystars', 4, 0),
    scheduled('g5', '2026-04-03', 'giants', 'carp', null, null),
  ];
  const record = recordAfterGame(schedule, 'g3', 'giants')!;
  assert.deepEqual([record.w, record.l, record.d], [1, 1, 0]);
  // Carp 2-0 lead; giants and tigers at .500 keep the league's order.
  assert.equal(record.rank, 2);
  // Without g3: carp and tigers unbeaten, giants first of the winless.
  assert.equal(record.rankBefore, 3);
  assert.equal(record.gb, '1.0');
  assert.equal(recordAfterGame(schedule, 'g5', 'giants'), null, 'not played yet');
  assert.equal(recordAfterGame(schedule, 'g2', 'giants'), null, 'not the club’s game');
  assert.equal(recordAfterGame(schedule, 'missing', 'giants'), null);
});

test('a doubleheader’s first game leaves the second one out', () => {
  const schedule = [
    scheduled('d1', '2026-06-01', 'giants', 'tigers', 5, 0),
    scheduled('d2', '2026-06-01', 'giants', 'tigers', 0, 5),
  ];
  const first = recordAfterGame(schedule, 'd1', 'giants')!;
  assert.deepEqual([first.w, first.l], [1, 0]);
  const second = recordAfterGame(schedule, 'd2', 'giants')!;
  assert.deepEqual([second.w, second.l], [1, 1]);
});

test('the next game reads like the game bar', () => {
  const next = scheduled('n1', '2026-05-14', 'giants', 'tigers', null, null);
  assert.equal(matchupText(next, 'giants'), '05/14 @ 阪神');
  assert.equal(matchupText(next, 'tigers'), '05/14 vs 巨人');
});

test('an end summary without a box score still names who stood out', () => {
  const { log, box } = season.games.find(({ box }) =>
    box.batterLines.some((line) => line.h >= 2 || line.hr > 0 || line.rbi >= 2),
  )!;
  const live = buildLiveGame(log);
  const end = endSummary({ game: live, box: null, summary: null, schedule: [], ownTeam: null });
  assert.equal(end.outcome, null);
  assert.deepEqual(end.decisions, []);
  assert.ok(end.performers.length > 0);
  for (const performer of end.performers) {
    const line = box.batterLines.find((candidate) => candidate.playerId === performer.playerId)!;
    assert.ok(performer.line.startsWith(`${line.ab}打数${line.h}安打`), performer.line);
  }
});

test('box scores from older saves without the newer columns still give an end summary', () => {
  const { log, box } = season.games[2]!;
  const old = {
    ...box,
    notableEvents: undefined,
    batterLines: box.batterLines.map(({ r, sb, hbp, seasonHrAfter, ...line }) => {
      void [r, sb, hbp, seasonHrAfter];
      return line;
    }),
  } as unknown as GameBoxScore;
  const end = endSummary({
    game: buildLiveGame(log),
    box: old,
    summary: old,
    schedule: [],
    ownTeam: null,
  });
  for (const performer of end.performers) assert.doesNotMatch(performer.line, /undefined|NaN/);
});
