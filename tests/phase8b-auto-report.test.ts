// 8b おまかせの報告: the growth lines do not contradict the numbers beside them, each year
// carries its business numbers (trust, payroll against the budget, the mid-term plan, the
// 主力's ages), おまかせ can stop when trust runs low or a 主力 can leave next winter, and the
// finance memo does not advise caution about a market the club has just spent in.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CONTRACT_BALANCE } from '../src/data/constants';
import {
  effectiveBudget,
  initTeams,
  isForeignPlayer,
  teamPayroll,
  type ManagerSeason,
  type Player,
  type Teams,
} from '../src/engine';
import {
  describeAutoAdvanceProspectArc,
  describeClubFinanceNarrative,
} from '../src/presentation/prose';
import { DEFAULT_ADVANCE_STOPS } from '../src/state/advanceStops';
import {
  AUTO_ADVANCE_LOW_TRUST,
  autoAdvanceStopReason,
  clubCore,
  summarizeAutoYear,
} from '../src/state/autoAdvanceReport';
import { initialState, type RuntimeState } from '../src/state/runtime';

const arcs = (input: { delta: number; played?: boolean; war?: number; line?: string }): string[] =>
  Array.from({ length: 24 }, (_, index) =>
    describeAutoAdvanceProspectArc({
      playerId: `p${index}`,
      year: 2026,
      age: 22,
      ovrBefore: 50,
      ovrAfter: 50 + input.delta,
      seasonLine: input.line ?? '80試 .231 4本 21点 WAR -0.4',
      ...(input.played === undefined ? {} : { played: input.played }),
      ...(input.war === undefined ? {} : { war: input.war }),
    }),
  );

const FARM_LINE = '一軍出場なし（二軍鍛錬）';
/** Words that claim a first-team year, or a good one. */
const FIRST_TEAM_CLAIMS = /爪痕|上々|戦い抜き|完走|一軍での実戦経験|持ち味を発揮|充実/;
const PRAISE = /爪痕|上々|充実|持ち味を発揮|着実|躍進/;

test('a year without a first-team game is not described as one', () => {
  for (const delta of [5, 0, -3]) {
    const lines = arcs({ delta, played: false, line: FARM_LINE });
    for (const line of lines) {
      assert.doesNotMatch(line, FIRST_TEAM_CLAIMS, line);
      assert.doesNotMatch(line, /一軍出場なし（二軍鍛錬）と/, line);
      assert.match(line, /二軍|一軍の出番|一軍出場はなく/, line);
    }
  }
  // The line alone says so when `played` is not given.
  for (const line of arcs({ delta: 4, line: FARM_LINE }))
    assert.doesNotMatch(line, FIRST_TEAM_CLAIMS, line);
});

test('a WAR below zero is not praised, and a strong year is', () => {
  for (const delta of [4, 1, 0])
    for (const line of arcs({ delta, played: true, war: -0.4 }))
      assert.doesNotMatch(line, PRAISE, line);
  // Grew and produced: the praise fits.
  const strong = arcs({ delta: 5, played: true, war: 3.4, line: '120試 .285 18本 64点 WAR 3.4' });
  assert.ok(strong.every((line) => line.includes('+5')));
  assert.ok(strong.some((line) => PRAISE.test(line)));
  // A veteran slipping but still producing: no 立て直し.
  for (const line of arcs({ delta: -3, played: true, war: 2.6 }))
    assert.doesNotMatch(line, /立て直し|苦しい/, line);
});

/** The club's roster with every player on a two-year deal and no service time. */
function plainTeams(): Teams {
  const teams = initTeams();
  const plain = (player: Player): Player => ({
    ...player,
    contractYears: 2,
    serviceYears: 0,
    draftOrigin: '大卒',
  });
  return {
    ...teams,
    giants: {
      ...teams.giants,
      pitchers: teams.giants.pitchers.map(plain),
      fielders: teams.giants.fielders.map(plain),
    },
  };
}

function withPlayers(teams: Teams, changes: Record<string, Partial<Player>>): Teams {
  const change = (player: Player): Player =>
    changes[player.id] ? { ...player, ...changes[player.id] } : player;
  return {
    ...teams,
    giants: {
      ...teams.giants,
      pitchers: teams.giants.pitchers.map(change),
      fielders: teams.giants.fielders.map(change),
    },
  };
}

const rightsAt = CONTRACT_BALANCE.domesticFreeAgencyYears;

test('the 主力 are the five best, marked when they can leave next winter', () => {
  const base = plainTeams();
  const core = clubCore('giants', base);
  assert.equal(core.length, 5);
  assert.deepEqual(
    core.map((player) => player.ovr),
    [...core.map((player) => player.ovr)].sort((first, second) => second - first),
  );
  assert.ok(
    core.every((player) => !player.expiring),
    'two-year deals, no rights: nobody',
  );

  const all = [...base.giants.pitchers, ...base.giants.fielders];
  const domestic = core.filter(
    (player) => !isForeignPlayer(all.find((candidate) => candidate.id === player.playerId)!),
  );
  assert.ok(domestic.length >= 3);
  const [arriving, renewed, ending] = domestic;
  const after = withPlayers(base, {
    // His first rights come with next season: he can leave next winter.
    [arriving!.playerId]: { contractYears: 1, serviceYears: rightsAt - 1 },
    // Rights already, on a one-year renewal: he could leave any winter, so no mark.
    [renewed!.playerId]: { contractYears: 1, serviceYears: rightsAt + 3 },
    // Rights already, and the last year of a multi-year deal.
    [ending!.playerId]: { contractYears: 1, serviceYears: rightsAt + 3 },
  });
  const before = withPlayers(base, {
    [renewed!.playerId]: { contractYears: 1, serviceYears: rightsAt + 2 },
    [ending!.playerId]: { contractYears: 2, serviceYears: rightsAt + 2 },
  });
  const marked = clubCore('giants', after, before)
    .filter((player) => player.expiring)
    .map((player) => player.playerId)
    .sort();
  assert.deepEqual(marked, [arriving!.playerId, ending!.playerId].sort());

  // The stop condition names them; turned off, it does not stop.
  const state = {
    playerTeam: 'giants' as const,
    manager: { ...manager(), trust: 60 },
    teams: after,
  };
  // Off by default (it comes up every year or two); chosen, it names them.
  assert.equal(autoAdvanceStopReason(DEFAULT_ADVANCE_STOPS, state, before), null);
  const reason = autoAdvanceStopReason({ lowTrust: false, coreFreeAgency: true }, state, before);
  assert.match(reason!, new RegExp(`主力の.*${arriving!.name}.*来オフに契約満了`));
  assert.equal(
    autoAdvanceStopReason({ lowTrust: true, coreFreeAgency: false }, state, before),
    null,
    'trust 60: no other reason',
  );
});

function manager(): RuntimeState['manager'] {
  const season: ManagerSeason = {
    year: 2026,
    targetRank: 3,
    targetLabel: 'Aクラス',
    finalRank: 5,
    postseason: 'none',
    grade: 'D',
    trustBefore: 52,
    trustAfter: 38,
    budgetChange: 0,
    comment: '',
    teamKey: 'giants',
    payrollRank: 2,
    midTerm: { kind: 'pennant', result: 'failed', trust: -6 },
  };
  return {
    trust: 38,
    expectation: null,
    history: [season],
    midTerm: { kind: 'youthCore', teamKey: 'giants', fromYear: 2027, toYear: 2029 },
    midTermHistory: [],
  };
}

test('low trust stops おまかせ after the year, when chosen', () => {
  const state = { playerTeam: 'giants' as const, manager: manager(), teams: plainTeams() };
  assert.ok(state.manager.trust < AUTO_ADVANCE_LOW_TRUST);
  assert.match(autoAdvanceStopReason(DEFAULT_ADVANCE_STOPS, state)!, /信頼度が38まで下がりました/);
  assert.equal(autoAdvanceStopReason({ lowTrust: false, coreFreeAgency: false }, state), null);
  assert.equal(
    autoAdvanceStopReason(DEFAULT_ADVANCE_STOPS, {
      ...state,
      manager: { ...state.manager, trust: AUTO_ADVANCE_LOW_TRUST },
    }),
    null,
    'at the line itself it goes on',
  );
});

test('each year reports its business numbers', () => {
  const teams = plainTeams();
  const year: RuntimeState = {
    ...initialState,
    playerTeam: 'giants',
    teams,
    season: { year: 2027, schedule: [] },
    manager: manager(),
  };
  const report = summarizeAutoYear(year, year, 2026, { teams })!;
  const business = report.business!;
  assert.equal(business.trustBefore, 52);
  assert.equal(business.trustAfter, 38);
  assert.equal(business.payroll, teamPayroll(teams.giants));
  assert.equal(business.budget, effectiveBudget(teams.giants));
  assert.equal(business.payrollRank, 2);
  // The plan that ended with the season, and the one running into the next.
  assert.equal(
    business.midTerm,
    '3年以内にリーグ優勝：未達（信頼度-6）。次の計画は若手の主力を育てる（2027〜2029年・1年目へ）',
  );
  assert.equal(business.core.length, 5);
  const ages = business.core.map((player) => player.age);
  assert.equal(
    business.coreAge,
    Math.round((ages.reduce((sum, age) => sum + age, 0) / ages.length) * 10) / 10,
  );
});

test('the finance memo reads the winter the club had', () => {
  const teams = initTeams();
  const over = (winterSignings?: number) =>
    describeClubFinanceNarrative({
      team: teams.giants,
      payroll: 44000,
      effectiveBudgetAmount: 39000,
      reserve: 0,
      merchandiseRevenue: 1500,
      popularity: 50,
      attendance: null,
      year: 2027,
      ...(winterSignings === undefined ? {} : { winterSignings }),
    });
  // Three signings put the payroll over: the memo says so, and does not advise caution
  // about the market the club has just spent in.
  const signed = over(3);
  assert.match(signed, /3人/);
  assert.match(signed, /5,000万円/);
  assert.doesNotMatch(signed, /FA参戦は慎重/);
  // Over without signings: no claim about this winter's market either.
  for (const year of [2026, 2027, 2028, 2029]) {
    const memo = describeClubFinanceNarrative({
      team: teams.giants,
      payroll: 44000,
      effectiveBudgetAmount: 39000,
      reserve: 0,
      merchandiseRevenue: 1500,
      popularity: 50,
      attendance: null,
      year,
    });
    assert.match(memo, /超過/);
    assert.doesNotMatch(memo, /今オフのFA参戦/);
  }
});
