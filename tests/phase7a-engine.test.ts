// 7a: the engine's inner workings. A position player tires by the position he plays, his
// stamina and his age, and a tired regular gets a day off when someone can play his
// position; a knock of a few days keeps his place on the first team; the MVP sets hitters
// and pitchers on one scale (over the replacement level, a pitcher's innings weighted); line
// drives come from contact, and power lifts the ball and costs some strikeouts.
import assert from 'node:assert/strict';
import test from 'node:test';

import { AT_BAT_BALANCE, FIELDER_FATIGUE_BALANCE, PLAYER_DEVELOPMENT_BALANCE } from '../src/data';
import {
  assignActiveRoster,
  assignAllActiveRosters,
  battedBallShares,
  configureRandom,
  createBatterStats,
  createPitcherStats,
  crossValue,
  fielderLoadMultiplier,
  initTeams,
  matchupStrikeoutRate,
  MVP_INNINGS_WEIGHT,
  needsRestDay,
  recommendedLineup,
  repairLineup,
  resetRandom,
  restDayThreshold,
  type BatterStats,
  type FieldPosition,
  type PitcherStats,
  type Player,
  type Team,
} from '../src/engine';
import { seasonRunsAboveReplacement } from '../src/engine/careerValue';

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

function seeded<T>(seed: number, run: () => T): T {
  configureRandom(mulberry32(seed), () => 1_700_000_000_000);
  try {
    return run();
  } finally {
    resetRandom();
  }
}

test('a fielder tires faster with less stamina and past thirty, within set bounds', () => {
  const player = (stam: number, age: number) => ({ age, p: { stam } }) as Player;
  const { staminaLoad, ageLoad } = FIELDER_FATIGUE_BALANCE;
  // At the pivot and below the age the load is the position's own.
  assert.equal(fielderLoadMultiplier(player(staminaLoad.pivot, 25)), 1);
  assert.ok(fielderLoadMultiplier(player(40, 25)) > 1);
  assert.ok(fielderLoadMultiplier(player(85, 25)) < 1);
  assert.ok(fielderLoadMultiplier(player(60, 35)) > fielderLoadMultiplier(player(60, 30)));
  // Bounded both ways, however extreme the ratings and the age.
  assert.equal(fielderLoadMultiplier(player(150, 25)), staminaLoad.minimum);
  assert.equal(fielderLoadMultiplier(player(0, 45)), staminaLoad.maximum * (1 + ageLoad.maximum));
});

test('a club that minds fatigue more rests its regulars sooner', () => {
  const { minimum, maximum } = FIELDER_FATIGUE_BALANCE.restFrom;
  assert.equal(restDayThreshold(0.4), maximum);
  assert.equal(restDayThreshold(0.95), minimum);
  assert.ok(restDayThreshold(0.7) < restDayThreshold(0.6));
  const tired = { isP: false, fatigue: (minimum + maximum) / 2 } as Player;
  assert.equal(needsRestDay(tired, 0.9), true);
  assert.equal(needsRestDay(tired, 0.55), false);
  // Pitchers are rested by the rotation, not by this.
  assert.equal(needsRestDay({ ...tired, isP: true, fatigue: 99 } as Player, 0.9), false);
});

/** The giants with their recommended nine; one fielder at `index` worn out. */
function tiredRegular(index: number): { team: Team; saved: Player[]; regular: Player } {
  return seeded(7, () => {
    const teams = assignAllActiveRosters(initTeams());
    const saved = recommendedLineup(teams.giants);
    const entry = saved.find(
      (candidate, position) =>
        position >= index && !candidate._isDH && candidate._assignedPos !== '捕手',
    )!;
    const position = entry._assignedPos as FieldPosition;
    const savedIds = new Set(saved.map((candidate) => candidate.id));
    let benchGiven = false;
    const team: Team = {
      ...teams.giants,
      fielders: teams.giants.fielders.map((player) => {
        if (player.id === entry.id)
          return { ...player, fatigue: FIELDER_FATIGUE_BALANCE.restFrom.maximum + 10 };
        // One rested, registered bench player who can play the position.
        if (!benchGiven && !savedIds.has(player.id) && player.activeRoster !== false) {
          benchGiven = true;
          return { ...player, pos: position, fatigue: 0, injuryDays: 0 };
        }
        return player;
      }),
    };
    return { team, saved, regular: entry };
  });
}

test('a worn-out regular gets a day off when the bench can play his position', () => {
  const { team, saved, regular } = tiredRegular(0);
  const rested = repairLineup(team, saved, { restDay: true });
  const slot = saved.findIndex((entry) => entry.id === regular.id);
  assert.notEqual(rested.lineup[slot]!.id, regular.id);
  assert.deepEqual(
    rested.substitutions.map((entry) => [entry.outId, entry.reason]),
    [[regular.id, 'rest']],
  );
  // The stand-in plays the position, and everyone else keeps his place in the order.
  const standIn = team.fielders.find((player) => player.id === rested.lineup[slot]!.id)!;
  assert.ok(
    standIn.pos === regular._assignedPos ||
      standIn.positions?.some((entry) => entry.pos === regular._assignedPos),
  );
  saved.forEach((entry, index) => {
    if (index !== slot) assert.equal(rested.lineup[index]!.id, entry.id);
  });

  // Outside the regular season (no restDay) he plays as saved.
  const played = repairLineup(team, saved);
  assert.equal(played.lineup[slot]!.id, regular.id);
  assert.deepEqual(played.substitutions, []);

  // With nobody on the bench who can play there, he plays tired.
  const savedIds = new Set(saved.map((entry) => entry.id));
  const thin: Team = {
    ...team,
    fielders: team.fielders.map((player) =>
      savedIds.has(player.id) ? player : { ...player, activeRoster: false },
    ),
  };
  assert.equal(repairLineup(thin, saved, { restDay: true }).lineup[slot]!.id, regular.id);
});

test('a knock of a few days keeps a player on the first team; a longer injury does not', () => {
  seeded(11, () => {
    const team = assignAllActiveRosters(initTeams()).giants;
    const star = recommendedLineup(team)[0]!;
    const withStar = (changes: Partial<Player>): Team => ({
      ...team,
      fielders: team.fielders.map((player) =>
        player.id === star.id ? { ...player, ...changes } : player,
      ),
    });
    const registered = (club: Team) =>
      club.fielders.find((player) => player.id === star.id)?.activeRoster;
    const date = '2026-05-10';
    assert.equal(
      registered(
        assignActiveRoster(withStar({ injuryDays: 2, injurySeverity: 'light' }), { date }),
      ),
      true,
    );
    assert.equal(
      registered(assignActiveRoster(withStar({ injuryDays: 12, injurySeverity: 'mid' }), { date })),
      false,
    );
    // A light injury past the day-to-day games is still a trip to the farm.
    assert.equal(
      registered(
        assignActiveRoster(withStar({ injuryDays: 6, injurySeverity: 'light' }), { date }),
      ),
      false,
    );
  });
});

test('the longest injury still heals over the winter', () => {
  const { recoveryDays, winterRecoveryGames } = PLAYER_DEVELOPMENT_BALANCE.injury;
  // 7a: the heavy injuries reach a full season (60 to 150 games in the proposal).
  assert.ok(recoveryDays.heavy.maximum >= 143);
  assert.ok(winterRecoveryGames > recoveryDays.heavy.maximum);
});

function batting(changes: Partial<BatterStats>): BatterStats {
  return { ...createBatterStats('bat'), ...changes };
}

function pitching(changes: Partial<PitcherStats>): PitcherStats {
  return { ...createPitcherStats('pit'), ...changes };
}

test('the MVP measure sets an ace against a slugger, a closer below both', () => {
  const environment = { onBase: 0.31, slugging: 0.37, era: 3.2 };
  const hitter = { pos: '右翼手' } as Player,
    arm = { pos: '投手' } as unknown as Player;
  // .300 / .390 / .560 over 600 PA, 36 home runs.
  const slugger = batting({
    g: 140,
    pa: 600,
    ab: 520,
    h: 156,
    s: 90,
    d: 28,
    t: 2,
    hr: 36,
    bb: 70,
    hbp: 6,
    sf: 4,
  });
  // 190 innings at 1.50, and a closer's 60 innings at 1.00 with 40 saves.
  const ace = pitching({ g: 27, gs: 27, ip3: 570, er: 32 });
  const closer = pitching({ g: 60, ip3: 180, er: 7, sv: 40 });
  const sluggerValue = crossValue(hitter, slugger, environment),
    aceValue = crossValue(arm, ace, environment),
    closerValue = crossValue(arm, closer, environment);
  assert.ok(aceValue > sluggerValue, `ace ${aceValue} vs slugger ${sluggerValue}`);
  assert.ok(closerValue < sluggerValue);
  // Over the replacement level alone the slugger is worth more: the innings tip it.
  assert.ok(seasonRunsAboveReplacement(ace, environment) < sluggerValue);
  // A full season of innings is weighted by the whole lift, fewer by their share.
  assert.ok(
    Math.abs(
      aceValue -
        seasonRunsAboveReplacement(ace, environment) * (1 + MVP_INNINGS_WEIGHT.maximumLift),
    ) < 1e-9,
  );
  const third = MVP_INNINGS_WEIGHT.maximumLift / 3;
  assert.ok(
    Math.abs(closerValue - seasonRunsAboveReplacement(closer, environment) * (1 + third)) < 1e-9,
  );
  // A hitter is valued as seasonRunsAboveReplacement values him.
  assert.equal(sluggerValue, seasonRunsAboveReplacement(slugger, environment, '右翼手'));
});

test('line drives come from contact; power lifts the ball into the air', () => {
  const base = {
    pitcherGroundLevels: 0,
    batterOppoLevel: 0,
    batterPullLevel: 0,
    adjustedPower: 50,
    adjustedContact: 50,
    adjustedMovement: 50,
  };
  const average = battedBallShares(base),
    contact = battedBallShares({ ...base, adjustedContact: 90 }),
    power = battedBallShares({ ...base, adjustedPower: 90 });
  assert.ok(contact.line > average.line + 0.03);
  assert.equal(contact.fly, average.fly);
  assert.equal(power.line, average.line);
  assert.ok(power.fly > average.fly + 0.05);
  assert.ok(power.ground < average.ground);
  // The top of the contact scale is tapered, as the hit rate on contact is.
  const top = battedBallShares({ ...base, adjustedContact: 130 });
  assert.ok(top.line - contact.line < contact.line - average.line);
});

test('a slugger strikes out more than a singles hitter of the same contact', () => {
  const matchup = {
    adjustedVelocity: 60,
    adjustedMovement: 55,
    breakingBallContribution: 0,
    adjustedContact: 70,
    aceShield: 0,
  };
  const { powerSwingReference, powerSwingPerPoint } = AT_BAT_BALANCE.strikeout;
  const neutral = matchupStrikeoutRate(matchup);
  assert.equal(matchupStrikeoutRate({ ...matchup, adjustedPower: powerSwingReference }), neutral);
  const slugger = matchupStrikeoutRate({ ...matchup, adjustedPower: powerSwingReference + 30 }),
    singles = matchupStrikeoutRate({ ...matchup, adjustedPower: powerSwingReference - 20 });
  assert.ok(Math.abs(slugger - neutral - 30 * powerSwingPerPoint) < 1e-12);
  assert.ok(singles < neutral && neutral < slugger);
});
