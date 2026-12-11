// Wave 7's season moments: the standings replayed day by day (its frames, the days it stops
// on, how long it runs), 天王山 (the top two meeting late and close), the postseason series'
// opening card (which series, what it says) and 球春到来 (who grew over the winter, shown
// once per world and season). Every overlay's animation holds still with effects reduced.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { CENTRAL, TINFO } from '../src/data';
import {
  calcStandings,
  displayOVR,
  initTeams,
  type Player,
  type PostseasonSeries,
  type PostseasonSeriesId,
  type PostseasonState,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import { clearSessionPreferences } from '../src/state/preferenceStore';
import {
  raceReplayFrames,
  raceReplayKeyDays,
  replayClinch,
  replayDurationMs,
  replayFrameText,
  replayStepMs,
  REPLAY_MAX_PAUSES,
  REPLAY_OPENING_DAYS,
  REPLAY_PAUSE_SPACING,
  REPLAY_STEP_MAX_MS,
  REPLAY_STEP_MIN_MS,
  type ReplayFrame,
} from '../src/components/widgets/raceReplay';
import {
  findShowdowns,
  imminentShowdown,
  showdownGameIds,
  showdownSeenKey,
  SHOWDOWN_FROM_REMAINING,
  SHOWDOWN_LOOKAHEAD_GAMES,
  SHOWDOWN_MAX_GAP,
} from '../src/components/widgets/showdown';
import {
  momentSeen,
  parseSpringOpening,
  pendingSpringOpening,
  queueSpringOpening,
  rememberMoment,
  seriesOpeningKey,
  springOpeningKey,
  springProspects,
  springRisers,
  SPRING_PROSPECT_AGE,
} from '../src/components/widgets/seasonMoments';
import {
  seriesOpeningCopy,
  seriesToOpen,
} from '../src/components/screens/postseason/seriesOpening';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [giants, tigers, baystars, dragons, carp, swallows] = CENTRAL as [
  TeamKey,
  TeamKey,
  TeamKey,
  TeamKey,
  TeamKey,
  TeamKey,
];

let gameId = 0;
/** A game; with scores it is played. */
function game(
  date: string,
  homeKey: TeamKey,
  awayKey: TeamKey,
  score?: [number, number],
): ScheduleGame {
  gameId += 1;
  return {
    id: `g${gameId}`,
    date,
    homeKey,
    awayKey,
    played: Boolean(score),
    hs: score ? score[0] : null,
    as: score ? score[1] : null,
    seriesType: 'league',
    isInterleague: false,
  };
}

const day = (start: string, offset: number) => {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

/** A frame for the key-day rules: only the order matters to them. */
const frame = (date: string, order: TeamKey[]): ReplayFrame => ({
  date,
  order,
  gamesBehind: Object.fromEntries(order.map((team, rank) => [team, rank])) as Record<
    TeamKey,
    number
  >,
  records: Object.fromEntries(order.map((team) => [team, { w: 0, l: 0, d: 0 }])) as Record<
    TeamKey,
    { w: number; l: number; d: number }
  >,
});

/** `count` days in a row from 2026-04-01 with `leaders[i]` first on day i (the rest after). */
const framesWithLeaders = (leaders: TeamKey[]): ReplayFrame[] =>
  leaders.map((leader, index) =>
    frame(day('2026-04-01', index), [leader, ...CENTRAL.filter((team) => team !== leader)]),
  );

// --- H1: the replay's frames -------------------------------------------------------

test('the replay has one frame per day with games, the clubs in standings order', () => {
  const schedule = [
    game('2026-04-01', giants, tigers, [3, 1]),
    game('2026-04-01', baystars, dragons, [2, 2]),
    game('2026-04-01', carp, swallows, [0, 5]),
    game('2026-04-02', tigers, giants, [6, 2]),
    game('2026-04-02', dragons, baystars, [4, 1]),
    // Another league's game and a game still to play are not the race's.
    game('2026-04-02', 'hawks', 'lions', [1, 0]),
    game('2026-04-03', giants, carp),
  ];
  const frames = raceReplayFrames(schedule, CENTRAL);
  assert.deepEqual(
    frames.map((entry) => entry.date),
    ['2026-04-01', '2026-04-02'],
  );
  // Day one: giants and swallows 1-0 (giants first, the league's order breaks the tie),
  // baystars and dragons drawn (no decision, level with nobody), tigers and carp 0-1.
  assert.deepEqual(frames[0]!.order.slice(0, 2), [giants, swallows]);
  assert.deepEqual(frames[0]!.records[baystars], { w: 0, l: 0, d: 1 });
  assert.equal(frames[0]!.gamesBehind[giants], 0);
  assert.equal(frames[0]!.gamesBehind[tigers], 1);
  // Day two: swallows 1-0 lead; giants, tigers and dragons are 1-1 behind them.
  assert.equal(frames[1]!.order[0], swallows);
  assert.equal(frames[1]!.gamesBehind[giants], 0.5);
  assert.equal(frames[1]!.gamesBehind[carp], 1);
  assert.equal(frames[1]!.gamesBehind[swallows], 0);
  // Dragons (1-0, a draw) are level with the swallows, behind them as they were the day before.
  assert.equal(frames[1]!.order[1], dragons);
  assert.ok(
    replayFrameText(frames[1]!).startsWith(
      `4月2日：1位 ${TINFO.swallows.ab}、2位 ${TINFO.dragons.ab} 0.0差、`,
    ),
  );
});

test('clubs level on win percentage keep the order they had the day before', () => {
  const schedule = [
    game('2026-04-01', swallows, giants, [5, 0]),
    game('2026-04-01', tigers, carp, [1, 0]),
    game('2026-04-01', baystars, dragons, [1, 0]),
    // Day two: everyone who won loses and everyone who lost wins: all 1-1.
    game('2026-04-02', giants, swallows, [5, 0]),
    game('2026-04-02', carp, tigers, [1, 0]),
    game('2026-04-02', dragons, baystars, [1, 0]),
  ];
  const [first, second] = raceReplayFrames(schedule, CENTRAL);
  // On day one the winners lead in the league's order (tigers, baystars, swallows).
  assert.deepEqual(first!.order.slice(0, 3), [tigers, baystars, swallows]);
  // All level on day two: nobody moves.
  assert.deepEqual(second!.order, first!.order);
});

// --- H1: the days the replay stops on ----------------------------------------------

test('a change at the top during the opening days is not a key day', () => {
  const leaders = [giants, tigers, giants, tigers, giants, tigers, giants, tigers];
  const days = raceReplayKeyDays(framesWithLeaders(leaders), { ownTeam: carp });
  assert.deepEqual(
    days.map((entry) => entry.kind),
    ['final'],
  );
});

test('a new leader among the other clubs counts only if it holds first', () => {
  const leaders: TeamKey[] = Array.from({ length: 30 }, () => giants);
  // A one-day leader on day 12, a leader that holds from day 20.
  leaders[12] = tigers;
  for (let index = 20; index < 30; index += 1) leaders[index] = baystars;
  const days = raceReplayKeyDays(framesWithLeaders(leaders), { ownTeam: carp });
  assert.deepEqual(
    days.map((entry) => [entry.index, entry.kind, entry.team]),
    [
      [20, 'leaderChange', baystars],
      [29, 'final', baystars],
    ],
  );
  assert.equal(days[0]!.caption, '首位交代：DeNAが首位に');
});

test("the user's club taking and losing first is always a key day, kept apart from others", () => {
  const leaders: TeamKey[] = Array.from({ length: 40 }, () => giants);
  for (let index = 15; index < 25; index += 1) leaders[index] = carp;
  // Back on top for a day, right after losing it: too close to the loss to stop again.
  leaders[26] = carp;
  const days = raceReplayKeyDays(framesWithLeaders(leaders), { ownTeam: carp });
  assert.deepEqual(
    days.map((entry) => [entry.index, entry.kind]),
    [
      [15, 'ownFirst'],
      [25, 'ownLost'],
      [39, 'final'],
    ],
  );
  assert.equal(days[0]!.caption, '広島、首位浮上！');
  assert.equal(days[1]!.caption, '広島、首位陥落。巨人が首位に');
  for (let index = 1; index < days.length; index += 1)
    assert.ok(days[index]!.index - days[index - 1]!.index >= REPLAY_PAUSE_SPACING);
});

test('the clinch and the latest day always stay, and the pauses are capped', () => {
  // The lead changes hands every 4 days for a long season.
  const rotation = [giants, tigers, baystars, dragons, swallows];
  const leaders = Array.from(
    { length: 140 },
    (_, index) => rotation[Math.floor(index / 4) % rotation.length]!,
  );
  const frames = framesWithLeaders(leaders);
  const clinch = { team: leaders[130]!, date: frames[130]!.date };
  const days = raceReplayKeyDays(frames, { ownTeam: carp, clinch, complete: true });
  const tail = days.slice(-2);
  assert.deepEqual(
    tail.map((entry) => entry.kind),
    ['clinch', 'final'],
  );
  assert.equal(tail[1]!.caption, '最終順位');
  assert.match(tail[0]!.caption, /リーグ優勝を決める$/);
  assert.ok(days.length - 2 <= REPLAY_MAX_PAUSES);
  assert.ok(days.every((entry) => entry.index >= REPLAY_OPENING_DAYS));
  // The clinch on the latest day is a single stop.
  const atEnd = raceReplayKeyDays(frames, {
    ownTeam: leaders[139]!,
    clinch: { team: leaders[139]!, date: frames[139]!.date },
    complete: true,
  });
  assert.equal(atEnd.at(-1)!.kind, 'clinch');
  assert.equal(atEnd.at(-1)!.caption, `${TINFO[leaders[139]!].press}、リーグ優勝決定！`);
  assert.equal(atEnd.filter((entry) => entry.index === 139).length, 1);
});

test('an unfinished season ends the replay on the latest day', () => {
  const frames = framesWithLeaders([giants, giants, giants]);
  const days = raceReplayKeyDays(frames, { ownTeam: carp });
  assert.deepEqual(
    days.map((entry) => entry.caption),
    ['4月3日時点の順位'],
  );
  assert.deepEqual(raceReplayKeyDays([], { ownTeam: carp }), []);
});

test('the clinch is found for the club that has clinched, and only then', () => {
  // Each pair meets twice; the giants win every game they play, the rest split.
  const pairs = CENTRAL.flatMap((home, index) =>
    CENTRAL.slice(index + 1).map((away) => [home, away] as const),
  );
  const schedule = pairs.flatMap(([home, away], index) => {
    const giantsGame = home === giants || away === giants;
    const score = (first: boolean): [number, number] =>
      giantsGame ? (home === giants ? [5, 1] : [1, 5]) : first ? [3, 2] : [2, 3];
    return [
      game(day('2026-04-01', index), home, away, score(true)),
      game(
        day('2026-04-01', index + pairs.length),
        away,
        home,
        score(false).reverse() as [number, number],
      ),
    ];
  });
  const clinch = replayClinch(schedule, CENTRAL);
  assert.equal(clinch?.team, giants);
  assert.ok(clinch && clinch.date <= schedule.at(-1)!.date);
  const early = schedule.map((entry, index) =>
    index < 6 ? entry : { ...entry, played: false, hs: null, as: null },
  );
  assert.equal(replayClinch(early, CENTRAL), null);
});

test('a full season replays in 20 to 30 seconds, a short one in less', () => {
  for (const frames of [120, 140, 150, 170])
    for (let pauses = 0; pauses <= REPLAY_MAX_PAUSES + 1; pauses += 1) {
      const total = replayDurationMs(frames, pauses);
      assert.ok(total >= 20_000 && total <= 30_000, `${frames} days, ${pauses} pauses: ${total}`);
    }
  for (const frames of [2, 10, 40]) assert.ok(replayDurationMs(frames, 2) <= 30_000);
  for (const frames of [2, 10, 140, 400]) {
    const step = replayStepMs(frames, 3);
    assert.ok(step >= REPLAY_STEP_MIN_MS && step <= REPLAY_STEP_MAX_MS);
  }
});

// --- I1: 天王山 ------------------------------------------------------------------------

/**
 * The standings so far (giants first, tigers `gap` behind, the rest well back) and the
 * fixtures still to play from `from`: the giants meet `others` first, then the tigers for
 * three games, then `after` more games against the others.
 */
function race({
  gap,
  from,
  before = 2,
  after = 10,
  clinched = false,
}: {
  gap: number;
  from: string;
  before?: number;
  after?: number;
  clinched?: boolean;
}) {
  const played: ScheduleGame[] = [];
  const result = (home: TeamKey, away: TeamKey, homeWins: boolean, date: string) =>
    played.push(game(date, home, away, homeWins ? [4, 1] : [1, 4]));
  // Ten wins each for the top two over the bottom four, then the gap.
  const bottom = [baystars, dragons, carp, swallows];
  for (let index = 0; index < 10; index += 1) {
    result(giants, bottom[index % 4]!, true, day('2026-04-01', index));
    result(tigers, bottom[(index + 1) % 4]!, true, day('2026-04-01', index));
  }
  for (let index = 0; index < gap * 2; index += 1)
    result(tigers, bottom[index % 4]!, false, day('2026-05-01', index));
  if (clinched)
    for (let index = 0; index < 40; index += 1)
      result(giants, bottom[index % 4]!, true, day('2026-06-01', index));
  const upcoming: ScheduleGame[] = [];
  let date = 0;
  for (let index = 0; index < before; index += 1)
    upcoming.push(game(day(from, date++), giants, bottom[index % 4]!));
  const showdown = [0, 1, 2].map(() => game(day(from, date++), giants, tigers));
  upcoming.push(...showdown);
  for (let index = 0; index < after; index += 1)
    upcoming.push(game(day(from, date++), bottom[index % 4]!, giants));
  // The tigers' own games on the days the giants play the others.
  for (let index = 0; index < before + after; index += 1)
    upcoming.push(game(day(from, index), tigers, bottom[(index + 2) % 4]!));
  const schedule = [...played, ...upcoming];
  return { schedule, standings: calcStandings(schedule), showdown };
}

test('the top two meeting in September within three games is a 天王山', () => {
  const { schedule, standings, showdown } = race({ gap: 1.5, from: '2026-09-10' });
  const found = findShowdowns(schedule, standings, CENTRAL);
  assert.equal(found.length, 1);
  assert.equal(found[0]!.leader, giants);
  assert.equal(found[0]!.second, tigers);
  assert.equal(found[0]!.gap, 1.5);
  assert.deepEqual(
    found[0]!.games.map((entry) => entry.id),
    showdown.map((entry) => entry.id),
  );
  assert.equal(found[0]!.nextDate, showdown[0]!.date);
  // Two games before it: within the next three, so it is announced now.
  assert.ok(2 < SHOWDOWN_LOOKAHEAD_GAMES);
  assert.equal(imminentShowdown(schedule, standings, CENTRAL)?.nextDate, showdown[0]!.date);
  assert.equal(found[0]!.imminent, true);
});

test('further off it is marked but not announced yet', () => {
  const { schedule, standings } = race({ gap: 1, from: '2026-09-01', before: 6 });
  const [found] = findShowdowns(schedule, standings, CENTRAL);
  assert.equal(found?.imminent, false);
  assert.equal(imminentShowdown(schedule, standings, CENTRAL), null);
  assert.equal(showdownGameIds(schedule, standings, CENTRAL, giants).size, 3);
  assert.equal(showdownGameIds(schedule, standings, CENTRAL, tigers).size, 3);
  // Not a top-two club: none of its games are marked.
  assert.equal(showdownGameIds(schedule, standings, CENTRAL, carp).size, 0);
});

test('too wide a gap, too early, or a race already decided is no 天王山', () => {
  const wide = race({ gap: SHOWDOWN_MAX_GAP + 0.5, from: '2026-09-10' });
  assert.deepEqual(findShowdowns(wide.schedule, wide.standings, CENTRAL), []);
  const atLimit = race({ gap: SHOWDOWN_MAX_GAP, from: '2026-09-10' });
  assert.equal(findShowdowns(atLimit.schedule, atLimit.standings, CENTRAL).length, 1);
  // June with plenty of games left.
  const june = race({ gap: 1, from: '2026-06-10', after: SHOWDOWN_FROM_REMAINING + 5 });
  assert.deepEqual(findShowdowns(june.schedule, june.standings, CENTRAL), []);
  // July, but with the season nearly over for both clubs.
  const july = race({ gap: 1, from: '2026-07-10', after: SHOWDOWN_FROM_REMAINING - 10 });
  assert.equal(findShowdowns(july.schedule, july.standings, CENTRAL).length, 1);
  // Before a game is played there is no race to speak of.
  const fresh = race({ gap: 0, from: '2026-09-10' });
  const unplayed = fresh.schedule.filter((entry) => !entry.played);
  assert.deepEqual(findShowdowns(unplayed, calcStandings(unplayed), CENTRAL), []);
});

test('a series already under way is still the 天王山 until it is over', () => {
  const { schedule, showdown } = race({ gap: 1, from: '2026-09-10', before: 0 });
  const first = schedule.findIndex((entry) => entry.id === showdown[0]!.id);
  const started = schedule.map((entry, index) =>
    index === first ? { ...entry, played: true, hs: 1, as: 4 } : entry,
  );
  const [found] = findShowdowns(started, calcStandings(started), CENTRAL);
  assert.equal(found?.played, 1);
  assert.equal(found?.imminent, true);
  assert.equal(found?.nextDate, showdown[1]!.date);
});

test("the banner's collision is remembered per world and series, whichever club leads", () => {
  const { schedule, standings } = race({ gap: 1, from: '2026-09-10' });
  const [found] = findShowdowns(schedule, standings, CENTRAL);
  assert.ok(found);
  assert.equal(showdownSeenKey('', found), null);
  const key = showdownSeenKey('w1', found);
  assert.match(key ?? '', /^w1:showdown:2026-09-1\d:/);
  assert.equal(
    showdownSeenKey('w1', { ...found, leader: found.second, second: found.leader }),
    key,
  );
  assert.notEqual(showdownSeenKey('w2', found), key);
});

// --- I3: the postseason series' opening card ---------------------------------------

function series(
  id: PostseasonSeriesId,
  first: TeamKey,
  second: TeamKey,
  { played = 0, advantage = 0, finished = false, bestOf = 7 } = {},
): PostseasonSeries {
  return {
    id,
    first,
    second,
    bestOf,
    advantage,
    startDate: '2026-10-10',
    firstWins: advantage,
    secondWins: 0,
    winner: finished ? first : null,
    finished,
    games: Array.from({ length: played }, () => ({}) as PostseasonSeries['games'][number]),
    narrativeEvents: [],
  };
}

const october = (entries: PostseasonSeries[], year = 2026): PostseasonState => ({
  year,
  central: [giants, tigers, baystars],
  pacific: ['hawks', 'eagles', 'marines'],
  series: Object.fromEntries(entries.map((entry) => [entry.id, entry])),
});

test("the opening card is for the user's club's series, else only the Japan Series", () => {
  const firstStages = october([
    series('centralFirst', tigers, baystars, { bestOf: 3 }),
    series('pacificFirst', 'eagles', 'marines', { bestOf: 3 }),
  ]);
  assert.equal(seriesToOpen(firstStages, baystars)?.id, 'centralFirst');
  assert.equal(seriesToOpen(firstStages, 'marines')?.id, 'pacificFirst');
  // The league champion waits for the Final Stage; a club out of it sees no First Stage card.
  assert.equal(seriesToOpen(firstStages, giants), null);
  assert.equal(seriesToOpen(firstStages, carp), null);
  assert.equal(seriesToOpen(firstStages, null), null);
  // Once a game is played it is under way: no card.
  const started = october([series('centralFirst', tigers, baystars, { bestOf: 3, played: 1 })]);
  assert.equal(seriesToOpen(started, baystars), null);
  const japan = october([
    series('centralFinal', giants, tigers, { finished: true, played: 4, advantage: 1 }),
    series('pacificFinal', 'hawks', 'eagles', { finished: true, played: 4, advantage: 1 }),
    series('japanSeries', giants, 'hawks'),
  ]);
  assert.equal(seriesToOpen(japan, carp)?.id, 'japanSeries');
  assert.equal(seriesToOpen(japan, giants)?.id, 'japanSeries');
});

test('the card names the stage, the seeds, the format and the advantage', () => {
  const state = october([]);
  const first = seriesOpeningCopy(
    series('centralFirst', tigers, baystars, { bestOf: 3 }),
    state,
    baystars,
  );
  assert.equal(first.title, 'CSファーストステージ 開幕');
  assert.equal(first.eyebrow, '2026年 セ・リーグ クライマックスシリーズ');
  assert.deepEqual(
    first.sides.map((side) => side.seed),
    ['2位', '3位'],
  );
  assert.equal(first.own, true);
  assert.ok(first.terms.includes('先に2勝でファイナルステージ進出'));
  assert.ok(first.terms.some((term) => term.startsWith('全試合 阪神の本拠地')));

  const final = seriesOpeningCopy(
    series('centralFinal', giants, tigers, { advantage: 1 }),
    state,
    carp,
  );
  assert.equal(final.title, 'CSファイナルステージ 開幕');
  assert.deepEqual(
    final.sides.map((side) => side.seed),
    ['リーグ優勝', '2位'],
  );
  assert.equal(final.terms[0], '巨人に1勝のアドバンテージ');
  assert.equal(final.own, false);

  // 2-3-2: the Central League's champion opens at home in even years, the Pacific's in odd.
  const even = seriesOpeningCopy(series('japanSeries', giants, 'hawks'), state, giants);
  assert.equal(even.title, '日本シリーズ 開幕');
  assert.deepEqual(
    even.sides.map((side) => side.seed),
    ['セ・リーグ代表', 'パ・リーグ代表'],
  );
  assert.match(even.terms[1]!, /^第1・2・6・7戦は巨人の本拠地/);
  const odd = seriesOpeningCopy(series('japanSeries', giants, 'hawks'), october([], 2027), null);
  assert.ok(odd.terms[1]!.startsWith(`第1・2・6・7戦は${TINFO.hawks.ab}の本拠地`));
});

// --- I3 / I4: shown once per world ------------------------------------------------

test('each overlay is remembered under its own key, per world and year', () => {
  clearSessionPreferences();
  assert.equal(seriesOpeningKey('', 2026, 'japanSeries'), null);
  assert.equal(springOpeningKey('', 2027), null);
  assert.equal(springOpeningKey('w1', Number.NaN), null);
  const key = seriesOpeningKey('w1', 2026, 'japanSeries')!;
  assert.notEqual(key, seriesOpeningKey('w1', 2027, 'japanSeries'));
  assert.notEqual(key, seriesOpeningKey('w2', 2026, 'japanSeries'));
  assert.notEqual(key, seriesOpeningKey('w1', 2026, 'centralFinal'));
  assert.equal(momentSeen(key), false);
  rememberMoment(key);
  rememberMoment(key);
  assert.equal(momentSeen(key), true);
  assert.equal(momentSeen(seriesOpeningKey('w2', 2026, 'japanSeries')!), false);
  clearSessionPreferences();
});

test('球春到来 waits for its world and season, and plays once', () => {
  clearSessionPreferences();
  assert.equal(pendingSpringOpening('w1', 2027), null);
  queueSpringOpening({ worldId: 'w1', year: 2027, risers: [] });
  assert.equal(pendingSpringOpening('w2', 2027), null);
  assert.equal(pendingSpringOpening('w1', 2028), null);
  assert.deepEqual(pendingSpringOpening('w1', 2027), { worldId: 'w1', year: 2027, risers: [] });
  rememberMoment(springOpeningKey('w1', 2027)!);
  assert.equal(pendingSpringOpening('w1', 2027), null);
  clearSessionPreferences();
});

test('a stored spring record is read back only as one', () => {
  assert.equal(parseSpringOpening(null), null);
  assert.equal(parseSpringOpening('w1'), null);
  assert.equal(parseSpringOpening({ worldId: '', year: 2027 }), null);
  assert.equal(parseSpringOpening({ worldId: 'w1', year: '2027' }), null);
  const riser = { id: 'p1', name: '山田', pos: '投手', age: 24, ovr: 61, gain: 5 };
  assert.deepEqual(
    parseSpringOpening({ worldId: 'w1', year: 2027, risers: [riser, { id: 3 }, 'x'] }),
    { worldId: 'w1', year: 2027, risers: [riser] },
  );
  assert.deepEqual(parseSpringOpening({ worldId: 'w1', year: 2027 })?.risers, []);
});

test('the winter risers are the players who gained most, and only real gains', () => {
  const team = initTeams()[giants];
  const before = [...team.pitchers, ...team.fielders];
  const boost = (player: Player, amount: number): Player => ({
    ...player,
    p: Object.fromEntries(
      Object.entries(player.p).map(([key, value]) => [
        key,
        typeof value === 'number' ? value + amount : value,
      ]),
    ) as Player['p'],
  });
  const [big, small, worse] = [team.fielders[0]!, team.pitchers[0]!, team.fielders[1]!];
  const newcomer = { ...boost(team.fielders[2]!, 20), id: 'rookie' };
  const after = {
    pitchers: team.pitchers.map((player) => (player.id === small.id ? boost(player, 3) : player)),
    fielders: [
      ...team.fielders.map((player) =>
        player.id === big.id
          ? boost(player, 12)
          : player.id === worse.id
            ? boost(player, -8)
            : player,
      ),
      newcomer,
    ],
  };
  const risers = springRisers(before, after);
  assert.deepEqual(
    risers.map((riser) => riser.id),
    [big.id, small.id],
  );
  assert.ok(risers[0]!.gain! > risers[1]!.gain! && risers[1]!.gain! > 0);
  assert.equal(risers[1]!.pos, '投手');
  assert.equal(
    risers[0]!.ovr,
    displayOVR(after.fielders[0], after.fielders[0]!.pos),
    'the OVR the lists show',
  );
  // Nobody grew: nobody to name.
  assert.deepEqual(springRisers(before, team), []);
});

test('without risers the card names the best young players', () => {
  const team = initTeams()[tigers];
  const prospects = springProspects(team);
  assert.ok(prospects.length > 0 && prospects.length <= 3);
  assert.ok(
    prospects.every((entry) => entry.age <= SPRING_PROSPECT_AGE && entry.gain === undefined),
  );
  for (let index = 1; index < prospects.length; index += 1)
    assert.ok(prospects[index - 1]!.ovr >= prospects[index]!.ovr);
});

// --- Fewer effects ------------------------------------------------------------------

test('every season-moments animation stands still when effects are reduced', () => {
  const css = readFileSync(join(root, 'src/styles/season-moments.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  const firstReduced = css.indexOf(":root[data-effects='reduced']");
  assert.ok(firstReduced > 0);
  const main = css.slice(0, firstReduced);
  const reduced = css.slice(firstReduced);
  const media = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  const moving = new Set<string>();
  for (const block of main.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\b(animation|transition)\s*:/.test(block[2]!)) continue;
    for (const selector of block[1]!.split(',')) moving.add(selector.trim());
  }
  assert.ok(moving.size >= 20);
  for (const selector of moving) {
    assert.ok(
      reduced.includes(`:root[data-effects='reduced'] ${selector}`),
      `${selector} is still under data-effects='reduced'`,
    );
    assert.ok(media.includes(selector), `${selector} is still under prefers-reduced-motion`);
  }
  // Nothing here loops: the only endless motion is SeasonDrift's (transform only).
  assert.doesNotMatch(css, /\binfinite\b/);
});
