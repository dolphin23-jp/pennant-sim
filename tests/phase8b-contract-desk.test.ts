// 8b 契約デスク: the club's contracts on one card at the contract step, with next season's
// pay (the 契約更改 to come counted in) adding up to the payroll every later step uses, and
// the foreign contracts no longer settled for the user: a foreign player the staff did not
// renew can be kept after all, and a save keeps that choice.
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  calcStandings,
  committedSalary,
  configureRandom,
  generateSchedule,
  genForeignMarket,
  initTeams,
  isForeignPlayer,
  resetRandom,
  teamPayroll,
  type Player,
  type Teams,
} from '../src/engine';
import { FOREIGN_PLAYER_BALANCE } from '../src/data';
import { buildContractDesk } from '../src/state/contractDesk';
import { resignForeignPlayer } from '../src/state/offseason';
import { openOffseasonProgress, type OffseasonProgress } from '../src/state/offseasonProgress';
import { migrateSaveData } from '../src/state/storage';
import { ContractDesk } from '../src/components/screens/offseason/ContractDesk';

(globalThis as { React?: typeof React }).React = React;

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

const weakened = (player: Player): Player => ({
  ...player,
  age: 33,
  p: Object.fromEntries(
    Object.entries(player.p).map(([key, value]) => [
      key,
      typeof value === 'number' ? Math.min(value, 25) : value,
    ]),
  ) as Player['p'],
  foreignProfile: player.foreignProfile && {
    ...player.foreignProfile,
    contractYearsRemaining: 1,
  },
});

/** The tigers' winter, opened as the screen opens it, with a weak foreign player whose
 * contract runs out (the staff lets him go). */
function openedWinter(): { progress: OffseasonProgress; weakId: string } {
  return withSeed(20261208, () => {
    const teams = initTeams();
    // The opening world brings its foreign players in through its burn-in; here two come
    // from the market: a weak one whose contract runs out, and one signed for longer.
    const market = genForeignMarket(2026, teams);
    const weak = weakened({ ...market[0]!, tk: 'tigers' });
    const steady: Player = {
      ...market[1]!,
      tk: 'tigers',
      foreignProfile: market[1]!.foreignProfile && {
        ...market[1]!.foreignProfile,
        contractYearsRemaining: 3,
      },
    };
    assert.ok(isForeignPlayer(weak) && isForeignPlayer(steady));
    const add = (team: Teams['tigers'], player: Player): Teams['tigers'] =>
      player.isP
        ? { ...team, pitchers: [...team.pitchers, player] }
        : { ...team, fielders: [...team.fielders, player] };
    const ready: Teams = { ...teams, tigers: add(add(teams.tigers, weak), steady) };
    const progress = openOffseasonProgress({
      teams: ready,
      year: 2026,
      seasonStats: {},
      outcome: { standings: calcStandings([]), champion: 'hawks', runnerUp: 'tigers' },
      playerTeam: 'tigers',
      overseas: [],
    });
    return { progress, weakId: weak.id };
  });
}

test('the staff’s release can be undone: the player is kept on a one-year deal', () => {
  const { progress, weakId } = openedWinter();
  const released = progress.opening.foreignReleases ?? [];
  const renewal = released.find((player) => player.id === weakId);
  assert.ok(renewal, 'the weak foreign player is among the staff’s releases');
  assert.ok(
    progress.opening.exits.some((player) => player.id === weakId),
    'he is leaving',
  );
  assert.ok(
    ![...progress.teams.tigers.pitchers, ...progress.teams.tigers.fielders].some(
      (player) => player.id === weakId,
    ),
  );

  const kept = resignForeignPlayer(progress.teams, 'tigers', renewal);
  assert.ok(kept.signed);
  assert.equal(kept.signed.foreignProfile?.contractYearsRemaining, 1);
  assert.match(kept.signed.note ?? '', /再契約 1年/);
  assert.equal(kept.signed.tk, 'tigers');
  assert.ok(
    [...kept.teams.tigers.pitchers, ...kept.teams.tigers.fielders].some(
      (player) => player.id === weakId,
    ),
  );
  // Once is enough: a second time changes nothing.
  assert.equal(resignForeignPlayer(kept.teams, 'tigers', renewal).signed, null);

  // Not past the foreign registrations.
  const filler = (index: number): Player => ({
    ...renewal,
    id: `filler-${index}`,
    name: `外国人${index}`,
  });
  const full = { ...progress.teams };
  const count = [...full.tigers.pitchers, ...full.tigers.fielders].filter(isForeignPlayer).length;
  full.tigers = {
    ...full.tigers,
    pitchers: [
      ...full.tigers.pitchers,
      ...Array.from({ length: FOREIGN_PLAYER_BALANCE.registeredLimit - count }, (_, index) =>
        filler(index),
      ),
    ],
  };
  assert.equal(resignForeignPlayer(full, 'tigers', renewal).signed, null);

  // The desk lists him among the releases until he is kept, then among the foreign players.
  const before = buildContractDesk({
    team: progress.teams.tigers,
    teamKey: 'tigers',
    faMarket: progress.faMarket,
    foreignReleases: released,
  });
  assert.ok(before.foreignReleases.some((player) => player.id === weakId));
  const after = buildContractDesk({
    team: kept.teams.tigers,
    teamKey: 'tigers',
    faMarket: progress.faMarket,
    foreignReleases: released,
  });
  assert.ok(!after.foreignReleases.some((player) => player.id === weakId));
  const row = after.rows.find((entry) => entry.player.id === weakId);
  assert.equal(row?.group, 'foreign');
  assert.match(row?.note ?? '', /再契約/);
});

test('the desk adds up to the payroll every step uses, and shows the cuts', () => {
  const { progress } = openedWinter();
  const team = progress.teams.tigers;
  const desk = buildContractDesk({ team, teamKey: 'tigers', faMarket: progress.faMarket });
  assert.equal(desk.payroll, teamPayroll(team));
  assert.equal(
    desk.rows.reduce((total, row) => total + row.nextSeason, 0),
    desk.payroll,
    'the rows add up to the payroll',
  );
  assert.equal(desk.rows.length, team.pitchers.length + team.fielders.length);
  // Contracts that ran out show the renewal the club expects, and come first.
  const renewals = desk.rows.filter((row) => row.group === 'renewal');
  assert.ok(renewals.length > 0);
  assert.ok(renewals.every((row) => row.nextSeason === committedSalary(row.player)));
  assert.ok(renewals.every((row) => row.contract === '今オフ更改'));
  assert.equal(desk.rows[0]!.group, 'renewal');
  // The club's own declared free agents are named.
  assert.deepEqual(
    desk.declared.map((player) => player.id),
    progress.faMarket.filter((player) => player.faFrom === 'tigers').map((player) => player.id),
  );
  // Choosing retirements and cuts lowers the payroll after them.
  const leaving = desk.rows.slice(0, 2).map((row) => row.player);
  const cut = buildContractDesk({
    team,
    teamKey: 'tigers',
    faMarket: progress.faMarket,
    leavingIds: leaving.map((player) => player.id),
  });
  assert.equal(
    cut.payrollAfterCuts,
    desk.payroll - leaving.reduce((total, player) => total + committedSalary(player), 0),
  );

  const html = renderToStaticMarkup(
    createElement(ContractDesk, {
      desk: cut,
      retireIds: [leaving[0]!.id],
      releaseIds: [],
      retireCandidateIds: new Set([leaving[0]!.id]),
      releaseCandidateIds: new Set<string>(),
      foreignFull: false,
      onToggleRetire: () => {},
      onToggleRelease: () => {},
      onReleaseForeign: () => {},
      onResignForeign: () => {},
      onSelectPlayer: () => {},
      accent: '#000',
    }),
  );
  assert.match(html, /契約デスク/);
  assert.match(html, /今オフ契約更改/);
  assert.match(html, /引退予定/);
  assert.match(html, /引退・戦力外の予定を反映すると/);
});

test('a save keeps the staff’s releases and the players kept after all', () => {
  const { progress, weakId } = openedWinter();
  const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 }).map((game) => ({
    ...game,
    played: true,
    hs: 3,
    as: 2,
  }));
  const save = migrateSaveData({
    teams: progress.teams,
    playerTeam: 'tigers',
    viewTeam: 'tigers',
    season: { year: 2026, schedule },
    standings: calcStandings(schedule),
    lineup: [],
    championHistory: [{ year: 2026, champion: 'hawks', runnerUp: 'tigers' }],
  });
  assert.ok(save);
  const loaded = migrateSaveData({
    ...save,
    offseason: { ...progress, resignedForeign: [weakId] },
  })?.offseason;
  assert.deepEqual(loaded?.resignedForeign, [weakId]);
  assert.ok(loaded?.opening.foreignReleases?.some((player) => player.id === weakId));
  // A save from before the desk opens without them.
  const older = { ...progress, opening: { ...progress.opening } };
  delete older.opening.foreignReleases;
  const opened = migrateSaveData({ ...save, offseason: older })?.offseason;
  assert.equal(opened?.opening.foreignReleases, undefined);
  assert.equal(opened?.resignedForeign, undefined);
});
