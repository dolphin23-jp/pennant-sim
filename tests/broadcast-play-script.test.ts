import assert from 'node:assert/strict';
import test from 'node:test';

import { BALLPARKS } from '../src/data/ballparks';
import {
  accumulateStatsAll,
  buildPlayLog,
  configureRandom,
  generateSchedule,
  initTeams,
  resetRandom,
  simulateGame,
} from '../src/engine';
import type { AccumulatedStats, TeamKey } from '../src/engine';
import { cameraBasis, project, viewProjection } from '../src/components/live/broadcast/camera';
import {
  BroadcastDirector,
  momentFor,
  onScreen,
  type Moment,
} from '../src/components/live/broadcast/director';
import { buildSkeleton } from '../src/components/live/broadcast/figures';
import {
  BASES,
  baseAt,
  distance,
  fenceProfile,
  polar,
} from '../src/components/live/broadcast/fieldGeometry';
import { pitchPath } from '../src/components/live/broadcast/pitchFlight';
import { arrival } from '../src/components/live/broadcast/pitchScene';
import {
  buildPlayScript,
  hasFieldPlay,
  scriptTime,
  screenSeconds,
  type PlayScript,
} from '../src/components/live/broadcast/playScript';
import {
  STILL,
  callOutPose,
  divePose,
  fieldPose,
  pitchPose,
  runPose,
  slidePose,
  swingPose,
  throwPose,
} from '../src/components/live/broadcast/poses';
import { WIPE } from '../src/components/live/broadcast/replay';
import { buildLiveGame, type LiveGame } from '../src/components/live/liveTimeline';
import { replayAtBat } from '../src/components/live/pitchReplay';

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

function playedGames(count: number, seed: number): LiveGame[] {
  configureRandom(mulberry32(seed), () => Date.UTC(2026, 0, 1));
  try {
    const teams = initTeams();
    const schedule = generateSchedule(2026, { rainoutRate: 0, maxRainouts: 0 });
    const rotations = Object.fromEntries(Object.keys(teams).map((key) => [key, 0])) as Record<
      TeamKey,
      number
    >;
    let accumulated: AccumulatedStats = {};
    return schedule.slice(0, count).map((game) => {
      const result = simulateGame(
        game.homeKey,
        game.awayKey,
        teams,
        null,
        null,
        rotations[game.homeKey],
        rotations[game.awayKey],
        accumulated,
        null,
        null,
        game.date,
      );
      accumulated = accumulateStatsAll(result, accumulated);
      rotations[game.homeKey] += 1;
      rotations[game.awayKey] += 1;
      return buildLiveGame(buildPlayLog(game.id, game.date, result));
    });
  } finally {
    resetRandom();
  }
}

const GAMES = playedGames(16, 7);

const finite = (value: unknown): boolean => {
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(finite);
  if (value && typeof value === 'object') return Object.values(value).every(finite);
  return true;
};

function scriptsOf(game: LiveGame) {
  const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
  return game.frames
    .filter((frame) => hasFieldPlay(frame))
    .map((frame) => ({
      frame,
      script: buildPlayScript(
        game.gameId,
        frame,
        frame.index % 2 ? 'L' : 'R',
        fence,
        frame.battingTeam === game.homeKey,
      ),
    }));
}

function endOf(script: PlayScript, id: string) {
  const actor = script.actors.find((candidate) => candidate.id === id)!;
  return actor.moves.at(-1)?.to ?? actor.start;
}

test('every play has a script whose runners end where the record puts them', () => {
  let plays = 0;
  let inconsistent = 0;
  for (const game of GAMES)
    for (const { frame, script } of scriptsOf(game)) {
      plays += 1;
      if (!script.consistent) {
        inconsistent += 1;
        continue;
      }
      const tag = `${game.gameId}#${frame.index} ${frame.result} ${frame.desc}`;
      assert.equal(script.scores.length, frame.runs, `runs scored ${tag}`);
      for (const plan of script.runners) {
        if (frame.outs >= 3) continue;
        if (plan.to !== null && plan.to >= 1 && plan.to <= 3)
          assert.ok(
            distance(endOf(script, plan.id), baseAt(plan.to)) <= 0.6,
            `${plan.id} on base ${plan.to}: ${tag}`,
          );
        else {
          const actor = script.actors.find((candidate) => candidate.id === plan.id)!;
          assert.notEqual(actor.exit, undefined, `${plan.id} leaves the field: ${tag}`);
        }
      }
    }
  assert.ok(plays > 300, `enough plays (${plays})`);
  // The record can (rarely) leave a runner nowhere a play could put them: those plays are
  // shown without the runner, never wrongly.
  assert.ok(inconsistent / plays < 0.01, `inconsistent ${inconsistent} of ${plays}`);
});

test('the ball and the actors move continuously, in finite time', () => {
  for (const game of GAMES)
    for (const { frame, script } of scriptsOf(game)) {
      const tag = `${game.gameId}#${frame.index} ${frame.result}`;
      assert.ok(
        finite(script.actors) && finite(script.ball) && finite(script.calls),
        `finite ${tag}`,
      );
      let previous: number | null = null;
      for (const segment of script.ball) {
        assert.ok(segment.t1 >= segment.t0, `ball segment forward ${tag}`);
        if (previous !== null)
          assert.ok(Math.abs(segment.t0 - previous) < 1e-6, `ball continues ${tag}`);
        previous = segment.t1;
      }
      for (const actor of script.actors) {
        let at = 0;
        for (const move of actor.moves) {
          assert.ok(move.t0 >= at - 1e-6, `${actor.id} moves in order ${tag}`);
          assert.ok(move.t1 >= move.t0, `${actor.id} move forward ${tag}`);
          at = move.t1;
        }
      }
      assert.ok(script.duration > 0 && script.duration <= 22, `duration ${script.duration} ${tag}`);
      const seconds = screenSeconds(script);
      assert.ok(seconds > 1 && seconds <= 12, `on screen ${seconds.toFixed(2)}s ${tag}`);
      // Screen time and script time map onto each other.
      for (const shown of [0, seconds / 3, seconds / 2, seconds])
        assert.ok(
          Math.abs(onScreen(script, scriptTime(script, shown)) - shown) < 1e-6,
          `time round trip ${tag}`,
        );
    }
});

test('a script is the same every time it is built', () => {
  const game = GAMES[0]!;
  const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
  for (const frame of game.frames.filter((candidate) => hasFieldPlay(candidate)).slice(0, 30)) {
    const a = buildPlayScript(game.gameId, frame, 'R', fence, true);
    const b = buildPlayScript(game.gameId, frame, 'R', fence, true);
    assert.deepEqual(a, b);
  }
});

test('every park has a fence in range, deepest toward center', () => {
  for (const [key, spec] of Object.entries(BALLPARKS)) {
    const fence = fenceProfile(spec);
    const center = fence.at(0);
    const left = fence.at(-44);
    const right = fence.at(44);
    for (const reach of [center, left, right])
      assert.ok(reach > 85 && reach < 135, `${key} fence ${reach}`);
    assert.ok(center > left && center > right, `${key} deepest in center`);
  }
});

test('the park layer and the figures project a point to the same pixel', () => {
  const viewport = { width: 960, height: 540 };
  const basis = cameraBasis(
    { position: { x: 4, y: -46, z: 27 }, target: { x: 6, y: 30, z: 0 }, fov: 30 },
    viewport,
  );
  const matrix = viewProjection(basis);
  for (const point of [...BASES.map((base) => ({ ...base, z: 0 })), { ...polar(-30, 90), z: 12 }]) {
    const mine = project(basis, point);
    const clip = [0, 1, 2, 3].map(
      (row) =>
        matrix[row]! * point.x +
        matrix[4 + row]! * point.y +
        matrix[8 + row]! * point.z +
        matrix[12 + row]!,
    );
    const x = ((clip[0]! / clip[3]! + 1) / 2) * viewport.width;
    const y = ((1 - clip[1]! / clip[3]!) / 2) * viewport.height;
    assert.ok(
      Math.abs(x - mine.x) < 0.01 && Math.abs(y - mine.y) < 0.01,
      `${x},${y} vs ${mine.x},${mine.y}`,
    );
  }
  const center = project(basis, { x: 6, y: 30, z: 0 });
  assert.ok(Math.abs(center.x - 480) < 1e-6 && Math.abs(center.y - 270) < 1e-6);
});

test('every pose builds a whole skeleton', () => {
  const poses = [
    ...Object.values(STILL),
    ...[0, 0.2, 0.4, 0.6, 0.74, 0.9, 1].map(pitchPose),
    ...[0, 0.3, 0.5, 0.75, 1].map((phase) => swingPose(phase)),
    ...[0, 0.5, 1].flatMap((phase) => [
      fieldPose(phase),
      throwPose(phase),
      divePose(phase),
      slidePose(phase),
      callOutPose(phase),
    ]),
    ...[0, 0.25, 0.5, 0.75].map((cycle) => runPose(cycle, 1)),
  ];
  for (const pose of poses) {
    if (!pose) continue;
    const skeleton = buildSkeleton(pose, { x: 3, y: 20 }, { x: 0, y: -1 }, 1.3);
    assert.ok(finite(skeleton), 'finite joints');
    // Feet on the ground, head above them.
    assert.ok(skeleton.head.z > skeleton.ankleL.z && skeleton.head.z > skeleton.ankleR.z);
  }
});

test('each pitch reaches the plate on the replay tick', () => {
  const game = GAMES[1]!;
  const frame = game.frames.find(
    (candidate) => !candidate.intentional && candidate.result !== 'SB' && candidate.result !== 'CS',
  )!;
  const atBat = replayAtBat(game.gameId, frame, null, null);
  assert.ok(atBat.pitches.length > 0);
  const delay = 1.85;
  for (let k = 1; k < atBat.pitches.length; k++) {
    const moment = momentFor(
      { frame: frame.index, pitch: k, resolved: false, elapsed: delay, frameElapsed: 10, delay },
      frame,
      atBat.pitches,
      atBat.throws,
    ) as Extract<Moment, { kind: 'pitch' }>;
    const pitch = atBat.pitches[k]!;
    assert.equal(moment.kind, 'pitch');
    assert.equal(moment.index, k);
    // tau is time into the delivery: at the tick it is the pitch's arrival.
    assert.ok(
      Math.abs(moment.tau - arrival(pitchPath(pitch, atBat.throws, pitch.call === 'inPlay'))) <
        1e-9,
    );
  }
});

test('the director composes every moment of a game into a finite picture', () => {
  const game = GAMES[2]!;
  const director = new BroadcastDirector({
    gameId: game.gameId,
    fence: fenceProfile(BALLPARKS[game.homeKey as TeamKey]),
    home: [240, 240, 240],
    away: [200, 30, 40],
    homeKey: game.homeKey,
  });
  const viewport = { width: 960, height: 480 };
  for (const frame of game.frames) {
    const atBat = replayAtBat(game.gameId, frame, null, null);
    const timing = director.playTiming(frame, atBat.batterSide);
    const moments: Moment[] = [
      { kind: 'pitch', index: 0, tau: -1, time: 0.5 },
      { kind: 'pitch', index: 0, tau: 0.6, time: 2 },
      { kind: 'pitch', index: Math.max(0, atBat.pitches.length - 1), tau: 1.6, time: 6 },
    ];
    if (timing) {
      assert.ok(timing.seconds > 0);
      if (timing.banner !== null)
        assert.ok(timing.banner >= 0 && timing.banner <= timing.seconds + 1e-9);
      for (const shown of [0, 0.3, 1, timing.seconds / 2, timing.seconds])
        moments.push({ kind: 'play', shown, time: shown });
    }
    for (const moment of moments) {
      const picture = director.compose(moment, frame, atBat, viewport);
      assert.ok(finite(picture.camera) && picture.camera.fov > 0, `camera ${frame.index}`);
      assert.ok(finite(picture.ball.at), `ball ${frame.index}`);
      for (const { figure } of picture.figures)
        assert.ok(finite(figure.at) && finite(figure.pose), `${figure.id} ${frame.index}`);
    }
  }
});

test('replays come after the play, stay short, and compose into finite pictures', () => {
  const viewport = { width: 960, height: 480 };
  const kinds = new Map<string, number>();
  let fireworks = 0;
  for (const game of GAMES.slice(0, 8)) {
    const director = new BroadcastDirector({
      gameId: game.gameId,
      fence: fenceProfile(BALLPARKS[game.homeKey as TeamKey]),
      home: [240, 240, 240],
      away: [200, 30, 40],
      homeKey: game.homeKey,
    });
    for (const frame of game.frames) {
      const atBat = replayAtBat(game.gameId, frame, null, null);
      const timing = director.playTiming(frame, atBat.batterSide);
      const plan = director.replay(frame, atBat.batterSide);
      if (!timing || !plan || !timing.replay) {
        assert.equal(timing?.replay ?? null, null, `replay without a plan ${frame.index}`);
        continue;
      }
      kinds.set(plan.kind, (kinds.get(plan.kind) ?? 0) + 1);
      const script = director.script(frame, atBat.batterSide);
      assert.ok(plan.from < plan.to && plan.to - plan.from <= 2.4 + 1e-9, `window ${frame.index}`);
      assert.ok(plan.from >= (plan.kind === 'homeRun' ? -0.5 : 0) - 1e-9, `start ${frame.index}`);
      assert.ok(plan.to <= script.duration + 1e-9, `end ${frame.index}`);
      assert.ok(plan.pace > 0.2 && plan.pace < 1, `pace ${frame.index}`);
      if (plan.kind === 'homeRun') assert.equal(frame.result, 'HR');
      assert.ok(
        timing.replay.start >= timing.seconds + 0.4 - 1e-9,
        `after the play ${frame.index}`,
      );
      assert.ok(
        timing.replay.length > WIPE * 2 && timing.replay.length < 8,
        `length ${frame.index}`,
      );
      const { start, length } = timing.replay;
      for (const into of [
        0,
        WIPE * 0.4,
        WIPE * 0.6,
        WIPE + 0.05,
        length / 2,
        length - WIPE - 0.05,
        length - 0.1,
      ]) {
        const picture = director.compose(
          { kind: 'play', shown: start + into, time: start + into },
          frame,
          atBat,
          viewport,
        );
        assert.ok(
          finite(picture.camera) && picture.camera.fov > 0,
          `camera ${frame.index} +${into}`,
        );
        assert.ok(finite(picture.ball.at), `ball ${frame.index} +${into}`);
        for (const { figure } of picture.figures)
          assert.ok(
            finite(figure.at) && finite(figure.pose),
            `${figure.id} ${frame.index} +${into}`,
          );
        assert.ok(picture.replay, `replay layer ${frame.index} +${into}`);
        if (into > WIPE && into < length - WIPE) assert.equal(picture.shot, 'replay');
      }
      // At the fastest speed there is none.
      const skipped = director.compose(
        { kind: 'play', shown: start + length / 2, time: 0 },
        frame,
        atBat,
        viewport,
        { replays: false },
      );
      assert.equal(skipped.replay, null);
      assert.notEqual(skipped.shot, 'replay');
      // Past the replay, the broadcast is back on the field.
      const after = director.compose(
        { kind: 'play', shown: start + length + 0.2, time: 0 },
        frame,
        atBat,
        viewport,
      );
      assert.equal(after.replay, null);
      if (frame.result === 'HR' && script.landing) {
        const landed = onScreen(script, script.landing.t);
        const show = director.compose(
          { kind: 'play', shown: landed + 1, time: 0 },
          frame,
          atBat,
          viewport,
        );
        if (show.fireworks) fireworks++;
      }
    }
  }
  for (const kind of ['homeRun', 'doublePlay', 'slide', 'dive'])
    assert.ok((kinds.get(kind) ?? 0) > 0, `no ${kind} replay in ${JSON.stringify([...kinds])}`);
  assert.ok(fireworks > 0, 'fireworks after a home run');
});

test('a home run follows the ball, the seats, then the trot home, with the skip out of sight', () => {
  const viewport = { width: 960, height: 480 };
  let checked = 0;
  for (const game of GAMES) {
    const director = new BroadcastDirector({
      gameId: game.gameId,
      fence: fenceProfile(BALLPARKS[game.homeKey as TeamKey]),
      home: [240, 240, 240],
      away: [200, 30, 40],
      homeKey: game.homeKey,
    });
    for (const frame of game.frames) {
      if (frame.result !== 'HR') continue;
      const atBat = replayAtBat(game.gameId, frame, null, null);
      const script = director.script(frame, atBat.batterSide);
      const timing = director.playTiming(frame, atBat.batterSide)!;
      const stageAt = (shown: number) =>
        director
          .compose({ kind: 'play', shown, time: shown }, frame, atBat, viewport)
          .cut.split(':')
          .at(-1);
      const stages: string[] = [];
      for (let shown = 0.5; shown < timing.seconds; shown += 0.05) stages.push(stageAt(shown)!);
      const trot = stages.filter((stage) => stage === 'trot').length * 0.05;
      assert.ok(trot >= 1, `trot on screen ${trot.toFixed(2)}s in ${frame.index}`);
      // The trot's skipped stretch happens while the camera is on the seats.
      for (const cut of script.cuts)
        assert.equal(
          stageAt(onScreen(script, cut.from) + 0.01),
          'stands',
          `skip in ${frame.index}`,
        );
      checked++;
    }
  }
  assert.ok(checked > 3);
});
