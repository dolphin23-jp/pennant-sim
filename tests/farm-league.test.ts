// 二軍戦 and the 出場選手登録: the farm games a season plays day by day, the rehab a long
// injury calls for, the ten days a player sent down waits, and what the farm feeds (the CPU's
// call-ups, growth, the save).
import assert from 'node:assert/strict';
import test from 'node:test';

import { ACTIVE_ROSTER_BALANCE, FARM_BALANCE, PLAYER_DEVELOPMENT_BALANCE } from '../src/data';
import {
  applyPostGamePlayerEvents,
  assignActiveRoster,
  assignAllActiveRosters,
  calcOVR,
  configureRandom,
  copyFarmLedger,
  emptyFarmLedger,
  farmFormBonus,
  farmPlayerLine,
  generateSchedule,
  initTeams,
  playFarmDay,
  playingTimeGrowthMultiplier,
  random,
  registrationOpensOn,
  resetRandom,
  restPlayerOverWinter,
  rosterMoveDate,
  seededRandom,
  swapActiveRoster,
  toggleActiveRoster,
  createBatterStats,
  type FarmBattingLine,
  type FarmLedger,
  type FarmPitchingLine,
  type Player,
  type Team,
  type Teams,
} from '../src/engine';
import { migrateSaveData } from '../src/state/storage';

function withSeed<T>(seed: number, run: () => T): T {
  configureRandom(seededRandom(seed), () => Date.UTC(2026, 0, 1));
  try {
    return run();
  } finally {
    resetRandom();
  }
}

const openingTeams = (): Teams => withSeed(4101, () => assignAllActiveRosters(initTeams()));
const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
const dates = [...new Set(schedule.map((game) => game.date))];
const gamesOn = (date: string) => schedule.filter((game) => game.date === date);

/** The farm games of the first `days` game days, as the season loop plays them. */
function playFarmDays(teams: Teams, days: number, ledger = emptyFarmLedger()): FarmLedger {
  for (const date of dates.slice(0, days)) playFarmDay(teams, gamesOn(date), ledger, date, 'w');
  return ledger;
}

const batting = (ledger: FarmLedger) =>
  Object.values(ledger.stats).filter((line): line is FarmBattingLine => line.type === 'bat');
const pitching = (ledger: FarmLedger) =>
  Object.values(ledger.stats).filter((line): line is FarmPitchingLine => line.type === 'pit');
const sum = <T>(lines: T[], pick: (line: T) => number) =>
  lines.reduce((total, line) => total + pick(line), 0);

test('a farm season: most days played, real lines, the decisions adding up', () => {
  const teams = openingTeams();
  const ledger = playFarmDays(teams, dates.length);
  const bat = batting(ledger);
  const pit = pitching(ledger);
  const starts = sum(pit, (line) => line.gs);
  const games = starts / 2;
  const firstTeamGames = schedule.length;
  assert.ok(
    games > firstTeamGames * (FARM_BALANCE.playShare - 0.05) &&
      games < firstTeamGames * (FARM_BALANCE.playShare + 0.05),
    `about ${FARM_BALANCE.playShare * 100}% of the days are played (${games} of ${firstTeamGames})`,
  );
  // Every game has a winner and a loser, or neither.
  assert.equal(
    sum(pit, (line) => line.w),
    sum(pit, (line) => line.l),
  );
  const ab = sum(bat, (line) => line.ab);
  const avg = sum(bat, (line) => line.h) / ab;
  const era = (sum(pit, (line) => line.er) * 27) / sum(pit, (line) => line.ip3);
  assert.ok(avg > 0.21 && avg < 0.3, `farm batting average ${avg.toFixed(3)}`);
  assert.ok(era > 2.4 && era < 5, `farm ERA ${era.toFixed(2)}`);
  assert.ok(sum(bat, (line) => line.hr) > 0 && sum(pit, (line) => line.sv) > 0);
  // Outs on both sides agree: what the batters made, the pitchers recorded.
  const outsMade = sum(bat, (line) => line.ab - line.h) + sum(bat, (line) => line.sf);
  assert.ok(sum(pit, (line) => line.ip3) >= outsMade, 'every out a batter made is pitched');
  // The farm's playing time is spread: dozens of players reach a few hundred PA.
  assert.ok(bat.filter((line) => line.pa >= 250).length >= 48);
  // A farm starter rests between starts.
  const busiest = Math.max(...pit.map((line) => line.gs));
  assert.ok(busiest <= Math.ceil(dates.length / FARM_BALANCE.starterRestDays) + 1);
  // Only players in the farm play there.
  const active = new Set(
    Object.values(teams)
      .flatMap((team) => [...team.pitchers, ...team.fielders])
      .filter((player) => player.activeRoster !== false)
      .map((player) => player.id),
  );
  assert.ok(Object.keys(ledger.stats).every((id) => !active.has(id)));
});

test('a farm day is played once, on its own stream, the same every time', () => {
  const day = dates[3]!;
  const first = openingTeams();
  const second = openingTeams();
  const main = (teams: Teams, farm: boolean) =>
    withSeed(9, () => {
      if (farm) playFarmDay(teams, gamesOn(day), emptyFarmLedger(), day, 'w');
      return random();
    });
  assert.equal(main(first, true), main(second, false), 'the main stream is untouched');
  const ledger = emptyFarmLedger();
  playFarmDay(openingTeams(), gamesOn(day), ledger, day, 'w');
  const again = copyFarmLedger(ledger);
  playFarmDay(openingTeams(), gamesOn(day), again, day, 'w');
  assert.deepEqual(again, ledger, 'a day already played is not played again');
  const replay = emptyFarmLedger();
  playFarmDay(openingTeams(), gamesOn(day), replay, day, 'w');
  assert.deepEqual(replay, ledger, 'the same world and day play the same games');
  const elsewhere = emptyFarmLedger();
  playFarmDay(openingTeams(), gamesOn(day), elsewhere, day, 'another world');
  assert.notDeepEqual(elsewhere.stats, ledger.stats, 'another world plays its own');
});

const farmPlayer = (team: Team, isP: boolean) =>
  (isP ? team.pitchers : team.fielders).find(
    (player) => player.activeRoster === false && player.pos !== '捕手',
  )!;

const withPlayer = (team: Team, player: Player): Team => ({
  ...team,
  pitchers: team.pitchers.map((entry) => (entry.id === player.id ? player : entry)),
  fielders: team.fielders.map((entry) => (entry.id === player.id ? player : entry)),
});

test('a long injury healed in the farm calls for rehab games, played there first', () => {
  const teams = openingTeams();
  const hurt = {
    ...farmPlayer(teams.giants, false),
    injuryDays: 1,
    injurySeverity: 'mid' as const,
  };
  const light = {
    ...farmPlayer(teams.giants, true),
    injuryDays: 1,
    injurySeverity: 'light' as const,
  };
  const injured = withPlayer(withPlayer(teams.giants, hurt), light);
  const healed = withSeed(5, () => applyPostGamePlayerEvents(injured, new Set()).team);
  const find = (team: Team, id: string) =>
    [...team.pitchers, ...team.fielders].find((player) => player.id === id)!;
  assert.equal(find(healed, hurt.id).injuryDays, 0);
  assert.equal(find(healed, hurt.id).rehabGames, FARM_BALANCE.rehabGames.mid);
  assert.equal(find(healed, light.id).rehabGames, undefined, 'a light knock needs none');
  // The CPU waits for the rehab even when he is the best player it could call up.
  const star = {
    ...find(healed, hurt.id),
    p: { ...find(healed, hurt.id).p, cf: 99, cb: 99, pw: 99 },
  };
  const club = withPlayer(healed, star);
  const date = dates[10]!;
  const isActive = (team: Team) => find(team, star.id).activeRoster !== false;
  assert.ok(!isActive(assignActiveRoster(club, { date, farm: {} })), 'in rehab: stays down');
  assert.ok(isActive(assignActiveRoster(club, { date })), 'no farm games: no rehab to wait for');
  // The farm plays him every day it can until the rehab is done.
  const league = { ...teams, giants: club };
  const ledger = playFarmDays(league, 8);
  assert.equal(find(league.giants, star.id).rehabGames, undefined, 'rehab played');
  assert.ok((ledger.stats[star.id]?.g ?? 0) >= FARM_BALANCE.rehabGames.mid);
  assert.ok(isActive(assignActiveRoster(league.giants, { date, farm: ledger.stats })));
  // The winter clears what is left.
  const rested = restPlayerOverWinter({ ...star, rehabGames: 2, demotedOn: '2026-09-01' });
  assert.equal(rested.rehabGames, undefined);
  assert.equal(rested.demotedOn, undefined);
});

test('a player sent down waits ten days to be registered again', () => {
  const teams = openingTeams();
  const team = teams.giants;
  const best = [...team.fielders]
    .filter((player) => player.activeRoster !== false && player.pos !== '捕手')
    .sort((a, b) => calcOVR(b, b.pos) - calcOVR(a, a.pos))[0]!;
  assert.equal(registrationOpensOn({ ...best, demotedOn: '2026-05-01' }), '2026-05-11');
  const sentDown = withPlayer(team, { ...best, activeRoster: false, demotedOn: '2026-05-01' });
  const on = (date: string) =>
    assignActiveRoster(sentDown, { date }).fielders.find((player) => player.id === best.id)!;
  assert.equal(on('2026-05-10').activeRoster, false, 'nine days later: still down');
  const back = on('2026-05-11');
  assert.equal(back.activeRoster, true, 'ten days later: back');
  assert.equal(back.demotedOn, undefined, 'registered, he no longer carries the date');
  assert.equal(
    assignActiveRoster(sentDown).fielders.find((player) => player.id === best.id)!.activeRoster,
    true,
    'outside the season, moves are free',
  );

  // A player the CPU sends down carries the day.
  const hurt = withPlayer(team, { ...best, injuryDays: 5, injurySeverity: 'light' });
  const moved = assignActiveRoster(hurt, { date: '2026-06-02' });
  assert.equal(moved.fielders.find((player) => player.id === best.id)!.demotedOn, '2026-06-02');

  // A club with no catcher it may register calls one up all the same.
  const catchers = team.fielders.filter((player) => player.pos === '捕手');
  const noCatchers: Team = {
    ...team,
    fielders: team.fielders.map((player) =>
      player.pos === '捕手' ? { ...player, activeRoster: false, demotedOn: '2026-06-01' } : player,
    ),
  };
  const emergency = assignActiveRoster(noCatchers, { date: '2026-06-03' });
  assert.ok(catchers.length > 0);
  assert.ok(
    emergency.fielders.some((player) => player.pos === '捕手' && player.activeRoster !== false),
  );
});

test("the user's moves: refused with the reason, stamped with the day", () => {
  const team = openingTeams().giants;
  const down = farmPlayer(team, false);
  const up = team.fielders.find(
    (player) => player.activeRoster !== false && player.pos !== '捕手',
  )!;
  const date = '2026-05-20';
  // Sending a player down stamps the day; calling him up within ten days is refused.
  const sent = toggleActiveRoster(team, up.id, date);
  assert.ok('team' in sent);
  const sentPlayer = sent.team.fielders.find((player) => player.id === up.id)!;
  assert.equal(sentPlayer.demotedOn, date);
  const early = toggleActiveRoster(sent.team, up.id, '2026-05-25');
  assert.deepEqual('block' in early && early.block, {
    kind: 'reregistration',
    opensOn: '2026-05-30',
  });
  assert.ok('team' in toggleActiveRoster(sent.team, up.id, '2026-05-30'));
  // Before the season's first game (no date), moves are free and leave no stamp.
  const free = toggleActiveRoster(team, up.id, null);
  assert.ok('team' in free);
  assert.equal(free.team.fielders.find((player) => player.id === up.id)!.demotedOn, undefined);
  // An injured player cannot come up; a full 一軍 takes a swap.
  const injured = withPlayer(team, { ...down, injuryDays: 3 });
  assert.deepEqual(
    'block' in toggleActiveRoster(injured, down.id, date) &&
      toggleActiveRoster(injured, down.id, date),
    { block: { kind: 'injured' } },
  );
  const full = [...team.pitchers, ...team.fielders].filter(
    (player) => player.activeRoster !== false,
  ).length;
  assert.equal(full, ACTIVE_ROSTER_BALANCE.limit);
  assert.deepEqual(
    'block' in toggleActiveRoster(team, down.id, date) && toggleActiveRoster(team, down.id, date),
    { block: { kind: 'full' } },
  );
  const rehabbing = withPlayer(team, { ...down, rehabGames: 2 });
  const swapped = swapActiveRoster(rehabbing, down.id, up.id, date);
  assert.ok('team' in swapped);
  const promoted = swapped.team.fielders.find((player) => player.id === down.id)!;
  const demoted = swapped.team.fielders.find((player) => player.id === up.id)!;
  assert.equal(promoted.activeRoster, true);
  assert.equal(promoted.rehabGames, undefined, 'called up, his rehab ends');
  assert.equal(demoted.activeRoster, false);
  assert.equal(demoted.demotedOn, date);
  const blocked = swapActiveRoster(
    withPlayer(team, { ...down, demotedOn: '2026-05-15' }),
    down.id,
    up.id,
    date,
  );
  assert.ok('block' in blocked && blocked.block.kind === 'reregistration');

  // The day a move counts from: the next game, once the club's season has begun.
  const own = schedule.filter((game) => game.homeKey === 'giants' || game.awayKey === 'giants');
  assert.equal(rosterMoveDate(schedule, 'giants'), null, 'before the first game');
  const afterTwo = schedule.map((game) =>
    game === own[0] || game === own[1] ? { ...game, played: true } : game,
  );
  assert.equal(rosterMoveDate(afterTwo, 'giants'), own[2]!.date);
  assert.equal(
    rosterMoveDate(
      schedule.map((game) => ({ ...game, played: true })),
      'giants',
    ),
    null,
    'after the last',
  );
});

test('the farm line: 昇格スコア for the CPU, the line on the screens, growth', () => {
  const line = (over: Partial<FarmBattingLine>): FarmBattingLine => ({
    type: 'bat',
    g: 40,
    pa: 160,
    ab: 140,
    h: 35,
    d: 6,
    t: 1,
    hr: 3,
    r: 15,
    rbi: 14,
    bb: 15,
    hbp: 2,
    k: 30,
    sb: 2,
    sf: 1,
    ...over,
  });
  assert.equal(farmFormBonus(undefined), 0);
  assert.equal(farmFormBonus(line({ pa: 20 })), 0, 'too few at-bats to judge');
  const hot = line({ h: 52, hr: 9, d: 12 });
  const cold = line({ h: 22, hr: 0, d: 2, bb: 6 });
  assert.ok(farmFormBonus(hot) > 0 && farmFormBonus(hot) <= FARM_BALANCE.form.maximum);
  assert.ok(farmFormBonus(cold) < 0 && farmFormBonus(cold) >= FARM_BALANCE.form.minimum);
  const ace: FarmPitchingLine = {
    type: 'pit',
    g: 10,
    gs: 10,
    w: 7,
    l: 1,
    sv: 0,
    ip3: 180,
    bf: 230,
    h: 40,
    hr: 2,
    bb: 12,
    k: 70,
    r: 10,
    er: 8,
  };
  assert.ok(farmFormBonus(ace) > 0);

  const team = openingTeams().giants;
  const batter = farmPlayer(team, false);
  const shown = farmPlayerLine(batter, hot)!;
  assert.equal(shown.kind, 'bat');
  assert.equal(shown.g, 40);
  assert.equal(shown.avg.toFixed(3), (52 / 140).toFixed(3));
  assert.ok(shown.isHotAppeal && shown.appealLabel);
  assert.equal(farmPlayerLine(batter, undefined), null);
  assert.equal(farmPlayerLine(batter, ace), null, "a pitcher's line is not a batter's");

  // Growth: a farm regular a little faster, a player who played nowhere a little slower,
  // a world without farm games as before.
  const regular = playingTimeGrowthMultiplier(batter, undefined, { line: line({ pa: 450 }) });
  const idle = playingTimeGrowthMultiplier(batter, undefined, { line: undefined });
  const { pivot, slope } = FARM_BALANCE.growth;
  assert.ok(Math.abs(regular - (1 + (1 - pivot) * slope)) < 1e-9);
  assert.ok(Math.abs(idle - (1 - pivot * slope)) < 1e-9);
  // A typical farm workload neither gains nor loses; a 一軍 regular is judged by the 一軍.
  const typical = playingTimeGrowthMultiplier(batter, undefined, {
    line: line({ pa: Math.round(450 * pivot) }),
  });
  assert.ok(Math.abs(typical - 1) < 0.005);
  const firstTeamRegular = {
    ...createBatterStats(batter.name),
    pa: PLAYER_DEVELOPMENT_BALANCE.playingTimeBonus.fullPlateAppearances,
  };
  assert.equal(
    playingTimeGrowthMultiplier(batter, firstTeamRegular, { line: undefined }),
    playingTimeGrowthMultiplier(batter, firstTeamRegular),
  );
  assert.equal(playingTimeGrowthMultiplier(batter, undefined), 1);
});

test('the farm ledger is saved, and a damaged one is read for what it holds', () => {
  const teams = openingTeams();
  const ledger = playFarmDays(teams, 3);
  const ids = Object.keys(ledger.stats);
  const [firstId, secondId] = ids;
  const save = {
    worldId: 'w',
    teams,
    playerTeam: 'giants',
    season: { year: 2026, schedule },
    farm: {
      through: ledger.through,
      stats: {
        ...ledger.stats,
        [secondId!]: { type: 'bat', g: 'x' },
        broken: null,
      },
    },
  };
  const migrated = migrateSaveData(save);
  assert.equal(migrated?.farm?.through, ledger.through);
  assert.deepEqual(migrated?.farm?.stats[firstId!], ledger.stats[firstId!]);
  assert.equal(migrated?.farm?.stats[secondId!], undefined, 'an unreadable line drops');
  assert.equal(migrated?.farm?.stats.broken, undefined);
  assert.equal(migrateSaveData({ ...save, farm: undefined })?.farm, undefined);
});
