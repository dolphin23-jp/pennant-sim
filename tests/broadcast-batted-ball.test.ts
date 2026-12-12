import assert from 'node:assert/strict';
import test from 'node:test';

import { BALLPARKS } from '../src/data/ballparks';
import type { TeamKey } from '../src/engine';
import { withRandomSource } from '../src/engine/random';
import { battedBall, kindOf } from '../src/components/live/broadcast/battedBall';
import { fittedScript } from '../src/components/live/broadcast/director';
import { fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { statRows } from '../src/components/live/broadcast/overlay';
import { hasFieldPlay } from '../src/components/live/broadcast/playScript';
import { playedGames } from './helpers/playedGames';

/*
 * The broadcast's numbers on a batted ball (打球速度, 打球角度, 飛距離, 滞空時間) are read off
 * the ball it flies: they look like a real ball's, they are the same every time, and working
 * them out never draws from the game's own dice.
 */

const GAMES = playedGames(4, 11);

const batted = GAMES.flatMap((game) => {
  const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
  return game.frames
    .filter((frame) => hasFieldPlay(frame) && frame.ball && !/バント/.test(frame.desc))
    .filter((frame) => frame.result !== 'SH')
    .map((frame) => {
      const make = () =>
        fittedScript(game.gameId, frame, frame.index % 2 ? 'L' : 'R', fence, {
          battingHome: frame.battingTeam === game.homeKey,
          throws: 'R',
        });
      return { frame, make };
    });
});

test('batted balls read like real ones', () => {
  assert.ok(batted.length > 100);
  for (const { frame, make } of batted) {
    const ball = battedBall(make());
    assert.ok(ball, `${frame.desc}: no numbers`);
    assert.ok(ball.exitKmh > 40 && ball.exitKmh < 195, `${frame.desc}: ${ball.exitKmh} km/h`);
    assert.ok(ball.launch > -45 && ball.launch < 89, `${frame.desc}: ${ball.launch}°`);
    assert.equal(ball.kind, kindOf(ball.launch));
    if (frame.result === 'HR') {
      assert.ok(ball.exitKmh > 145, `home run off the bat at ${ball.exitKmh}`);
      assert.ok(ball.launch > 18 && ball.launch < 45, `home run at ${ball.launch}°`);
      assert.ok(ball.carry !== null && ball.carry > 95 && ball.carry < 160, `${ball.carry} m`);
      assert.ok(ball.hang !== null && ball.hang > 3 && ball.hang < 7.5);
    }
    if (frame.result === 'GO' || frame.result === 'DP') {
      assert.equal(ball.kind, 'grounder', `${frame.desc} at ${ball.launch}°`);
      assert.equal(ball.carry, null);
    }
    if (ball.carry !== null) assert.ok(ball.carry < 170);
    if (ball.apex !== null) assert.ok(ball.apex > 0 && ball.apex < 70, `apex ${ball.apex}`);
    const rows = statRows(ball);
    assert.ok(rows.length >= 2 && rows.length <= 4);
    for (const row of rows) assert.match(row.value, /^-?\d+(\.\d)?$/);
  }
});

test('the same play reads the same, and never touches the game dice', () => {
  const sample = batted.filter((_, index) => index % 7 === 0);
  const first = sample.map(({ make }) => battedBall(make()));
  // Any draw from the game's own stream would throw here.
  const again = withRandomSource(
    () => {
      throw new Error('the broadcast drew from the game dice');
    },
    () => sample.map(({ make }) => battedBall(make())),
  );
  assert.deepEqual(again, first);
});
