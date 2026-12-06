// Who takes the ball late in a game: the closer from the ninth in a save situation or a tie,
// the second closer straight after him, the other closer arm in the high-leverage innings,
// and a starter who is throwing a no-hitter, a shutout or a dominant game finishing it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { PITCHER_USAGE_BALANCE } from '../src/data';
import {
  configureRandom,
  initTeams,
  resetRandom,
  resolveClosers,
  resolveStarterRotation,
  simHalf,
  strategicBestLineup,
  strategicPitcherPlan,
  teamStrategyFor,
} from '../src/engine';
import type { AtBatLogEntry, GameState, Player } from '../src/engine';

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

interface LateSituation {
  /** 1-based inning; the home club is in the field (top half). */
  inning: number;
  /** The home club's lead (0 is a tie). */
  lead: number;
  onMound: 'starter' | 'firstCloser' | 'reliever';
  /** Pitches thrown by the pitcher on the mound, or relative to the starter's usual limit. */
  pitches: number | ((usualStarterLimit: number) => number);
  starterRuns?: number;
  starterHits?: number;
  /** Middle-relief order to use instead of the AI's. */
  bullpenFirst?: Array<'firstCloser' | 'secondCloser'>;
}

/** Play the top of a late inning from a set-up situation; returns who threw first. */
function playLateHalf(situation: LateSituation) {
  configureRandom(mulberry32(5150), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const home = teams.giants,
      away = teams.tigers,
      homeStrategy = teamStrategyFor('giants'),
      plan = strategicPitcherPlan(home, homeStrategy, {});
    const [firstCloser, secondCloser] = resolveClosers(home, plan.closerPriority) as [
      Player,
      Player,
    ];
    const starter = resolveStarterRotation(home, plan.rotationOrder)[0]!;
    const awayStarter = resolveStarterRotation(away)[0]!;
    const reliever = home.pitchers.find(
      (pitcher) =>
        pitcher.role !== '先発' &&
        pitcher.activeRoster !== false &&
        pitcher.id !== firstCloser.id &&
        pitcher.id !== secondCloser.id,
    )!;
    const onMound = { starter, firstCloser, reliever }[situation.onMound];
    const balance = PITCHER_USAGE_BALANCE.pitchCount;
    const usualStarterLimit =
      balance.starterBase +
      starter.p.stam * balance.starterStaminaShare -
      (homeStrategy.bullpenAggression - 1) * 16;
    const pitches =
      typeof situation.pitches === 'number'
        ? situation.pitches
        : Math.round(situation.pitches(usualStarterLimit));
    const score = {
      home: 1 + Math.max(0, situation.lead),
      away: 1 + Math.max(0, -situation.lead),
    };
    const outing = (pitcher: Player, isStarter: boolean, runsCharged: number) => ({
      pitcherId: pitcher.id,
      side: 'home' as const,
      isStarter,
      enteredInning: isStarter ? 1 : situation.inning,
      enteredOuts: 0,
      enteredRunners: 0,
      scoreOnEntry: isStarter ? { home: 0, away: 0 } : { ...score },
      scoreOnExit: { ...score },
      entrySeq: 0,
      outsRecorded: isStarter ? (situation.inning - 1) * 3 : 0,
      runsCharged,
    });
    const hit = (index: number): AtBatLogEntry => ({
      inning: 1 + (index % Math.max(1, situation.inning - 1)),
      isBot: false,
      batter: 'b',
      batterId: `hitter-${index}`,
      bSide: 'tigers',
      pitcher: starter.name,
      pitcherId: starter.id,
      pSide: 'giants',
      result: '1B',
      rbi: 0,
      desc: 'b、中安打',
      snap: { home: 0, away: 0 },
    });
    const gameState: GameState = {
      stage: 'regular',
      teams: { home, away },
      lineups: { home: strategicBestLineup(home).lineup, away: strategicBestLineup(away).lineup },
      park: home.park,
      matchupCounts: {},
      score,
      innings: [],
      atBatLog: Array.from({ length: situation.starterHits ?? 0 }, (_, index) => hit(index)),
      changes: [],
      curP: { home: onMound, away: awayStarter },
      pc: { home: pitches, away: 0 },
      batIdx: { home: 0, away: 0 },
      usedR: { home: new Set([starter.id, onMound.id]), away: new Set([awayStarter.id]) },
      starterH: starter,
      starterA: awayStarter,
      appearances: [
        outing(starter, true, situation.starterRuns ?? 0),
        ...(onMound === starter ? [] : [outing(onMound, false, 0)]),
      ],
      scoringSequence: [],
      managementLog: [],
      postGameEvents: { awakenings: [], injuries: [] },
    };
    const ids = { firstCloser: firstCloser.id, secondCloser: secondCloser.id };
    const half = simHalf(
      gameState,
      'away',
      situation.inning - 1,
      {},
      {
        battingStrategy: teamStrategyFor('tigers'),
        fieldingStrategy: homeStrategy,
        closerPriority: plan.closerPriority,
        bullpenPriority: situation.bullpenFirst
          ? [...situation.bullpenFirst.map((slot) => ids[slot]), ...plan.bullpenPriority]
          : plan.bullpenPriority,
      },
    );
    const change = (gameState.managementLog ?? []).find(
      (decision) => decision.type === 'pitchingChange' && decision.playIndex === 0,
    );
    return {
      first: half.atBats[0]!.pitcherId,
      reason: change?.reason ?? '',
      starter: starter.id,
      reliever: reliever.id,
      ...ids,
    };
  } finally {
    resetRandom();
  }
}

test('抑えが球数の限界に達したら、中継ぎを挟まずもう1人の抑えが登板する', () => {
  const late = playLateHalf({ inning: 9, lead: 1, onMound: 'firstCloser', pitches: 40 });
  assert.equal(late.first, late.secondCloser, '2人目の抑えがそのまま引き継ぐ');
  assert.match(late.reason, /2人目の抑え/);
  // In extra innings of a tie as well.
  const extra = playLateHalf({ inning: 11, lead: 0, onMound: 'firstCloser', pitches: 40 });
  assert.equal(extra.first, extra.secondCloser);
});

test('その日の抑えだけを9回に残し、2人目の抑えは接戦の中盤以降に起用される', () => {
  // The manager's order puts the second closer first: he takes the seventh of a close game.
  const seventh = playLateHalf({
    inning: 7,
    lead: 1,
    onMound: 'reliever',
    pitches: 40,
    bullpenFirst: ['secondCloser'],
  });
  assert.equal(seventh.first, seventh.secondCloser);
  // Today's closer is kept for the ninth even at the top of the order.
  const kept = playLateHalf({
    inning: 8,
    lead: 1,
    onMound: 'reliever',
    pitches: 40,
    bullpenFirst: ['firstCloser', 'secondCloser'],
  });
  assert.equal(kept.first, kept.secondCloser);
  // Into the ninth, the first closer takes over from the second one.
  const ninth = playLateHalf({ inning: 9, lead: 2, onMound: 'reliever', pitches: 0 });
  assert.equal(ninth.first, ninth.firstCloser);
});

test('ノーヒットノーラン継続中の先発は、疲れ切るまで9回のマウンドを譲らない', () => {
  // Past his usual pitch limit, but inside the extra pitches a no-hitter earns.
  const bid = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: (limit) => limit + 12,
  });
  assert.equal(bid.first, bid.starter, '無安打の先発が続投する');
  // Clearly spent: the closer comes in.
  const spent = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: (limit) => limit + PITCHER_USAGE_BALANCE.pitchCount.noHitBid.extraPitches + 10,
  });
  assert.equal(spent.first, spent.firstCloser);
  // With a hit allowed the same pitch count is past his limit.
  const hit = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: (limit) => limit + 12,
    starterHits: 1,
  });
  assert.equal(hit.first, hit.firstCloser);
});

test('完封・好投中の先発は球数に余裕があれば9回も続投し、そうでなければ抑えに代わる', () => {
  // An inning's work left (the limit varies by a few pitches from day to day).
  const { pitchesForInning } = PITCHER_USAGE_BALANCE.pitchCount.lateStarter;
  const withPitchesLeft = (limit: number) => limit - pitchesForInning - 10;
  const shutout = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: withPitchesLeft,
    starterHits: 6,
  });
  assert.equal(shutout.first, shutout.starter, '完封ペースの先発が続投する');
  const dominant = playLateHalf({
    inning: 9,
    lead: 2,
    onMound: 'starter',
    pitches: withPitchesLeft,
    starterRuns: 1,
    starterHits: 3,
  });
  assert.equal(dominant.first, dominant.starter, '1失点・走者3人の先発が続投する');
  const hitHard = playLateHalf({
    inning: 9,
    lead: 2,
    onMound: 'starter',
    pitches: withPitchesLeft,
    starterRuns: 2,
    starterHits: 7,
  });
  assert.equal(hitHard.first, hitHard.firstCloser, '2失点の先発はセーブ機会で抑えに代わる');
  // 8c: the reason names the score that called for the closer (「2点リードで抑えを投入」),
  // not the rule 「9回以降の…3点差以内…クローザーを投入」.
  assert.equal(hitHard.reason, '2点リードで抑えを投入');
  // Still under his limit, but without an inning's work left he is not sent out for the
  // ninth: the closer starts it rather than relieving him halfway through.
  const shortOfAnInning = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: (limit) => limit - 10,
    starterHits: 6,
  });
  assert.ok(pitchesForInning > 15);
  assert.equal(shortOfAnInning.first, shortOfAnInning.firstCloser, '1イニング分の球数がない');
  const tired = playLateHalf({
    inning: 9,
    lead: 1,
    onMound: 'starter',
    pitches: (limit) => limit + 12,
    starterHits: 6,
  });
  assert.equal(tired.first, tired.firstCloser, '球数の尽きた完封ペースの先発も抑えに代わる');
});

test('大量リードの9回は抑えを使わない', () => {
  const cruising = playLateHalf({
    inning: 9,
    lead: 5,
    onMound: 'starter',
    pitches: (limit) => limit - 12,
    starterRuns: 3,
    starterHits: 8,
  });
  assert.equal(cruising.first, cruising.starter);
  const spent = playLateHalf({
    inning: 9,
    lead: 5,
    onMound: 'starter',
    pitches: (limit) => limit + 12,
    starterRuns: 3,
    starterHits: 8,
  });
  assert.notEqual(spent.first, spent.firstCloser);
  assert.notEqual(spent.first, spent.starter);
  assert.doesNotMatch(spent.reason, /クローザー|抑え/);
});
