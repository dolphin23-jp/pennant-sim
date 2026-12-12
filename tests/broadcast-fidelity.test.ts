import assert from 'node:assert/strict';
import test from 'node:test';

import { BALLPARKS } from '../src/data/ballparks';
import type { TeamKey } from '../src/engine';
import type { SceneEnv } from '../src/components/live/broadcast/broadcastScene';
import { BroadcastDirector, fittedScript } from '../src/components/live/broadcast/director';
import { fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { measurePlay, type Fidelity } from '../src/components/live/broadcast/fidelity';
import { framingOf } from '../src/components/live/broadcast/framing';
import { hasFieldPlay } from '../src/components/live/broadcast/playScript';
import { replayAtBat } from '../src/components/live/pitchReplay';
import { castOf, playedRecords } from './helpers/playedGames';
import { lookOf } from '../src/components/live/broadcast/style';

/*
 * The 違和感メーター as a test: the ball meets the hands it goes into and out of, throws leave
 * with the arm, nobody runs faster than a body can, joints do not pop, and the cameras keep
 * the ball and who has it in the picture. `scripts/broadcast-fidelity.ts` and
 * `scripts/broadcast-framing.ts` print the same over more games.
 */

// The players as the viewer shows them: who each figure is, and how each of them moves.
const PLAYED = playedRecords(4, 11);

const measured: Fidelity[] = [];
for (const played of PLAYED) {
  const game = played.game;
  const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
  for (const frame of game.frames) {
    if (!hasFieldPlay(frame)) continue;
    const side = frame.index % 2 ? 'L' : 'R';
    const throws = frame.index % 3 ? 'R' : 'L';
    const script = fittedScript(game.gameId, frame, side, fence, {
      battingHome: frame.battingTeam === game.homeKey,
      throws,
      cast: castOf(played, frame),
    });
    const env: SceneEnv = {
      batterSide: side,
      throws,
      ballGround: null,
      batted: Boolean(frame.ball),
      bunt: frame.result === 'SH' || /バント/.test(frame.desc),
    };
    measured.push(measurePlay(script, env));
  }
}

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

test('the ball meets the glove it goes into and the hand it leaves', () => {
  assert.ok(measured.length > 100, `plays ${measured.length}`);
  for (const kind of ['catch', 'release', 'handoff'] as const) {
    const gaps = measured.flatMap((play) =>
      play.contacts.filter((contact) => contact.kind === kind).map((contact) => contact.gap),
    );
    assert.ok(quantile(gaps, 0.9) < 0.05, `${kind} p90 ${quantile(gaps, 0.9)}`);
    assert.ok(Math.max(0, ...gaps) < 0.15, `${kind} max ${Math.max(...gaps)}`);
  }
  const bounces = measured.flatMap((play) =>
    play.contacts.filter((contact) => contact.kind === 'bounce').map((contact) => contact.gap),
  );
  assert.ok(Math.max(0, ...bounces) < 0.25, `bounce max ${Math.max(...bounces)}`);
});

test('the bat meets the ball, and a ball along the ground is met low', () => {
  const bats = measured.flatMap((play) => (play.bat === null ? [] : [play.bat]));
  assert.ok(bats.length > 100);
  for (const gap of bats) assert.ok(gap < 0.08, `bat ${gap} m from the ball`);
  const pickups = measured.flatMap((play) => play.pickups.map((pickup) => pickup.height));
  assert.ok(pickups.length > 40);
  assert.ok(quantile(pickups, 0.5) < 0.5, `glove at pick-ups ${quantile(pickups, 0.5)} m`);
});

test('a throw leaves the hand as the arm comes through', () => {
  const offsets = measured.flatMap((play) => play.releases.map((release) => release.offset));
  assert.ok(offsets.length > 50);
  for (const offset of offsets) assert.ok(Math.abs(offset) < 0.02, `release off by ${offset}s`);
});

test('nobody moves faster than a body can, and joints do not pop', () => {
  const fastest = Math.max(...measured.map((play) => play.fastest.speed));
  assert.ok(fastest < 11.5, `fastest ${fastest} m/s`);
  const pops = measured.reduce((sum, play) => sum + play.pops.length, 0);
  assert.ok(pops / measured.length < 0.3, `pops a play ${pops / measured.length}`);
  const ballPops = measured.reduce((sum, play) => sum + play.ballPops.length, 0);
  assert.ok(ballPops / measured.length < 0.4, `ball pops a play ${ballPops / measured.length}`);
  const skate = measured.flatMap((play) => play.skate.map((entry) => entry.speed));
  assert.ok(quantile(skate, 0.5) < 0.6, `planted foot median ${quantile(skate, 0.5)} m/s`);
});

test('the cameras keep the ball and who has it in the picture', () => {
  const viewport = { width: 960, height: 540 };
  const tally = new Map<string, { pictures: number; ballOff: number; holderOff: number }>();
  for (const played of PLAYED.slice(0, 3)) {
    const game = played.game;
    const director = new BroadcastDirector({
      gameId: game.gameId,
      fence: fenceProfile(BALLPARKS[game.homeKey as TeamKey]),
      home: [240, 240, 240],
      away: [200, 30, 40],
      homeKey: game.homeKey,
      awayKey: game.awayKey,
      look: (id) => lookOf(played.players.get(id)),
      people: played.people,
    });
    for (const frame of game.frames) {
      if (!hasFieldPlay(frame)) continue;
      const atBat = replayAtBat(game.gameId, frame, null, null);
      const timing = director.playTiming(frame, atBat.batterSide);
      if (!timing) continue;
      const end = timing.replay ? timing.replay.start + timing.replay.length : timing.seconds;
      for (let shown = 0; shown <= end; shown += 0.1) {
        const picture = director.compose(
          { kind: 'play', shown, time: shown },
          frame,
          atBat,
          viewport,
          { replays: true },
        );
        if (picture.shot === 'battery') continue;
        const framing = framingOf(picture, viewport);
        const entry = tally.get(picture.shot) ?? { pictures: 0, ballOff: 0, holderOff: 0 };
        entry.pictures += 1;
        if (framing.ballOff) entry.ballOff += 1;
        if (framing.holderOff) entry.holderOff += 1;
        tally.set(picture.shot, entry);
      }
    }
  }
  const wide = tally.get('wide')!;
  assert.ok(wide.pictures > 500);
  assert.ok(wide.ballOff / wide.pictures < 0.01, `wide ball off ${wide.ballOff}/${wide.pictures}`);
  assert.ok(wide.holderOff / wide.pictures < 0.01, `wide holder off ${wide.holderOff}`);
  for (const [shot, entry] of tally)
    assert.ok(
      entry.holderOff / entry.pictures < 0.1,
      `${shot} holder off ${entry.holderOff}/${entry.pictures}`,
    );
  const replay = tally.get('replay');
  if (replay)
    assert.ok(replay.ballOff / replay.pictures < 0.35, `replay ball off ${replay.ballOff}`);
});
