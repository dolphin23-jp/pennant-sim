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
  staminaLeft,
} from '../src/engine';
import type {
  AccumulatedStats,
  BatterStats,
  GamePlayLog,
  PitcherStats,
  Player,
  TeamKey,
} from '../src/engine';
import { inningsTextJa } from '../src/engine/statsFormat';
import { atBatCard, versusText } from '../src/components/live/atBatCard';
import {
  batterEdge,
  batterSplitText,
  battingSide,
  edgeText,
  pitcherSplitText,
  recentOutingsBefore,
  recentOutingsText,
} from '../src/components/live/decisionLines';
import { calendarDaysBetween } from '../src/engine/pitcherUsage';
import { seasonBeforeGame } from '../src/components/live/liveLineups';
import { pitchCountAt } from '../src/components/live/liveScoreboard';
import { buildLiveGame } from '../src/components/live/liveTimeline';
import { matchupBefore, matchupKey, withMatchups } from '../src/state/matchups';
import { migrateMatchupLedger } from '../src/state/save/migrate/season';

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

/** The opening games of a season with their logs, box scores, the totals before each and
 * every at-bat as the engine logged it; `players` is everyone, by id. */
function playedSeason(count: number, seed: number) {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const players = new Map<string, Player>(
      Object.values(teams).flatMap((team) =>
        [...team.pitchers, ...team.fielders].map((player) => [player.id, player] as const),
      ),
    );
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >;
    let totals: AccumulatedStats = {};
    const games = schedule.slice(0, count).map((game) => {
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
        atBats: result.atBatLog,
        before,
      };
    });
    return { games, totals, players };
  } finally {
    resetRandom();
  }
}

const season = playedSeason(24, 6262);
const logs: GamePlayLog[] = season.games.map((game) => game.log);

test('6b: each run on a play log names the pitcher it is charged to, as the box score does', () => {
  for (const { log, box } of season.games) {
    const charged = new Map<string, number>();
    for (const frame of buildLiveGame(log).frames)
      for (const id of frame.charged ?? []) charged.set(id, (charged.get(id) ?? 0) + 1);
    for (const line of box.pitcherLines)
      assert.equal(charged.get(line.playerId) ?? 0, line.r, `${log.gameId} ${line.name}`);
  }
});

test('6b: the matchup ledger counts each batter against each pitcher', () => {
  const ledger = withMatchups(null, 2026, logs)!;
  const expected = new Map<string, number[]>();
  for (const { atBats } of season.games)
    for (const entry of atBats) {
      if (entry.result === 'SB' || entry.result === 'CS') continue;
      const key = matchupKey(entry.batterId, entry.pitcherId);
      const tally = expected.get(key) ?? [0, 0, 0, 0, 0, 0];
      tally[0]! += 1;
      if (!['BB', 'HBP', 'SH', 'SF'].includes(entry.result)) tally[1]! += 1;
      if (['1B', '2B', '3B', 'HR'].includes(entry.result)) tally[2]! += 1;
      if (entry.result === 'HR') tally[3]! += 1;
      if (entry.result === 'BB' || entry.result === 'HBP') tally[4]! += 1;
      if (entry.result === 'K') tally[5]! += 1;
      expected.set(key, tally);
    }
  assert.equal(Object.keys(ledger.pairs).length, expected.size);
  for (const [key, tally] of expected) assert.deepEqual(ledger.pairs[key], tally, key);

  // Game by game comes to the same as all at once, and a new season starts over.
  let stepwise = withMatchups(null, 2026, []);
  for (const log of logs) stepwise = withMatchups(stepwise, 2026, [log]);
  assert.deepEqual(stepwise, ledger);
  assert.deepEqual(
    withMatchups(ledger, 2027, [logs[0]!])?.pairs,
    withMatchups(null, 2027, [logs[0]!])?.pairs,
  );
  assert.equal(withMatchups(ledger, 2027, []), null);

  // Before a game: the ledger less that game and the later ones.
  const index = 15;
  const earlier = withMatchups(null, 2026, logs.slice(0, index))!;
  for (const entry of season.games[index]!.atBats) {
    if (entry.result === 'SB' || entry.result === 'CS') continue;
    const sofar = matchupBefore(ledger, 2026, entry.batterId, entry.pitcherId, logs.slice(index));
    const [pa, ab, h, hr, bb, k] = earlier.pairs[matchupKey(entry.batterId, entry.pitcherId)] ?? [
      0, 0, 0, 0, 0, 0,
    ];
    assert.deepEqual(sofar, { pa, ab, h, hr, bb, k });
  }
  assert.equal(matchupBefore(ledger, 2027, 'a', 'b', []), null);
  assert.equal(versusText({ pa: 0, ab: 0, h: 0, hr: 0, bb: 0, k: 0 }), 'この投手と初対戦');
  assert.equal(
    versusText({ pa: 6, ab: 5, h: 2, hr: 1, bb: 1, k: 0 }),
    'この投手と 5打数2安打 1本 四死球1',
  );

  // The save keeps it; a malformed pair is dropped.
  const saved = migrateMatchupLedger({
    year: 2026,
    pairs: { ...ledger.pairs, 'x>y': [1, 2, 3], 'p>q': [1, 1, 0, 0, 0, -1] },
  });
  assert.deepEqual(saved.matchups, ledger);
  assert.deepEqual(migrateMatchupLedger({ pairs: {} }), {});
});

test('6b: the season before a game, with splits, matches the totals as they stood', () => {
  const index = 12;
  const later = season.games.slice(index);
  const handOf = (id: string) => season.players.get(id)?.hand ?? null;
  const sofar = seasonBeforeGame(
    season.totals,
    later.map((game) => game.box),
    { logs: later.map((game) => game.log), handOf },
  );
  const { before, box } = season.games[index]!;
  let checked = 0;
  for (const line of box.batterLines) {
    const expected = before[line.playerId] as BatterStats | undefined;
    const actual = sofar.batterLine(line.playerId);
    if (!expected) continue;
    checked += 1;
    assert.deepEqual(actual, {
      pa: expected.pa,
      ab: expected.ab,
      h: expected.h,
      d: expected.d,
      t: expected.t,
      hr: expected.hr,
      rbi: expected.rbi,
      bb: expected.bb,
      hbp: expected.hbp,
      sf: expected.sf,
      k: expected.k,
      vsR: { ab: expected.vsRAb ?? 0, h: expected.vsRH ?? 0 },
      vsL: { ab: expected.vsLAb ?? 0, h: expected.vsLH ?? 0 },
    });
  }
  for (const line of box.pitcherLines) {
    const expected = before[line.playerId] as PitcherStats | undefined;
    if (!expected) continue;
    checked += 1;
    assert.deepEqual(sofar.pitcherLine(line.playerId), {
      g: expected.g,
      w: expected.w,
      l: expected.l,
      sv: expected.sv,
      hld: expected.hld,
      ip3: expected.ip3,
      er: expected.er,
      h: expected.h,
      bb: expected.bb,
      hbp: expected.hbp,
      k: expected.k,
      vsR: { ab: expected.vsRAb ?? 0, h: expected.vsRH ?? 0 },
      vsL: { ab: expected.vsLAb ?? 0, h: expected.vsLH ?? 0 },
    });
  }
  assert.ok(checked > 15, `${checked} lines checked`);
});

test('6b: the at-bat card counts today only up to the play in view', () => {
  const { log } = season.games[20]!;
  const game = buildLiveGame(log);
  const handOf = (id: string) => season.players.get(id)?.hand ?? null;
  const later = season.games.slice(20);
  const sofar = seasonBeforeGame(
    season.totals,
    later.map((entry) => entry.box),
    { logs: later.map((entry) => entry.log), handOf },
  );
  const ledger = withMatchups(null, 2026, logs);
  // A batter's third time up: the first two are counted, the third only once it is shown.
  const third = game.frames.findIndex(
    (frame, index) =>
      frame.result !== 'SB' &&
      frame.result !== 'CS' &&
      game.frames
        .slice(0, index)
        .filter(
          (earlier) =>
            earlier.batterId === frame.batterId &&
            earlier.result !== 'SB' &&
            earlier.result !== 'CS',
        ).length === 2,
  );
  assert.ok(third > 0);
  const frame = game.frames[third]!;
  const input = (resolved: boolean) => ({
    game,
    frameIndex: third,
    resolved,
    shownPitches: resolved ? frame.pitches : 1,
    players: season.players,
    season: sofar,
    matchup: matchupBefore(ledger, 2026, frame.batterId, frame.pitcherId!, logs.slice(20)),
    slots: new Map([[frame.batterId, { order: 4, position: '一' }]]),
    forms: { [frame.batterId]: 'hot' as const },
    pitchCount: pitchCountAt(frame, resolved ? frame.pitches : 1, resolved),
  });
  const before = atBatCard(input(false))!;
  const after = atBatCard(input(true))!;
  assert.equal(before.batter.marks.length, 2);
  assert.equal(after.batter.marks.length, 3);
  assert.match(before.batter.today, /^\d打数\d安打/);
  assert.equal(before.batter.order, '4番');
  assert.equal(before.batter.form, 'hot');
  assert.ok(before.announcement.startsWith(`打者 ${frame.batter}、今日`));
  assert.ok(before.summary.includes('｜打 '));

  // The pitcher: outs, hits and strikeouts of the plays shown, runs as charged.
  const shown = game.frames.slice(0, third);
  const mine = shown.filter((played) => played.pitcherId === frame.pitcherId);
  const outs = mine.reduce((sum, played) => sum + played.outs - played.outsBefore, 0);
  const strikeouts = mine.filter((played) => played.result === 'K').length;
  const runs = shown
    .flatMap((played) => played.charged ?? [])
    .filter((id) => id === frame.pitcherId).length;
  assert.ok(before.pitcher.today.includes(`奪三振${strikeouts}`));
  assert.ok(before.pitcher.today.includes(`失点${runs}`));
  assert.ok(mine.length > 0 && before.pitcher.today.startsWith(`${inningsTextJa(outs)} `));
  const pitcher = season.players.get(frame.pitcherId!)!;
  assert.equal(
    before.pitcher.staminaLeft,
    Math.round(staminaLeft(pitcher, before.pitcher.pitches!)),
  );
  assert.ok(
    before.pitcher.ratings.some((entry) => entry.label === '球速' && entry.value.endsWith('km/h')),
  );
  assert.ok(
    before.pitcher.pitchTypes.every((entry) => entry.breakLevel >= 1 && entry.breakLevel <= 7),
  );
  assert.equal(before.pitcher.pitchTypes.filter((entry) => entry.outPitch).length <= 1, true);
  // The split against this pitcher's hand is the one marked.
  const current = before.batter.splits.filter((split) => split.current);
  assert.equal(current.length, pitcher.hand.th ? 1 : 0);
  assert.equal(current[0]?.label, pitcher.hand.th === '左' ? '対左' : '対右');
});

test('6b: the stamina the card shows is the one the game reads', () => {
  const pitcher = [...season.players.values()].find((player) => player.isP)!;
  assert.equal(staminaLeft(pitcher, 0), 100);
  assert.ok(staminaLeft(pitcher, 60) < 100);
  assert.equal(staminaLeft(pitcher, 10_000), 20);
});

test('勝負所 panel: splits by hand, the platoon edge in words', () => {
  // A switch hitter bats from the other side of the pitcher's hand.
  assert.equal(battingSide('両', '右'), '左');
  assert.equal(battingSide('両', '左'), '右');
  assert.equal(battingSide('両', null), null);
  assert.equal(battingSide('左', null), '左');
  assert.equal(batterEdge('左', '右'), true);
  assert.equal(batterEdge('右', '右'), false);
  assert.equal(batterEdge('両', '左'), true);
  assert.equal(batterEdge(null, '左'), null);
  assert.deepEqual(edgeText(true, 'batter'), { good: true, text: '左右有利' });
  assert.deepEqual(edgeText(true, 'pitcher'), { good: false, text: '左右不利' });
  assert.deepEqual(edgeText(false, 'pitcher'), { good: true, text: '左右有利' });

  const line = { vsR: { ab: 40, h: 10 }, vsL: { ab: 9, h: 3 } };
  assert.equal(batterSplitText(line, '左'), '対左投 .333（9打数）');
  assert.equal(batterSplitText(line, '右'), '対右投 .250（40打数）');
  assert.equal(batterSplitText({ ...line, vsL: { ab: 0, h: 0 } }, '左'), '対左投 打数なし');
  // No at-bats either way: the season line says so, the split says nothing.
  const none = { vsR: { ab: 0, h: 0 }, vsL: { ab: 0, h: 0 } };
  assert.equal(batterSplitText(none, '左'), null);
  assert.equal(pitcherSplitText(none, '右'), null);
  assert.equal(batterSplitText(null, '左'), null);
  assert.equal(batterSplitText(line, null), null);
  assert.equal(pitcherSplitText(line, '右'), '対右打者 被打率.250（40打数）');
  assert.equal(pitcherSplitText({ ...line, vsR: { ab: 0, h: 0 } }, '右'), '対右打者 対戦なし');
});

test('勝負所 panel: the outings of a reliever in the three days before the game', () => {
  const box = (gameId: string, date: string, lines: Array<[string, number]>) => ({
    gameId,
    date,
    pitcherLines: lines.map(([playerId, pitches]) => ({ playerId, pitches })),
  });
  const found = recentOutingsBefore(
    [
      box('g1', '2024-05-06', [['a', 30]]), // 4 days before: not counted
      box('g2', '2024-05-07', [
        ['a', 22],
        ['b', 9],
      ]),
      box('g3', '2024-05-09', [['a', 18]]),
      box('g4', '2024-05-10', [['a', 99]]), // this game
      box('g5', '2024-05-10', [['b', 40]]), // the same day: not before it
      box('g6', '2024-05-12', [['a', 15]]), // later
    ],
    'g4',
    '2024-05-10',
    calendarDaysBetween,
  );
  assert.deepEqual(found.get('a'), [
    { daysAgo: 3, pitches: 22 },
    { daysAgo: 1, pitches: 18 },
  ]);
  assert.deepEqual(found.get('b'), [{ daysAgo: 3, pitches: 9 }]);
  assert.equal(found.get('c'), undefined);

  assert.deepEqual(recentOutingsText(found.get('a')!), {
    text: '直近3日 前日18球・3日前22球',
    busy: true,
  });
  assert.deepEqual(recentOutingsText(found.get('b')!), { text: '直近3日 3日前9球', busy: false });
  assert.deepEqual(recentOutingsText([]), { text: '直近3日 登板なし', busy: false });
  // Twice in three days, the day before or not, is marked.
  assert.equal(
    recentOutingsText([
      { daysAgo: 2, pitches: 10 },
      { daysAgo: 3, pitches: 12 },
    ]).busy,
    true,
  );
});
