// 8a: シーズンの総括. When the regular season is over and again when October ends for the
// user's club, the season is summed up: the goal against the result and the owner's word
// on it (not 「目標の達成を期待している」 as if the season were still to play), the club's
// MVP and a young player to watch, the season's moments, and a line to next season.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  createBatterStats,
  generateSchedule,
  initTeams,
  recommendedLineup,
  resetRandom,
  type AchievementEvent,
  type PostseasonSeries,
  type PostseasonState,
  type ScheduleGame,
  type TeamKey,
} from '../src/engine';
import { buildNextSeasonLine, buildSeasonEndOwnerQuote } from '../src/presentation/prose';
import { initialState, type RuntimeState } from '../src/state/runtime';
import { buildSeasonRecap, clubOctober } from '../src/state/seasonRecap';
import { SeasonRecapPanel } from '../src/components/widgets/SeasonRecapPanel';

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

// The test runner compiles the app's JSX to React.createElement (Vite uses the automatic
// runtime), so React is put where the compiled component looks for it.
(globalThis as { React?: typeof React }).React = React;

const TEAM: TeamKey = 'giants';

/** A finished season (every game marked played, the user's club winning each), with the
 * owner's goal set. */
function finishedSeason(targetRank: number): RuntimeState {
  configureRandom(mulberry32(8301), () => Date.UTC(2026, 0, 1));
  try {
    const teams = assignAllActiveRosters(initTeams());
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map(
      (game): ScheduleGame => {
        const userHome = game.homeKey === TEAM;
        const homeWins = game.homeKey === TEAM || game.awayKey === TEAM ? userHome : true;
        return { ...game, played: true, hs: homeWins ? 4 : 1, as: homeWins ? 1 : 4 };
      },
    );
    return {
      ...initialState,
      worldId: 'recap-world',
      loading: false,
      screen: 'season',
      teams,
      playerTeam: TEAM,
      viewTeam: TEAM,
      lineup: recommendedLineup(teams[TEAM]),
      season: { year: 2026, schedule },
      standings: calcStandings(schedule),
      manager: {
        ...initialState.manager,
        trust: 60,
        expectation: { year: 2026, targetRank, label: `${targetRank}位以内`, strengthRank: 3 },
      },
    };
  } finally {
    resetRandom();
  }
}

const series = (
  id: PostseasonSeries['id'],
  first: TeamKey,
  second: TeamKey,
  winner: TeamKey | null,
): PostseasonSeries =>
  ({
    id,
    first,
    second,
    bestOf: 3,
    advantage: 0,
    startDate: '2026-10-10',
    finished: winner !== null,
    winner,
    firstWins: winner === first ? 2 : 0,
    secondWins: winner === second ? 2 : 0,
    ties: 0,
    games: [],
  }) as unknown as PostseasonSeries;

const postseasonWith = (
  entries: Partial<Record<PostseasonSeries['id'], PostseasonSeries>>,
): PostseasonState => ({
  year: 2026,
  central: ['giants', 'tigers', 'carp'],
  pacific: ['hawks', 'fighters', 'marines'],
  series: entries,
});

test('the owner answers the goal and October, not the season still to play', () => {
  const base = { year: 2026, teamKey: TEAM, trust: 60 } as const;
  const ahead = buildSeasonEndOwnerQuote({
    ...base,
    rank: 2,
    goal: { label: '3位以内', met: true },
    october: null,
  });
  assert.match(ahead, /^オーナー「/);
  assert.doesNotMatch(ahead, /期待している。現場の采配/);
  assert.match(ahead, /3位以内|短期決戦|頂点/);

  const lost = buildSeasonEndOwnerQuote({
    ...base,
    rank: 3,
    goal: { label: '3位以内', met: true },
    october: 'firstStage',
  });
  assert.match(lost, /CSファーストステージ/);

  const missed = buildSeasonEndOwnerQuote({
    ...base,
    rank: 5,
    goal: { label: 'Aクラス', met: false },
    october: 'none',
  });
  assert.match(missed, /5位/);
  const missedShaky = buildSeasonEndOwnerQuote({
    ...base,
    trust: 20,
    rank: 6,
    goal: { label: 'Aクラス', met: false },
    october: 'none',
  });
  assert.match(missedShaky, /かばいきれない/);
  // Deterministic: the same season, the same words.
  assert.equal(
    buildSeasonEndOwnerQuote({
      ...base,
      rank: 5,
      goal: { label: 'Aクラス', met: false },
      october: 'none',
    }),
    missed,
  );

  const line = buildNextSeasonLine({
    year: 2026,
    teamKey: TEAM,
    goalMet: false,
    october: 'none',
    rising: { name: '若手 太郎', age: 21 },
  });
  assert.match(line, /^2027年へ：/);
  assert.match(line, /若手 太郎（21歳）/);
});

test('how far October took the club', () => {
  const none = { postseason: null, championHistory: [] };
  assert.equal(clubOctober(none, 2026, TEAM, 4), 'none');
  assert.equal(clubOctober(none, 2026, TEAM, 2), null, 'to play');
  const lostFirst = {
    postseason: postseasonWith({ centralFirst: series('centralFirst', 'tigers', TEAM, 'tigers') }),
    championHistory: [],
  };
  assert.equal(clubOctober(lostFirst, 2026, TEAM, 3), 'firstStage');
  const wonFirst = {
    postseason: postseasonWith({
      centralFirst: series('centralFirst', 'tigers', TEAM, TEAM),
      centralFinal: series('centralFinal', 'carp', TEAM, null),
    }),
    championHistory: [],
  };
  assert.equal(clubOctober(wonFirst, 2026, TEAM, 3), null, 'still playing');
  const lostFinal = {
    postseason: postseasonWith({
      centralFinal: series('centralFinal', TEAM, 'carp', 'carp'),
    }),
    championHistory: [],
  };
  assert.equal(clubOctober(lostFinal, 2026, TEAM, 1), 'final');
  const champion = {
    postseason: postseasonWith({ japanSeries: series('japanSeries', TEAM, 'hawks', TEAM) }),
    championHistory: [],
  };
  assert.equal(clubOctober(champion, 2026, TEAM, 1), 'champion');
});

test('the summary sums up a finished season', () => {
  const state = finishedSeason(3);
  const cleanup = state.lineup[3]!;
  const feat: AchievementEvent = {
    id: 'feat:test',
    kind: 'feat',
    playerId: cleanup.id,
    playerName: cleanup.name,
    teamKey: TEAM,
    metricLabel: 'サイクル安打',
    value: 1,
    year: 2026,
    date: '2026-06-12',
  };
  const recap = buildSeasonRecap({
    ...state,
    leagueAccumulated: {
      [cleanup.id]: {
        ...createBatterStats(cleanup.name),
        g: 143,
        pa: 600,
        ab: 520,
        h: 170,
        d: 30,
        hr: 40,
        rbi: 110,
        bb: 70,
      },
    },
    achievementHistory: [feat],
  })!;
  assert.ok(recap, 'the season is over');
  assert.equal(recap.place, 'リーグ優勝');
  assert.deepEqual(recap.goal, { label: '3位以内', met: true });
  assert.equal(recap.october, null, 'October still to play');
  assert.match(recap.ownerQuote, /^オーナー「/);
  assert.equal(recap.mvp?.playerId, cleanup.id);
  assert.match(recap.mvp!.summary, /40本 110打点/);
  // The clinch and the feat, oldest first, dated.
  // The feat (6月12日) and then the clinch, oldest first.
  assert.deepEqual(
    recap.highlights.map((moment) => moment.text),
    [`${cleanup.name} サイクル安打達成`, 'リーグ優勝が決まる'],
  );
  assert.equal(recap.highlights[0]?.date, '6月12日');
  assert.ok(recap.highlights.every((moment) => /^\d+月\d+日$/.test(moment.date)));
  assert.match(recap.nextSeason, /^2027年へ：/);

  const html = renderToStaticMarkup(createElement(SeasonRecapPanel, { recap }));
  assert.match(html, /チームMVP/);
  assert.match(html, new RegExp(cleanup.name));
  assert.match(html, /今季の名場面/);
  assert.match(html, /2027年へ/);
});

test('no summary while the club still has games to play', () => {
  const state = finishedSeason(3);
  const schedule = state.season.schedule.map((game, index) =>
    index === state.season.schedule.length - 1
      ? { ...game, played: false, hs: null, as: null }
      : game,
  );
  assert.equal(buildSeasonRecap({ ...state, season: { ...state.season, schedule } }), null);
});
