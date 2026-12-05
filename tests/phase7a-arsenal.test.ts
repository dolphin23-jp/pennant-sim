// 7a: every pitch in a repertoire counts. A breaking ball's 変化量 adds to its キレ, each
// pitch's 制球 counts toward the walks, and the mix of fastballs and breaking balls decides
// how much of a batter's contact is his ミート直 and how much his ミート変. Each pitch's 制球
// moves with the overall 制球, and an older save's pitches are brought in line once.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  arsenalProfile,
  calcOVR,
  configureRandom,
  developPitchRepertoire,
  initTeams,
  matchupWalkRate,
  outPitchOf,
  pitchStuff,
  resetRandom,
  simAB,
  type PitchDefinition,
  type Player,
} from '../src/engine';
import { migrateSaveData } from '../src/state/save/migrate';
import {
  RATINGS_REVISION,
  syncPitchCommand,
  withCurrentRatings,
} from '../src/state/save/migrate/ratings';
import type { GameSaveData } from '../src/state/save/types';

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

const fastball = (ctl = 55): PitchDefinition => ({ type: '直球', shr: 60, brk: 50, ctl });

function basePlayers(): { pitcher: Player; batter: Player } {
  configureRandom(mulberry32(20260801), () => 1_700_000_000_000);
  try {
    const teams = initTeams();
    const pitcher = teams.giants.pitchers[0] as Player,
      batter = teams.tigers.fielders[0] as Player;
    return {
      pitcher: {
        ...pitcher,
        p: { ...pitcher.p, vel: 60, nobi: 55, ctrl: 55, stam: 70, pitches: [fastball()] },
        specialLevels: {},
        hand: { ...pitcher.hand, th: '右' },
      },
      batter: {
        ...batter,
        p: { ...batter.p, cf: 55, cb: 55, pw: 55, dc: 55, sp: 50 },
        specialLevels: {},
        hand: { ...batter.hand, bat: '右' },
        foreignProfile: undefined,
      },
    };
  } finally {
    resetRandom();
  }
}

function withPitches(pitcher: Player, pitches: PitchDefinition[]): Player {
  return { ...pitcher, p: { ...pitcher.p, pitches } };
}

/** Strikeouts and walks in `count` plate appearances on the same random stream. */
function rates(pitcher: Player, batter: Player, count = 8_000): { k: number; bb: number } {
  configureRandom(mulberry32(20260802), () => 1_700_000_000_000);
  let strikeouts = 0,
    walks = 0;
  try {
    for (let index = 0; index < count; index += 1) {
      const outcome = simAB(
        pitcher,
        batter,
        { pStam: 100, isPinch: false, isLead: false, outs: 0, bases: [false, false, false] },
        50,
        1,
        1,
        { homeRun: 1, hit: 1 },
        0,
      );
      if (outcome.result === 'K') strikeouts += 1;
      if (outcome.result === 'BB') walks += 1;
    }
  } finally {
    resetRandom();
  }
  return { k: strikeouts / count, bb: walks / count };
}

test('a breaking ball with more 変化量 has more stuff and strikes out more batters', () => {
  const { pitcher, batter } = basePlayers();
  const small = withPitches(pitcher, [
      fastball(),
      { type: 'スライダー', shr: 60, brk: 30, ctl: 50 },
    ]),
    big = withPitches(pitcher, [fastball(), { type: 'スライダー', shr: 60, brk: 90, ctl: 50 }]);
  // 60 points of 変化量 are 27 points of stuff, on the scale of a breaking ball's キレ.
  assert.ok(arsenalProfile(big.p).breakingStuff > arsenalProfile(small.p).breakingStuff + 25);
  const smallRates = rates(small, batter),
    bigRates = rates(big, batter);
  assert.ok(
    bigRates.k > smallRates.k + 0.012,
    `expected more strikeouts with more break: ${smallRates.k} -> ${bigRates.k}`,
  );
});

test("each pitch's 制球 counts toward the walks, not only the overall 制球", () => {
  const { pitcher, batter } = basePlayers();
  const wild = withPitches(pitcher, [
      fastball(30),
      { type: 'スライダー', shr: 60, brk: 60, ctl: 25 },
      { type: 'フォーク', shr: 58, brk: 60, ctl: 25 },
    ]),
    sharp = withPitches(pitcher, [
      fastball(80),
      { type: 'スライダー', shr: 60, brk: 60, ctl: 80 },
      { type: 'フォーク', shr: 58, brk: 60, ctl: 80 },
    ]);
  assert.equal(wild.p.ctrl, sharp.p.ctrl);
  assert.ok(arsenalProfile(sharp.p).command > arsenalProfile(wild.p).command + 15);
  // The walk model's own gap (about 1.5 points of PA), then the at-bats bear it out (30,000
  // each, so the sampled gap sits well clear of the bound).
  const walkGap =
    matchupWalkRate(arsenalProfile(wild.p).command, 55) -
    matchupWalkRate(arsenalProfile(sharp.p).command, 55);
  assert.ok(walkGap > 0.012, `walk model gap ${walkGap}`);
  const wildRates = rates(wild, batter, 30_000),
    sharpRates = rates(sharp, batter, 30_000);
  assert.ok(
    wildRates.bb > sharpRates.bb + 0.01,
    `expected more walks with wild pitches: ${sharpRates.bb} -> ${wildRates.bb}`,
  );
  // The overall 制球 still leads: the pitches move the command by about a third.
  const spread = arsenalProfile(sharp.p).command - arsenalProfile(wild.p).command;
  assert.ok(spread < 25, `pitch control moved the command by ${spread}`);
});

test('a deep repertoire throws fewer fastballs, so the batter needs his ミート変 more', () => {
  const { pitcher } = basePlayers();
  const one = arsenalProfile(
      withPitches(pitcher, [fastball(), { type: 'スライダー', shr: 60, brk: 60, ctl: 50 }]).p,
    ),
    three = arsenalProfile(
      withPitches(pitcher, [
        fastball(),
        { type: 'スライダー', shr: 60, brk: 60, ctl: 50 },
        { type: 'カーブ', shr: 60, brk: 60, ctl: 50 },
        { type: 'フォーク', shr: 60, brk: 60, ctl: 50 },
      ]).p,
    );
  assert.ok(three.fastballShare < one.fastballShare - 0.05);
  // Three equal pitches are harder to sit on than one: the depth adds to the stuff.
  assert.ok(three.breakingStuff > one.breakingStuff + 3);
  for (const profile of [one, three]) {
    const total = profile.usage.reduce((sum, entry) => sum + entry.share, 0);
    assert.ok(Math.abs(total - 1) < 1e-9);
  }
  // Without a breaking ball the fastball is thrown most and the overall 制球 is the command.
  const none = arsenalProfile({ vel: 60, ctrl: 57, pitches: [fastball(40)] });
  assert.equal(none.breakingStuff, 50);
  assert.equal(none.command, 57);
  assert.equal(none.fastballShare, 0.7);
});

test('the 決め球 is the breaking ball with the most stuff, キレ and 変化量 together', () => {
  const sharp: PitchDefinition = { type: 'スライダー', shr: 70, brk: 35, ctl: 50 },
    big: PitchDefinition = { type: 'カーブ', shr: 64, brk: 70, ctl: 50 };
  assert.ok(pitchStuff(big) > pitchStuff(sharp));
  assert.equal(outPitchOf([fastball(), sharp, big]), big);
  assert.equal(outPitchOf([fastball()]), undefined);
});

test("the 総合力 reads the repertoire's command and stuff", () => {
  const { pitcher } = basePlayers();
  const wild = withPitches(pitcher, [
      fastball(30),
      { type: 'スライダー', shr: 60, brk: 60, ctl: 25 },
    ]),
    sharp = withPitches(pitcher, [fastball(80), { type: 'スライダー', shr: 60, brk: 60, ctl: 80 }]),
    flat = withPitches(pitcher, [fastball(55), { type: 'スライダー', shr: 60, brk: 35, ctl: 55 }]),
    big = withPitches(pitcher, [fastball(55), { type: 'スライダー', shr: 60, brk: 85, ctl: 55 }]);
  assert.ok(calcOVR(sharp) > calcOVR(wild));
  assert.ok(calcOVR(big) > calcOVR(flat));
});

test("each pitch's 制球 moves with the overall 制球", () => {
  const before = {
    vel: 60,
    nobi: 55,
    ctrl: 50,
    pitches: [fastball(50), { type: 'スライダー', shr: 60, brk: 60, ctl: 42 }],
  } as Player['p'];
  const after = { ...before, ctrl: 58 } as Player['p'];
  const pitches = developPitchRepertoire(before, after);
  assert.equal(pitches[0]?.ctl, 58);
  assert.equal(pitches[1]?.ctl, 50);
  const declined = developPitchRepertoire(before, { ...before, ctrl: 44 } as Player['p']);
  assert.equal(declined[1]?.ctl, 36);
});

test("an older save's pitches move by how far the 制球 has come since the draft, once", () => {
  const { pitcher } = basePlayers();
  const veteran: Player = {
    ...pitcher,
    p: {
      ...pitcher.p,
      ctrl: 68,
      // Drafted at about 52: the fastball kept that and the slider its draft-day 44.
      pitches: [fastball(52), { type: 'スライダー', shr: 60, brk: 60, ctl: 44 }],
    },
  };
  const synced = syncPitchCommand(veteran);
  assert.deepEqual(
    synced.p.pitches?.map((pitch) => pitch.ctl),
    [68, 60],
  );
  // Doing it again changes nothing, and a fielder is left alone.
  assert.equal(syncPitchCommand(synced), synced);
  const fielder = { ...veteran, isP: false };
  assert.equal(syncPitchCommand(fielder), fielder);

  // A save from before 7a is synced wherever its pitchers are; a later one is left alone.
  const teams = initTeams();
  const legacy = {
    teams: {
      ...teams,
      giants: { ...teams.giants, pitchers: [veteran] },
      tigers: { ...teams.tigers, pitchers: [] },
    },
    overseasPlayers: [veteran],
    offseason: { faMarket: [veteran] },
  } as unknown as Partial<GameSaveData>;
  const migrated = withCurrentRatings(legacy) as {
    teams: GameSaveData['teams'];
    overseasPlayers: Player[];
    offseason: { faMarket: Player[] };
  };
  for (const player of [
    migrated.teams.giants.pitchers[0],
    migrated.overseasPlayers[0],
    migrated.offseason.faMarket[0],
  ])
    assert.deepEqual(
      player?.p.pitches?.map((pitch) => pitch.ctl),
      [68, 60],
    );
  // Untouched parts are the same objects (no copy of the whole world).
  assert.equal(migrated.teams.tigers, legacy.teams?.tigers);
  const current = { ...legacy, ratingsRevision: RATINGS_REVISION };
  assert.equal(withCurrentRatings(current), current);

  // Through the whole migration: marked, so a second load does not move them again.
  const once = migrateSaveData({
    ...legacy,
    playerTeam: 'giants',
    season: { year: 2030, schedule: [] },
  });
  assert.ok(once);
  assert.equal(once.ratingsRevision, RATINGS_REVISION);
  assert.deepEqual(
    once.teams.giants.pitchers[0]?.p.pitches?.map((pitch) => pitch.ctl),
    [68, 60],
  );
  // A pitcher of a marked save keeps his fastball's 制球 off his 制球 (as one drafted since
  // 7a does): a second load leaves him as he is.
  const later = JSON.parse(JSON.stringify(once)) as GameSaveData;
  later.teams.giants.pitchers[0]!.p.pitches![0]!.ctl = 61;
  const twice = migrateSaveData(later);
  assert.deepEqual(
    twice?.teams.giants.pitchers[0]?.p.pitches?.map((pitch) => pitch.ctl),
    [61, 60],
  );
});
