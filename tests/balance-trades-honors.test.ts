import assert from 'node:assert/strict';
import test from 'node:test';

import { CENTRAL, PACIFIC, PLAYER_DEVELOPMENT_BALANCE } from '../src/data';
import {
  analyzeAllClubs,
  applyMidSeasonDevelopment,
  applyPostGamePlayerEvents,
  assignActiveRoster,
  budgetRoom,
  canAffordSalary,
  configureRandom,
  effectiveBudget,
  financeOf,
  generateDraftProspects,
  generateSchedule,
  growPlayer,
  initTeams,
  playingTimeGrowthMultiplier,
  random,
  relativeDraftNeedScores,
  resetRandom,
  resolveFirstRoundWave,
  seededRandom,
  simulateGame,
  skipGames,
  strategicBestLineup,
  teamPayroll,
  updateTeamFinances,
  withRandomSource,
  type AnalysisSlotId,
  type BatterStats,
  type PitcherStats,
  type Player,
  type ScheduleGame,
  type StandingRecord,
  type TeamKey,
} from '../src/engine';
import {
  countUserTradesInYear,
  evaluateUserTradeProposal,
  MAX_USER_TRADES_PER_YEAR,
  protectedPartnerPlayerIds,
  tradeDeadlineStatus,
} from '../src/state/tradeProposal';
import { tradeValue } from '../src/state/tradeValue';

const ALL_CLUBS: TeamKey[] = [...CENTRAL, ...PACIFIC];

function fullBatterStats(pa = 480): BatterStats {
  return {
    type: 'bat',
    name: 'テスト選手',
    g: 132,
    pa,
    ab: Math.round(pa * 0.88),
    h: Math.round(pa * 0.25),
    s: Math.round(pa * 0.17),
    d: Math.round(pa * 0.05),
    t: 2,
    hr: 14,
    bb: Math.round(pa * 0.1),
    hbp: 4,
    sf: 4,
    k: 85,
    rbi: 58,
    r: 60,
    sb: 10,
    cs: 3,
    bnt: 2,
    gdp: 8,
    e: 5,
  };
}

test('WS-A1: overworked fatigued starting pitcher has higher injury rate than field participant', () => {
  const teams = withRandomSource(seededRandom(101), () => initTeams());
  const baseTeam = teams.giants;
  const starter: Player = {
    ...baseTeam.pitchers[0]!,
    role: '先発',
    fatigue: 80,
    injuryDays: 0,
  };
  const fielder: Player = {
    ...baseTeam.fielders[0]!,
    injuryDays: 0,
  };
  const testTeam = {
    ...baseTeam,
    pitchers: [starter],
    fielders: [fielder],
  };

  let starterInjuries = 0;
  let fielderInjuries = 0;
  withRandomSource(seededRandom(2026), () => {
    for (let i = 0; i < 8000; i += 1) {
      const res = applyPostGamePlayerEvents(testTeam, new Set([starter.id, fielder.id]), {
        starterId: starter.id,
        pitches: 130,
      });
      if (res.events.injuries.some((inj) => inj.playerId === starter.id)) starterInjuries += 1;
      if (res.events.injuries.some((inj) => inj.playerId === fielder.id)) fielderInjuries += 1;
    }
  });

  assert.ok(
    starterInjuries > fielderInjuries * 2.5,
    `expected starter injuries (${starterInjuries}) > 2.5x fielder injuries (${fielderInjuries})`,
  );
});

test('WS-A2: NPB hold decisions exclude W/L/SV, count in ties, and credit middle relievers realistically', () => {
  withRandomSource(seededRandom(303), () => {
    const teams = initTeams();
    for (let i = 0; i < 60; i += 1) {
      const game = simulateGame('giants', 'tigers', teams, null, null, i % 6, i % 6);
      const holds = game.holdPitcherIds ?? [];
      if (game.score.home === game.score.away) {
        // A draw has no pitchers of record, but a hold is earned whatever the result:
        // only a reliever who handed the game on (never the one who finished it) gets one.
        assert.equal(game.winnerPitcherId ?? null, null);
        const appearances = game.appearances ?? [];
        const finishers = new Set(
          (['home', 'away'] as const).map(
            (side) => [...appearances].reverse().find((entry) => entry.side === side)?.pitcherId,
          ),
        );
        for (const hId of holds) assert.ok(!finishers.has(hId));
      } else {
        for (const hId of holds) {
          assert.notEqual(hId, game.winnerPitcherId);
          assert.notEqual(hId, game.loserPitcherId);
          assert.notEqual(hId, game.savePitcherId);
        }
      }
    }

    const schedule = generateSchedule(2026);
    const rotN = Object.fromEntries(ALL_CLUBS.map((k) => [k, 0])) as Record<TeamKey, number>;
    const seasonRes = skipGames(schedule, teams, rotN, 'giants', 'season', {});
    const totalHolds = Object.values(seasonRes.leagueDistStats).reduce(
      (sum, line) => sum + (line.type === 'pit' ? (line as PitcherStats).hld : 0),
      0,
    );
    // Realistic NPB season across 858 games should produce substantial holds (~650-1900 league-wide)
    assert.ok(
      totalHolds >= 550 && totalHolds <= 2000,
      `expected league holds in realistic NPB band, got ${totalHolds}`,
    );
  });
});

test('WS-A3 & WS-A4: catcher consecutive-start rest and youth RosterPolicy lineup selection', () => {
  const teams = withRandomSource(seededRandom(404), () => initTeams());
  const club = teams.tigers;
  const catchers = club.fielders.filter((f) => f.pos === '捕手');
  assert.ok(catchers.length >= 2);

  const [mainCatcher, backupCatcher] = catchers;
  const tiredCatcherClub = {
    ...club,
    fielders: club.fielders.map((f) =>
      f.id === mainCatcher!.id
        ? { ...f, catcherStreak: 6, injuryDays: 0 }
        : f.id === backupCatcher!.id
          ? // A backup as good as the starter, so the rest rule decides, not a ratings gap
            // that happens to come out of the seeded draw.
            { ...f, p: { ...mainCatcher!.p }, catcherStreak: 0, injuryDays: 0 }
          : f,
    ),
  };

  const restedLineup = strategicBestLineup(tiredCatcherClub).lineup;
  const startingCatcher = restedLineup.find((p) => !p._isDH && p._assignedPos === '捕手');
  assert.ok(startingCatcher);
  assert.notEqual(startingCatcher.id, mainCatcher!.id);

  const balancedActive = assignActiveRoster({ ...club, rosterPolicy: 'balanced' });
  const youthActive = assignActiveRoster({ ...club, rosterPolicy: 'youth' });
  const avgAge = (list: Player[]) =>
    list.filter((p) => p.activeRoster !== false).reduce((s, p) => s + p.age, 0) /
    list.filter((p) => p.activeRoster !== false).length;

  assert.ok(
    avgAge([...youthActive.fielders, ...youthActive.pitchers]) <=
      avgAge([...balancedActive.fielders, ...balancedActive.pitchers]),
  );
});

test('WS-B1 & WS-B2: playing-time ceiling breakthrough and mid-season development preserve RNG determinism', () => {
  const teams = withRandomSource(seededRandom(505), () => initTeams());
  const baseBatter = teams.carp.fielders[0]!;
  const sleeper: Player = {
    ...baseBatter,
    id: 'sleeper-r5',
    age: 22,
    draftRound: 5,
    p: { ...baseBatter.p, cf: 52, cb: 50, pw: 54 },
    pot: { ...baseBatter.pot, cf: 56, cb: 54, pw: 58 },
  };

  assert.equal(playingTimeGrowthMultiplier(sleeper), 1);
  // A full 一軍 season (600 PA since 7a) earns the full playing-time bonus.
  const fullStats = fullBatterStats(
    PLAYER_DEVELOPMENT_BALANCE.playingTimeBonus.fullPlateAppearances,
  );
  assert.ok(playingTimeGrowthMultiplier(sleeper, fullStats) > 1.3);

  const grownWithoutStats = withRandomSource(seededRandom(777), () => growPlayer(sleeper));
  const grownWithStats = withRandomSource(seededRandom(777), () => growPlayer(sleeper, fullStats));

  const sumPot = (p: Player) =>
    Object.values(p.pot ?? {}).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0);
  assert.ok(
    sumPot(grownWithStats) > sumPot(grownWithoutStats),
    'expected live 1st-squad PA to expand late-round sleeper potential ceiling',
  );

  // Mid-season development uses isolated seeded RNG and does not advance main RNG stream
  const statsMap = Object.fromEntries(teams.carp.fielders.map((f) => [f.id, fullBatterStats(260)]));
  let drawWithoutMid = 0;
  let drawWithMid = 0;
  withRandomSource(seededRandom(999), () => {
    drawWithoutMid = random();
  });
  let shiftCount = 0;
  withRandomSource(seededRandom(999), () => {
    const mid = applyMidSeasonDevelopment(teams, statsMap, 2026, 'interleague');
    shiftCount = mid.shifts.length;
    drawWithMid = random();
  });
  assert.equal(drawWithMid, drawWithoutMid);
  assert.ok(shiftCount > 0, 'expected mid-season checkpoint to produce player shifts');
});

test('WS-C: surplus carryover reserve and merchandise revenue support powerhouse clubs', () => {
  const teams = withRandomSource(seededRandom(606), () => initTeams());
  const starhawks = {
    ...teams.hawks,
    pitchers: teams.hawks.pitchers.map((p, idx) =>
      idx < 3 ? { ...p, popularity: 92, salary: 12000 } : { ...p, salary: 2500 },
    ),
    fielders: teams.hawks.fielders.map((f, idx) =>
      idx < 4 ? { ...f, popularity: 95, salary: 14000 } : { ...f, salary: 2500 },
    ),
  };
  const customTeams = { ...teams, hawks: starhawks };
  const standings = Object.fromEntries(
    ALL_CLUBS.map((k) => [
      k,
      {
        w: k === 'hawks' ? 88 : 68,
        l: k === 'hawks' ? 52 : 72,
        d: 3,
        rs: 0,
        ra: 0,
        g: 143,
        pct: k === 'hawks' ? 88 / 140 : 68 / 140,
        rank: k === 'hawks' ? 1 : 3,
      } satisfies StandingRecord,
    ]),
  ) as Record<TeamKey, StandingRecord>;

  const updated = updateTeamFinances(customTeams, {
    standings,
    champion: 'hawks',
  });
  const fin = financeOf(updated.hawks);
  assert.ok((fin.merchandiseRevenue ?? 0) > 0, 'expected positive merchandise revenue');
  assert.ok((fin.reserve ?? 0) > 0, 'expected surplus carryover reserve for winning club');
  assert.equal(effectiveBudget(updated.hawks), fin.budget + (fin.reserve ?? 0));
  assert.equal(
    budgetRoom(updated.hawks),
    effectiveBudget(updated.hawks) - teamPayroll(updated.hawks),
  );
  assert.ok(canAffordSalary(updated.hawks, Math.max(1000, budgetRoom(updated.hawks) - 1000)));
});

const WS_D_CLOCK = 1_700_000_000_000;

test('WS-D: 12-club relative draft need has zero mean across all slots and disperses R1 bids', (t) => {
  // Player ids take the clock as well as the random stream, and scouting noise is keyed on
  // them: a fixed clock keeps the class and the bids the same from run to run.
  configureRandom(Math.random, () => WS_D_CLOCK);
  t.after(resetRandom);
  const teams = withRandomSource(seededRandom(707), () => initTeams());
  const slots: AnalysisSlotId[] = ['先発', 'リリーフ', 'クローザー', '捕手', '遊撃手', '中堅手'];
  for (const slot of slots) {
    const sum = ALL_CLUBS.reduce(
      (acc, club) => acc + relativeDraftNeedScores(teams, club)[slot],
      0,
    );
    assert.ok(
      Math.abs(sum) <= 0.6,
      `expected zero-mean relative draft need for ${slot}, got sum=${sum}`,
    );
  }

  // Verify Round 1 bids disperse across multiple prospects rather than 10+ piling onto 1 player
  const wave = withRandomSource(seededRandom(808), () => {
    const prospects = generateDraftProspects().map((p) => ({
      ...p,
      generationalTalent: false,
    }));
    const userPick = prospects[0]!;
    return resolveFirstRoundWave(teams, prospects, ALL_CLUBS, 'giants', userPick);
  });
  const distinctTargets = Object.keys(wave.bids).length;
  const maxPileOn = Math.max(...Object.values(wave.bids).map((bidders) => bidders.length));
  assert.ok(distinctTargets >= 4, `expected >= 4 distinct R1 targets, got ${distinctTargets}`);
  assert.ok(
    maxPileOn <= 7,
    `expected max bid pile-on <= 7 on non-generational class, got ${maxPileOn}`,
  );
});

test('WS-E & WS-F: trade proposal protections, package discount, July 31 deadline, and 12-club comparison', () => {
  const teams = withRandomSource(seededRandom(909), () => initTeams());
  const partner = teams.tigers;
  const locked = protectedPartnerPlayerIds(partner);
  assert.ok(locked.size >= 5);

  const partnerSorted = [...partner.fielders, ...partner.pitchers].sort(
    (a, b) => tradeValue(b) - tradeValue(a),
  );
  const topProtectedStar = partnerSorted[0]!;
  assert.ok(locked.has(topProtectedStar.id));

  const userSorted = [...teams.giants.fielders, ...teams.giants.pitchers].sort(
    (a, b) => tradeValue(b) - tradeValue(a),
  );

  const lockedAttempt = evaluateUserTradeProposal({
    teams,
    playerTeam: 'giants',
    partnerTeam: 'tigers',
    userGive: [userSorted[0]!],
    partnerGive: [topProtectedStar],
    tradesUsedThisYear: 0,
  });
  assert.ok(lockedAttempt);
  assert.equal(lockedAttempt.accepted, false);

  const unlockedTarget = partnerSorted.find((p) => !locked.has(p.id))!;
  const twoScrubs = userSorted.slice(-2);
  const scrubAttempt = evaluateUserTradeProposal({
    teams,
    playerTeam: 'giants',
    partnerTeam: 'tigers',
    userGive: twoScrubs,
    partnerGive: [unlockedTarget],
    tradesUsedThisYear: 0,
  });
  assert.ok(scrubAttempt);
  assert.equal(scrubAttempt.accepted, false);

  const overCapAttempt = evaluateUserTradeProposal({
    teams,
    playerTeam: 'giants',
    partnerTeam: 'tigers',
    userGive: [userSorted[3]!],
    partnerGive: [unlockedTarget],
    tradesUsedThisYear: MAX_USER_TRADES_PER_YEAR,
  });
  assert.ok(overCapAttempt);
  assert.equal(overCapAttempt.accepted, false);

  const leagueGame = { hs: null, as: null, seriesType: 'league', isInterleague: false } as const;
  const schedBefore: ScheduleGame[] = [
    {
      id: 'g1',
      date: '2026-07-31',
      homeKey: 'giants',
      awayKey: 'tigers',
      played: false,
      ...leagueGame,
    },
  ];
  const schedAfter: ScheduleGame[] = [
    {
      id: 'g1',
      date: '2026-07-31',
      homeKey: 'giants',
      awayKey: 'tigers',
      played: true,
      ...leagueGame,
    },
    {
      id: 'g2',
      date: '2026-08-01',
      homeKey: 'giants',
      awayKey: 'tigers',
      played: false,
      ...leagueGame,
    },
  ];
  assert.equal(tradeDeadlineStatus(schedBefore, 2026).open, true);
  assert.equal(tradeDeadlineStatus(schedAfter, 2026).open, false);

  const count = countUserTradesInYear(
    {
      '2026': [
        {
          type: 'transaction',
          id: 'tr1',
          year: 2026,
          date: '2026-06-15',
          transactionKind: 'trade',
          playerId: unlockedTarget.id,
          playerName: unlockedTarget.name,
          fromTeamKey: 'tigers',
          toTeamKey: 'giants',
        },
      ],
    },
    2026,
    'giants',
  );
  assert.equal(count, 1);

  const allRows = analyzeAllClubs(teams, {});
  assert.equal(allRows.length, 12);
  assert.deepEqual(
    allRows.map((r) => r.overallRank),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
});
