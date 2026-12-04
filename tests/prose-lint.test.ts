// Prose lint: simulate seeded games through the ordinary path, render every piece of
// deterministic prose a game produces, and check none of it carries the slips a
// playtest found (a scorebook line pasted into a sentence, 「0死」, 「1ラン」, a template
// literal like 「左腕・右腕」, a table abbreviation in a sentence, an unfilled placeholder).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accumulateStatsAll,
  buildGameBoxScore,
  buildPlayLog,
  configureRandom,
  generateDraftProspects,
  generateSchedule,
  initTeams,
  prospectTalentTier,
  resetRandom,
  runsByEvent,
  simulateGame,
  toSummary,
  velocityToKmh,
} from '../src/engine';
import {
  buildHeroInterview,
  buildManagerPostGameQuotes,
  buildProspectScoutReport,
  buildSportsPaperDeck,
  describeDraftPoolOverview,
  describeLatestGameOneLiner,
  describeLivePlay,
} from '../src/presentation/prose';
import type { AccumulatedStats, GameBoxScore, GamePlayLog, Player, TeamKey } from '../src/engine';
import { articleFromGameBoxScore } from '../src/narrative/generate';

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

/** Patterns no rendered sentence may contain, each with the slip it catches. */
const BANNED: Array<[RegExp, string]> = [
  // A standalone 「勝：山田（3勝1敗、防御率2.10）」 line is fine; one a sentence runs on from is not.
  [
    /[勝敗S]：[^（]*（[^）]*防御率[^）]*）(が|は|を|の|で|ら|に)/,
    'a scorebook decision line pasted into a sentence',
  ],
  [/(^|[^0-9])0死/, '「0死」 instead of 無死'],
  [/(^|[^0-9])1ラン/, '「1ラン」 instead of ソロ'],
  [/\d+回\d\/3\d/, 'innings run into the next number (1回2/30自責)'],
  [/左腕・右腕|キロ右腕・左腕/, 'an unresolved 右腕/左腕 literal'],
  [/みちのく/, 'a fixed region in a generic epithet'],
  [
    /(Orix|SBGM|SB[がをにはのとへ]|De[がをにはのとへ]|日ハム|ヤク[がをにはのとへ])/,
    'a table abbreviation in a sentence',
  ],
  [/\{[a-zA-Z]+\}/, 'an unfilled template placeholder'],
  [/undefined|NaN|\bnull\b/, 'a missing value printed as text'],
  [/[投捕一二三遊]安打/, 'an infield position on a single without 内野'],
  [/(引っ張った打球は|逆方向へ伸びた打球)(へ|の)/, 'a clause in a place-name slot'],
];

const HIT_RESULTS = new Set(['1B', '2B', '3B']);

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) stringsIn(item, out);
  return out;
}

interface RenderedGame {
  box: GameBoxScore;
  log: GamePlayLog;
  texts: string[];
  walkoffCalls: Array<{ result: string; call: string }>;
}

function liveCalls(
  log: GamePlayLog,
  players: ReadonlyMap<string, Player>,
): Pick<RenderedGame, 'texts' | 'walkoffCalls'> {
  const texts: string[] = [];
  const walkoffCalls: RenderedGame['walkoffCalls'] = [];
  const runs = runsByEvent(log);
  log.halves.forEach((half, halfIndex) => {
    const isLastHalf = halfIndex === log.halves.length - 1;
    half.events.forEach((event, index) => {
      if (!('play' in event)) return;
      const play = event.play;
      texts.push(play.desc);
      const isWalkoff =
        isLastHalf &&
        half.isBot &&
        half.inning >= 9 &&
        index === half.events.length - 1 &&
        (runs[halfIndex]?.[index] ?? 0) > 0 &&
        play.home > play.away;
      const call = describeLivePlay(play, {
        gameId: log.gameId,
        inning: half.inning,
        isBot: half.isBot,
        playIndex: index,
        homeKey: log.homeKey,
        batter: players.get(play.batterId) ?? null,
        pitcher: play.pitcherId ? (players.get(play.pitcherId) ?? null) : null,
        isWalkoff,
      });
      texts.push(call);
      if (isWalkoff) walkoffCalls.push({ result: play.result, call });
    });
  });
  return { texts, walkoffCalls };
}

function renderSeasonSlice(count: number, seed: number): RenderedGame[] {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const players = new Map(
      Object.values(teams).flatMap((team) =>
        [...team.pitchers, ...team.fielders].map((player) => [player.id, player] as const),
      ),
    );
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >;
    let accumulated: AccumulatedStats = {};
    const rendered: RenderedGame[] = [];
    for (const game of schedule.slice(0, count)) {
      const state = simulateGame(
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
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
      const box = buildGameBoxScore(state, game.id, game.date, 2026, accumulated);
      accumulated = accumulateStatsAll(state, accumulated);
      const log = buildPlayLog(game.id, game.date, state);
      const live = liveCalls(log, players);
      const summary = toSummary(box);
      const texts = [
        ...live.texts,
        describeLatestGameOneLiner(summary, box.homeKey),
        describeLatestGameOneLiner(summary, box.awayKey),
        ...stringsIn(buildSportsPaperDeck(box)),
        ...stringsIn(buildHeroInterview(box, players)),
        ...stringsIn(buildManagerPostGameQuotes(box)),
        ...articleFromGameBoxScore(box).segments.map((segment) => segment.text),
      ];
      rendered.push({ box, log, texts, walkoffCalls: live.walkoffCalls });
    }
    return rendered;
  } finally {
    resetRandom();
  }
}

test('prose rendered for 120 seeded games carries none of the banned slips', () => {
  const games = [...renderSeasonSlice(60, 20260501), ...renderSeasonSlice(60, 20260502)];
  const failures: string[] = [];
  let checked = 0;
  for (const game of games) {
    for (const text of game.texts) {
      checked += 1;
      for (const [pattern, slip] of BANNED) {
        if (pattern.test(text)) failures.push(`${game.box.gameId}: ${slip}: ${text}`);
      }
    }
  }
  assert.ok(checked > 5000, `expected thousands of rendered lines, got ${checked}`);
  assert.deepEqual(failures.slice(0, 10), []);
});

test('a walk-off call names a hit only when the walk-off play was a hit', () => {
  const games = [
    ...renderSeasonSlice(80, 20260503),
    ...renderSeasonSlice(80, 20260504),
    ...renderSeasonSlice(80, 20260505),
  ];
  const calls = games.flatMap((game) => game.walkoffCalls);
  assert.ok(calls.length > 0, 'expected at least one walk-off in 240 games');
  for (const { result, call } of calls) {
    assert.ok(call.includes('サヨナラ'), call);
    if (/サヨナラ(タイムリー|打|ヒット)/.test(call))
      assert.ok(HIT_RESULTS.has(result), `${result}: ${call}`);
  }
});

test('a ground-ball single is written as an infield hit only some of the time', () => {
  const games = renderSeasonSlice(60, 20260506);
  const singles = games.flatMap((game) =>
    game.log.halves.flatMap((half) =>
      half.events.flatMap((event) =>
        'play' in event && event.play.result === '1B' ? [event.play.desc] : [],
      ),
    ),
  );
  const infield = singles.filter((desc) => desc.includes('内野安打'));
  assert.ok(singles.length > 200);
  // NPB infield hits are about a tenth of singles; anything near half would mean every
  // ground ball was written at the infielder again.
  const share = infield.length / singles.length;
  assert.ok(share > 0.02 && share < 0.25, `infield-hit share ${share.toFixed(3)}`);
});

test('draft prose follows each prospect: origin words, current velocity, arm side', () => {
  const failures: string[] = [];
  let decadeTalents = 0;
  for (let year = 0; year < 12; year += 1) {
    configureRandom(mulberry32(7000 + year), () => Date.UTC(2026, 0, 1));
    let prospects: Player[];
    try {
      prospects = generateDraftProspects();
    } finally {
      resetRandom();
    }
    const overview = describeDraftPoolOverview(prospects, 2026 + year);
    for (const text of stringsIn(overview))
      for (const [pattern, slip] of BANNED)
        if (pattern.test(text)) failures.push(`overview ${year}: ${slip}: ${text}`);
    for (const prospect of prospects) {
      if (prospectTalentTier(prospect) === 'onceADecade') decadeTalents += 1;
      const report = buildProspectScoutReport(prospect);
      for (const text of stringsIn(report))
        for (const [pattern, slip] of BANNED)
          if (pattern.test(text)) failures.push(`${prospect.name}: ${slip}: ${text}`);
      const epithet = report.epithet;
      if (prospect.draftOrigin !== '高卒' && /超高校級|高卒/.test(epithet))
        failures.push(`${prospect.draftOrigin} called a high schooler: ${epithet}`);
      const fastest = epithet.match(/最速(\d+)キロ/);
      if (fastest && Number(fastest[1]) !== velocityToKmh(prospect.p.vel))
        failures.push(
          `${epithet} but the card shows ${velocityToKmh(prospect.p.vel)}km/h for ${prospect.name}`,
        );
      if (/10年に1人/.test(epithet) && prospectTalentTier(prospect) !== 'onceADecade')
        failures.push(`「10年に1人」 for a ${prospectTalentTier(prospect) ?? 'regular'} prospect`);
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
  // About once a decade, not every class.
  assert.ok(decadeTalents <= 6, `${decadeTalents} once-a-decade talents in 12 classes`);
});
