import assert from 'node:assert/strict';
import test from 'node:test';

import {
  assignAllActiveRosters,
  calcStandings,
  configureRandom,
  generateSchedule,
  initTeams,
  recommendedLineup,
  resetRandom,
} from '../src/engine';
import type { GameBoxScore, TeamKey } from '../src/engine';
import type { NarrativeEvent } from '../src/narrative/types';
import {
  GAME_NOTICE_LIMIT,
  createGameDigestNotice,
  createInjuryNotices,
  isGameDigestNotice,
  mergeNotices,
  orderAdvanceNotices,
} from '../src/state/notices';
import { applySkip, initialState, type RuntimeState } from '../src/state/runtime';
import type { Notice } from '../src/state/storage';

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

function openingState(): RuntimeState {
  const teams = assignAllActiveRosters(initTeams());
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  return {
    ...initialState,
    worldId: 'notice-test',
    loading: false,
    screen: 'season',
    teams,
    playerTeam: 'giants',
    viewTeam: 'giants',
    lineup: recommendedLineup(teams.giants),
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
  };
}

const notice = (id: string, kind: Notice['kind'], extra: Partial<Notice> = {}): Notice => ({
  id,
  kind,
  title: id,
  body: '',
  ...extra,
});

test('a month skip folds its game results into one digest listed after the other news', () => {
  configureRandom(mulberry32(11), () => Date.UTC(2026, 0, 1));
  try {
    const after = applySkip(openingState(), 'month');
    const added = after.notices;
    const games = added.filter((entry) => entry.kind === 'game');
    assert.equal(games.length, 1, 'one game notice for the whole skip');
    const digest = games[0]!;
    assert.ok(isGameDigestNotice(digest));
    const own = after.season.schedule.filter(
      (game) => game.played && (game.homeKey === 'giants' || game.awayKey === 'giants'),
    );
    const record = after.standings.giants;
    assert.match(
      digest.title,
      new RegExp(
        `^\\d+/\\d+〜\\d+/\\d+ ${record.w}勝${record.l}敗(${record.d}分)?（現在${record.rank}位）$`,
      ),
    );
    assert.match(digest.body, new RegExp(`^${own.length}試合を消化`));
    const lastDate = own
      .map((game) => game.date)
      .sort()
      .at(-1);
    assert.equal(digest.date, lastDate, 'the digest is dated by the last game');
    assert.equal(added.at(-1)?.id, digest.id, 'the digest comes after every other notice');
    if (digest.gameId) assert.ok(after.gameBoxScores[digest.gameId], 'its game has a box score');
  } finally {
    resetRandom();
  }
});

test('one game keeps its own result notice', () => {
  configureRandom(mulberry32(12), () => Date.UTC(2026, 0, 1));
  try {
    const after = applySkip(openingState(), 'next');
    const games = after.notices.filter((entry) => entry.kind === 'game');
    assert.ok(games.length >= 1);
    assert.ok(games.every((entry) => !isGameDigestNotice(entry) && entry.gameId));
  } finally {
    resetRandom();
  }
});

test('game results have their own cap and never push other notices out', () => {
  const others = Array.from({ length: 6 }, (_, index) => notice(`other-${index}`, 'achievement'));
  let notices: Notice[] = [...others];
  for (let game = 0; game < 30; game += 1)
    notices = mergeNotices(notices, [notice(`game:${game}`, 'game')]);
  assert.equal(notices.filter((entry) => entry.kind === 'game').length, GAME_NOTICE_LIMIT);
  assert.deepEqual(
    notices.filter((entry) => entry.kind === 'game').map((entry) => entry.id),
    ['game:29', 'game:28', 'game:27', 'game:26', 'game:25'],
    'the newest results stay',
  );
  for (const other of others)
    assert.ok(
      notices.some((entry) => entry.id === other.id),
      `${other.id} is kept`,
    );
});

test('an advance lists race, lineup, own development and injuries, records, 交流戦, then games', () => {
  const ordered = orderAdvanceNotices({
    playerTeam: 'giants',
    favorites: ['fav-1'],
    race: [notice('race', 'race', { teamKey: 'giants' })],
    lineupRepair: notice('lineup', 'system', { teamKey: 'giants' }),
    development: [notice('awakening', 'awakening', { teamKey: 'giants' })],
    injuries: [notice('injury', 'system', { teamKey: 'giants' })],
    achievements: [
      notice('own-record', 'achievement', { teamKey: 'giants' }),
      notice('other-record', 'achievement', { teamKey: 'tigers', playerId: 'x' }),
      notice('favorite-record', 'achievement', { teamKey: 'carp', playerId: 'fav-1' }),
    ],
    interleague: notice('interleague', 'race', { teamKey: 'hawks' }),
    games: [notice('game:1', 'game'), notice('game:2', 'game')],
    digest: notice('games:1:2', 'game'),
  });
  assert.deepEqual(
    ordered.map((entry) => entry.id),
    [
      'race',
      'lineup',
      'awakening',
      'injury',
      'own-record',
      'favorite-record',
      'interleague',
      'games:1:2',
    ],
  );
  const single = orderAdvanceNotices({
    playerTeam: 'giants',
    favorites: [],
    race: [],
    lineupRepair: null,
    development: [],
    injuries: [],
    achievements: [],
    interleague: null,
    games: [notice('game:1', 'game'), notice('game:2', 'game')],
    digest: null,
  });
  assert.deepEqual(
    single.map((entry) => entry.id),
    ['game:2', 'game:1'],
    'newest game first',
  );
});

test('the digest leads with the best own-club play and says where the club stands', () => {
  const box = (
    gameId: string,
    date: string,
    homeKey: TeamKey,
    awayKey: TeamKey,
    homeScore: number,
    awayScore: number,
    notableEvents: GameBoxScore['notableEvents'] = [],
  ) =>
    ({
      gameId,
      date,
      homeKey,
      awayKey,
      homeScore,
      awayScore,
      notableEvents,
    }) as GameBoxScore;
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
  const standings = calcStandings(schedule);
  standings.giants = { ...standings.giants, w: 2, l: 1, d: 1, rank: 2, gb: '1.5' };
  standings.tigers = { ...standings.tigers, rank: 1, gb: '-' };
  const digest = createGameDigestNotice(
    [
      box('g1', '2026-05-01', 'giants', 'tigers', 3, 2, [
        { type: 'hr', teamKey: 'giants', description: '山田、3号本塁打' },
      ]),
      box('g2', '2026-05-02', 'giants', 'tigers', 1, 0, [
        { type: 'shutout', teamKey: 'giants', description: '佐藤、完封勝利' },
      ]),
      box('g3', '2026-05-03', 'carp', 'giants', 2, 1, [
        { type: 'walkoff', teamKey: 'carp', description: '鈴木、サヨナラ打' },
      ]),
      box('g4', '2026-05-04', 'giants', 'carp', 2, 2),
      box('x1', '2026-05-04', 'hawks', 'lions', 9, 0),
    ],
    'giants',
    standings,
  );
  assert.ok(digest);
  assert.equal(digest.title, '5/1〜5/4 2勝1敗1分（現在2位）');
  assert.equal(digest.body, '4試合を消化し、首位阪神と1.5差。注目：佐藤、完封勝利（5/2）');
  assert.equal(digest.gameId, 'g2');
  assert.equal(digest.tone, 'good');
  assert.equal(
    createGameDigestNotice([box('d1', '2026-05-05', 'giants', 'carp', 1, 0)], 'giants', standings),
    null,
    'a single game keeps its own notice',
  );
});

test('injury notices cover the user players still out when the advance ends', () => {
  configureRandom(mulberry32(13), () => Date.UTC(2026, 0, 1));
  try {
    const team = assignAllActiveRosters(initTeams()).giants;
    const [stillOut, healed] = team.fielders;
    const injured = {
      ...team,
      fielders: team.fielders.map((player) =>
        player.id === stillOut!.id ? { ...player, injuryDays: 9 } : player,
      ),
    };
    const event = (playerId: string, name: string, teamKey: TeamKey): NarrativeEvent => ({
      type: 'injury',
      id: `injury:2026:g:${playerId}`,
      year: 2026,
      date: '2026-05-03',
      teamKey,
      playerId,
      playerName: name,
      days: 12,
      severity: 'mid',
    });
    const notices = createInjuryNotices(
      [
        event(stillOut!.id, stillOut!.name, 'giants'),
        event(healed!.id, healed!.name, 'giants'),
        event('other', '他球団 選手', 'tigers'),
      ],
      injured,
    );
    assert.equal(notices.length, 1);
    assert.equal(notices[0]!.playerId, stillOut!.id);
    assert.equal(notices[0]!.title, `故障で離脱：${stillOut!.name}`);
    assert.match(notices[0]!.body, /^5\/3に負傷。復帰まであと9試合の見込みです。$/);
  } finally {
    resetRandom();
  }
});

test("within a kind, an advance lists the newest first (a month's skip found them oldest first)", () => {
  const ordered = orderAdvanceNotices({
    playerTeam: 'giants',
    favorites: [],
    race: [],
    lineupRepair: null,
    development: [],
    injuries: [],
    achievements: [
      notice('april-2', 'achievement', { teamKey: 'giants', date: '2026-04-02' }),
      notice('april-11', 'achievement', { teamKey: 'giants', date: '2026-04-11' }),
      notice('undated', 'achievement', { teamKey: 'giants' }),
      notice('april-7', 'achievement', { teamKey: 'giants', date: '2026-04-07' }),
    ],
    interleague: null,
    games: [],
    digest: notice('games:1:2', 'game', { date: '2026-04-27' }),
  });
  assert.deepEqual(
    ordered.map((entry) => entry.id),
    ['undated', 'april-11', 'april-7', 'april-2', 'games:1:2'],
  );
});
