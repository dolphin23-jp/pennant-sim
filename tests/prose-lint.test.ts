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
  scoreBeforeEvents,
  simulateGame,
  toSummary,
  velocityToKmh,
} from '../src/engine';
import {
  buildHeroInterview,
  buildManagerPostGameQuotes,
  buildProspectScoutReport,
  buildSportsPaperDeck,
  describeBenchDecision,
  describeDraftPoolOverview,
  describeLatestGameOneLiner,
  describeLivePlays,
  displayDecisionReason,
} from '../src/presentation/prose';
import type {
  AccumulatedStats,
  GameBoxScore,
  GamePlayLog,
  PlayLogDecision,
  PlayLogPlay,
  Player,
  TeamKey,
} from '../src/engine';
import { articleFromGameBoxScore } from '../src/narrative/generate';
import { buildGameFacts } from '../src/presentation/prose/gameFacts';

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
  // 8c: the engine's own reasoning shown to fans, and choices pasted in as if both happened.
  [/戦略評価|レバレッジ/, "the engine's internal reason in the commentary"],
  [
    /右中間・左中間|左中間・右中間|一二塁間・三遊間|三遊間・一二塁間|三塁線・一塁線|一塁線・三塁線/,
    'two places named as one (a template choice pasted in)',
  ],
  [/頭を叩.*下を擦|下を擦.*頭を叩/, 'a batted ball both topped and got under'],
  [/[^\sはもがの、！。]手が出ず/, 'a name run into 手が出ず (no particle)'],
];

const HIT_RESULTS = new Set(['1B', '2B', '3B']);

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) stringsIn(item, out);
  return out;
}

interface RenderedPlay {
  play: PlayLogPlay;
  call: string;
  half: number;
  batter: Player | null;
  pitcher: Player | null;
}

interface RenderedDecision {
  decision: PlayLogDecision;
  inning: number;
  lead: number;
  call: string;
}

interface RenderedGame {
  box: GameBoxScore;
  log: GamePlayLog;
  texts: string[];
  walkoffCalls: Array<{ result: string; call: string }>;
  plays: RenderedPlay[];
  decisions: RenderedDecision[];
}

function liveCalls(
  log: GamePlayLog,
  players: ReadonlyMap<string, Player>,
): Pick<RenderedGame, 'texts' | 'walkoffCalls' | 'plays' | 'decisions'> {
  const texts: string[] = [];
  const walkoffCalls: RenderedGame['walkoffCalls'] = [];
  const runs = runsByEvent(log);
  const scores = scoreBeforeEvents(log);
  const entries: Parameters<typeof describeLivePlays>[0][number][] = [];
  const meta: Array<Omit<RenderedPlay, 'call'> & { isWalkoff: boolean }> = [];
  const decisions: RenderedDecision[] = [];
  log.halves.forEach((half, halfIndex) => {
    const isLastHalf = halfIndex === log.halves.length - 1;
    half.events.forEach((event, index) => {
      if (!('play' in event)) {
        const before = scores[halfIndex]![index]!;
        const lead =
          event.decision.teamKey === log.homeKey
            ? before.home - before.away
            : before.away - before.home;
        const call = describeBenchDecision(event.decision, log.gameId, half.inning, index, {
          lead,
        });
        texts.push(call, displayDecisionReason(event.decision.reason));
        decisions.push({ decision: event.decision, inning: half.inning, lead, call });
        return;
      }
      const play = event.play;
      texts.push(play.desc);
      const isWalkoff =
        isLastHalf &&
        half.isBot &&
        half.inning >= 9 &&
        index === half.events.length - 1 &&
        (runs[halfIndex]?.[index] ?? 0) > 0 &&
        play.home > play.away;
      const batter = players.get(play.batterId) ?? null;
      const pitcher = play.pitcherId ? (players.get(play.pitcherId) ?? null) : null;
      entries.push({
        play,
        ctx: {
          gameId: log.gameId,
          inning: half.inning,
          isBot: half.isBot,
          playIndex: index,
          homeKey: log.homeKey,
          batter,
          pitcher,
          isWalkoff,
        },
      });
      meta.push({ play, half: halfIndex, batter, pitcher, isWalkoff });
    });
  });
  const calls = describeLivePlays(entries);
  const plays = meta.map(({ isWalkoff, ...rest }, order) => {
    const call = calls[order]!;
    texts.push(call);
    if (isWalkoff) walkoffCalls.push({ result: rest.play.result, call });
    return { ...rest, call };
  });
  return { texts, walkoffCalls, plays, decisions };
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
      rendered.push({
        box,
        log,
        texts,
        walkoffCalls: live.walkoffCalls,
        plays: live.plays,
        decisions: live.decisions,
      });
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

/** The outfield word a scorebook direction is called by. */
const AREA_OF: Record<string, string> = {
  左: 'レフト',
  中: 'センター',
  右: 'ライト',
  左中: '左中間',
  右中: '右中間',
};
const AREA_WORDS = ['レフト', 'センター', 'ライト', '左中間', '右中間'];
const GAP_SLOTS: Record<string, readonly string[]> = {
  三遊間: ['三塁手', '遊撃手'],
  一二塁間: ['一塁手', '二塁手'],
  二遊間: ['二塁手', '遊撃手'],
};

function directionOf(play: PlayLogPlay): string | null {
  const fragment = play.desc.slice(play.batter.length + 1);
  return /^(左中|右中|左|中|右)/.exec(fragment)?.[1] ?? null;
}

function sentencesOf(call: string, names: readonly string[]): string[] {
  let plain = call;
  for (const name of names) plain = plain.split(name).join('〇');
  return plain
    .split(/(?<=[！。])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

// 8c: the commentary reads the play it describes, not only its result.
test('the live commentary follows the play: score, hands, fielder, direction, no repeats', () => {
  const games = [...renderSeasonSlice(60, 20260507), ...renderSeasonSlice(60, 20260508)];
  const failures: string[] = [];
  let repeats = 0;
  let pairs = 0;
  let checkedChanges = 0;
  for (const game of games) {
    for (const { decision, inning, lead, call } of game.decisions) {
      if (decision.type !== 'pitchingChange') continue;
      checkedChanges += 1;
      const at = `${game.box.gameId} ${inning}回 lead ${lead}: ${call}`;
      if (/セットアッパー/.test(call)) failures.push(`every reliever a setup man: ${at}`);
      if (/点のリード|リードを守|リードは渡さない|守り切れるか/.test(call) && lead < 1)
        failures.push(`a lead protected without one: ${at}`);
      if (/守護神/.test(call) && (inning < 9 || lead < 1 || lead > 3))
        failures.push(`a closer's save call outside a save situation: ${at}`);
      if (/追う|ビハインド/.test(call) && lead >= 0) failures.push(`trailing while not: ${at}`);
    }
    game.plays.forEach(({ play, call, batter, pitcher }, index) => {
      const at = `${game.box.gameId}: ${play.desc} → ${call}`;
      if (/クロスファイヤー/.test(call)) {
        const throws = pitcher?.hand?.th;
        const bats = batter?.hand?.bat;
        if (!throws || !bats || (bats !== '両' && bats === throws))
          failures.push(`a crossfire to a same-side batter (${throws}/${bats}): ${at}`);
      }
      if (play.desc.includes('送りバント失敗')) {
        if (!call.includes('バント')) failures.push(`a failed bunt not called one: ${at}`);
      } else if (play.result === 'GO') {
        if (play.desc.includes('封殺')) {
          if (!call.includes('封殺')) failures.push(`a force-out called a play at first: ${at}`);
        } else if (
          play.fieldingSlot === '一塁手' &&
          /一塁へ(送|転送)|一塁ミット|一塁送球/.test(call)
        )
          failures.push(`a first baseman throwing to first: ${at}`);
      }
      if (play.result === '1B') {
        const infield = play.desc.includes('内野安打');
        if (infield !== call.includes('内野安打'))
          failures.push(
            `an infield hit ${infield ? 'not called one' : 'called for a clean single'}: ${at}`,
          );
      }
      if (['1B', '2B', '3B', 'HR'].includes(play.result)) {
        const direction = directionOf(play);
        for (const word of AREA_WORDS)
          if (call.includes(word) && (!direction || AREA_OF[direction] !== word))
            failures.push(`${word} for a ball hit ${direction ?? '(no direction)'}: ${at}`);
        for (const [gap, slots] of Object.entries(GAP_SLOTS))
          if (call.includes(gap) && !slots.includes(play.fieldingSlot ?? ''))
            failures.push(
              `${gap} for a ball ${play.fieldingSlot ?? '(no fielder)'} went for: ${at}`,
            );
      }
      const previous = game.plays[index - 1];
      if (previous) {
        pairs += 1;
        const before = new Set(
          sentencesOf(previous.call, [previous.play.batter, previous.play.pitcher]),
        );
        if (sentencesOf(call, [play.batter, play.pitcher]).some((line) => before.has(line)))
          repeats += 1;
      }
    });
  }
  assert.ok(checkedChanges > 300, `${checkedChanges} pitching changes`);
  assert.deepEqual(failures.slice(0, 10), []);
  // A handful of plays have only two or three ways to be called (a failed bunt); the rest
  // never repeat the line just before.
  assert.ok(repeats / pairs < 0.002, `${repeats} of ${pairs} calls repeat the one before`);
});

// 8c: the recap, the managers and the dashboard line state only what the box score holds.
test('post-game prose states only what the box score holds', () => {
  const games = [...renderSeasonSlice(80, 20260509), ...renderSeasonSlice(80, 20260510)];
  const failures: string[] = [];
  for (const { box } of games) {
    if (box.tie) continue;
    const facts = buildGameFacts(box);
    const winnerLines = box.pitcherLines.filter((line) => line.teamKey === facts.winnerKey);
    const winnerStarter = winnerLines.find((line) => line.role === 'start');
    const quotes = buildManagerPostGameQuotes(box);
    assert.ok(quotes, box.gameId);
    const at = `${box.gameId} ${box.awayScore}-${box.homeScore}`;
    if (quotes.loserQuote.includes('先制点を簡単に与えて') && !facts.winnerScoredFirst)
      failures.push(
        `${at}: the club that scored first "gave up the first run": ${quotes.loserQuote}`,
      );
    if (quotes.winnerQuote.includes('先発がしっかりゲームを作り') && !facts.winnerStarterQuality)
      failures.push(`${at}: the starter "made the game": ${quotes.winnerQuote}`);
    if (/継投|中継ぎ/.test(quotes.winnerQuote) && winnerLines.length < 2)
      failures.push(`${at}: a relay for a complete game: ${quotes.winnerQuote}`);
    const deck = stringsIn(buildSportsPaperDeck(box)).join(' ');
    if (/\d+回に試合をひっくり返した/.test(deck) && !facts.goAheadFromBehind)
      failures.push(`${at}: a go-ahead from a tie called ひっくり返した: ${deck}`);
    for (const teamKey of [box.homeKey, box.awayKey]) {
      const line = describeLatestGameOneLiner(box, teamKey);
      if (teamKey !== facts.winnerKey) continue;
      if (line.includes('が試合を作り') && box.decisions.winnerId !== winnerStarter?.playerId)
        failures.push(`${at}: a reliever "made the game": ${line}`);
      if (line.includes('完封リレー') && winnerLines.length < 2)
        failures.push(`${at}: a one-man shutout called a relay: ${line}`);
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
});
