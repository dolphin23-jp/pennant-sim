import assert from 'node:assert/strict';
import test from 'node:test';

import type { AtBatResult, TeamKey } from '../src/engine';
import {
  SHOWER_PERCENT,
  cycleProgress,
  homeRunLift,
  parkLight,
  parkSky,
  reliefAt,
  showerFalls,
  stableHash,
  startsInDaylight,
} from '../src/components/live/liveStage';
import type { LiveFrame, LiveGame } from '../src/components/live/liveTimeline';

/** Only the fields the stage reads; the rest of a frame does not matter here. */
function frame(
  index: number,
  battingTeam: string,
  batterId: string,
  result: AtBatResult,
  pitcher: string,
  pitcherId?: string,
): LiveFrame {
  return {
    index,
    battingTeam: battingTeam as TeamKey,
    batterId,
    batter: batterId,
    result,
    pitcher,
    ...(pitcherId ? { pitcherId } : {}),
  } as LiveFrame;
}

function game(frames: LiveFrame[]): LiveGame {
  return {
    gameId: 'g1',
    awayKey: 'A' as TeamKey,
    homeKey: 'H' as TeamKey,
    innings: 9,
    frames,
    final: { away: 0, home: 0 },
  };
}

test('cycle progress starts at two kinds and counts only the batter in question', () => {
  const frames = [
    frame(0, 'A', 'b1', '1B', 'p'),
    frame(1, 'A', 'b2', 'HR', 'p'),
    frame(2, 'A', 'b1', 'GO', 'p'),
  ];
  assert.equal(cycleProgress(frames, 'b1').stage, null);
  frames.push(frame(3, 'A', 'b1', '1B', 'p'));
  assert.equal(cycleProgress(frames, 'b1').stage, null, 'a second single is not a second kind');
  frames.push(frame(4, 'A', 'b1', '2B', 'p'));
  const watch = cycleProgress(frames, 'b1');
  assert.equal(watch.stage, 'watch');
  assert.deepEqual(watch.have, [true, true, false, false]);
  assert.deepEqual(watch.missing, ['3B', 'HR']);
  frames.push(frame(5, 'A', 'b1', 'HR', 'p'));
  const reach = cycleProgress(frames, 'b1');
  assert.equal(reach.stage, 'reach');
  assert.deepEqual(reach.missing, ['3B']);
  frames.push(frame(6, 'A', 'b1', '3B', 'p'));
  const done = cycleProgress(frames, 'b1');
  assert.equal(done.stage, 'done');
  assert.deepEqual(done.missing, []);
});

test('a reliever is the pitcher who differs from the side’s previous play', () => {
  const live = game([
    frame(0, 'A', 'a1', 'K', '先発H', 'h-sp'),
    frame(1, 'H', 'h1', 'GO', '先発A', 'a-sp'),
    frame(2, 'A', 'a2', 'FO', '先発H', 'h-sp'),
    frame(3, 'H', 'h2', '1B', '先発A', 'a-sp'),
    frame(4, 'A', 'a3', 'GO', '救援H', 'h-rp'),
    frame(5, 'A', 'a4', 'GO', '救援H', 'h-rp'),
    // Logs from before ids were kept compare by name.
    frame(6, 'H', 'h3', 'K', '救援A'),
  ]);
  assert.equal(reliefAt(live, 0), null, 'the first pitcher of a side is no change');
  assert.equal(reliefAt(live, 1), null);
  assert.equal(reliefAt(live, 2), null);
  assert.deepEqual(reliefAt(live, 4), { name: '救援H' });
  assert.equal(reliefAt(live, 5), null);
  assert.deepEqual(reliefAt(live, 6), { name: '救援A' });
  assert.equal(reliefAt(live, 99), null);
});

test('the sky: weekends start in daylight, turn to dusk from the 7th and night from the 9th', () => {
  assert.equal(parkSky('dome'), 'indoor');
  assert.equal(parkSky('glassRoof'), 'glass');
  assert.equal(parkSky('classicTurf'), 'open');
  assert.equal(parkSky('coastalNight'), 'open');
  // 2026-04-04 is a Saturday, 2026-04-05 a Sunday, 2026-04-07 a Tuesday.
  assert.equal(startsInDaylight('2026-04-04'), true);
  assert.equal(startsInDaylight('2026-04-05'), true);
  assert.equal(startsInDaylight('2026-04-07'), false);
  assert.equal(startsInDaylight('2026-04-07', 1), true, 'the first of a double-header');
  assert.equal(startsInDaylight('2026-04-07', 2), false);
  assert.equal(parkLight('classicTurf', true, 1), 'day');
  assert.equal(parkLight('classicTurf', true, 6), 'day');
  assert.equal(parkLight('classicTurf', true, 7), 'dusk');
  assert.equal(parkLight('classicTurf', true, 8), 'dusk');
  assert.equal(parkLight('classicTurf', true, 9), 'night');
  assert.equal(parkLight('glassRoof', true, 12), 'night');
  assert.equal(parkLight('coastalNight', false, 1), 'night');
  assert.equal(parkLight('dome', true, 3), null, 'a closed dome keeps its own light');
});

test('a shower falls only on open parks in June and July, on about one game in seven', () => {
  assert.equal(showerFalls('dome', '2026-06-10', 'x'), false);
  assert.equal(showerFalls('glassRoof', '2026-06-10', 'x'), false);
  let wet = 0;
  const total = 2000;
  for (let index = 0; index < total; index++) {
    const id = `2026-06-10-g${index}`;
    if (showerFalls('classicTurf', '2026-06-10', id)) wet++;
    assert.equal(showerFalls('classicTurf', '2026-05-31', id), false);
    assert.equal(showerFalls('classicTurf', '2026-08-01', id), false);
    // The same game always looks the same.
    assert.equal(
      showerFalls('coastalNight', '2026-07-01', id),
      showerFalls('coastalNight', '2026-07-01', id),
    );
  }
  const share = (wet / total) * 100;
  assert.ok(Math.abs(share - SHOWER_PERCENT) < 3, `share ${share}`);
});

test('home run arcs vary in height within their range and are stable', () => {
  const lifts = new Set<number>();
  for (let index = 0; index < 200; index++) {
    const lift = homeRunLift('game', index);
    assert.ok(lift >= 26 && lift <= 42, `lift ${lift}`);
    assert.equal(lift, homeRunLift('game', index));
    lifts.add(lift);
  }
  assert.ok(lifts.size > 10);
  assert.equal(stableHash(''), 0x811c9dc5);
  assert.notEqual(stableHash('a'), stableHash('b'));
});
