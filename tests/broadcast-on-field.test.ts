import assert from 'node:assert/strict';
import test from 'node:test';

import { peopleOnField } from '../src/components/live/broadcast/onField';
import { planRunners } from '../src/components/live/broadcast/playScript';
import { playedRecords } from './helpers/playedGames';

/*
 * Who is who in each play (onField.ts): the fielders by position and the runners on base,
 * from the box score and the play log, checked against the engine's own record of the game.
 */

const played = playedRecords(20, 7);

test('every play has its nine fielders, one player at each position, all of the fielding side', () => {
  for (const { log, box, game } of played) {
    const people = peopleOnField(log, game, box);
    assert.equal(people.length, game.frames.length);
    people.forEach((play, index) => {
      const frame = game.frames[index]!;
      const ids = Object.values(play.fielders);
      assert.equal(ids.length, 9, `${log.gameId}#${index}`);
      assert.equal(new Set(ids).size, 9, `${log.gameId}#${index} has a player twice`);
      assert.equal(play.fielders.投手, frame.pitcherId);
      const fielding = new Set(
        box.batterLines
          .filter((line) => line.teamKey !== frame.battingTeam)
          .map((line) => line.playerId),
      );
      for (const [slot, id] of Object.entries(play.fielders))
        if (slot !== '投手') assert.ok(fielding.has(id!), `${slot} ${id} is not on the side`);
    });
  }
});

test('the runners are known on every base the record has taken, and nowhere else', () => {
  let followed = 0;
  for (const { log, box, game } of played) {
    peopleOnField(log, game, box).forEach((play, index) => {
      const frame = game.frames[index]!;
      const batting = new Set(
        box.batterLines
          .filter((line) => line.teamKey === frame.battingTeam)
          .map((line) => line.playerId),
      );
      play.runners.forEach((id, base) => {
        assert.equal(id !== null, frame.basesBefore[base], `${log.gameId}#${index} base ${base}`);
        if (id) {
          assert.ok(batting.has(id));
          followed += 1;
        }
      });
      assert.equal(new Set(play.runners.filter(Boolean)).size, play.runners.filter(Boolean).length);
    });
  }
  assert.ok(followed > 200);
});

test('the runners who score and the fielders charged with errors are the ones the engine had', () => {
  let scored = 0;
  let errors = 0;
  for (const { log, box, game, state } of played) {
    const people = peopleOnField(log, game, box);
    state.atBatLog.forEach((entry, index) => {
      const frame = game.frames[index]!;
      const play = people[index]!;
      assert.equal(frame.batterId, entry.batterId);
      const truth = (entry.runsScored ?? []).map((run) => run.runnerId).sort();
      if (truth.length) {
        const ours = planRunners(frame)
          .plans.filter((plan) => plan.to === 4)
          .map((plan) => (plan.from === 0 ? frame.batterId : play.runners[plan.from - 1]))
          .sort();
        assert.deepEqual(ours, truth, `${log.gameId}#${index} ${entry.desc}`);
        scored += truth.length;
      }
      if (entry.errorFielderId) {
        const slot = (entry.fielderPosition ?? frame.fieldingSlot) as keyof typeof play.fielders;
        assert.equal(play.fielders[slot], entry.errorFielderId, `${log.gameId}#${index}`);
        errors += 1;
      }
    });
  }
  assert.ok(scored > 100 && errors > 10);
});

test('a pinch runner takes the base, and a substitute fielder the position', () => {
  let runners = 0;
  let fielders = 0;
  for (const { log, box, game } of played) {
    const people = peopleOnField(log, game, box);
    let index = 0;
    for (const half of log.halves)
      for (const event of half.events) {
        if ('play' in event) {
          index += 1;
          continue;
        }
        const { decision } = event;
        const line = box.batterLines.find(
          (candidate) =>
            candidate.name === decision.playerName && candidate.teamKey === decision.teamKey,
        );
        const next = people[index];
        if (!line || !next) continue;
        if (decision.type === 'pinchRunner') {
          assert.ok(next.runners.includes(line.playerId), `${log.gameId} 代走 ${line.name}`);
          runners += 1;
        }
        if (decision.type === 'defensiveSub' && line.position && line.position !== 'DH') {
          assert.equal(
            next.fielders[line.position],
            line.playerId,
            `${log.gameId} 守備 ${line.name}`,
          );
          fielders += 1;
        }
      }
  }
  assert.ok(runners >= 1 && fielders >= 10);
});

test('without a box score only the pitcher is known, and the runners who came up to bat', () => {
  const { log, game } = played[0]!;
  const people = peopleOnField(log, game, null);
  people.forEach((play, index) => {
    assert.deepEqual(Object.keys(play.fielders), game.frames[index]!.pitcherId ? ['投手'] : []);
  });
  assert.ok(people.some((play) => play.runners.some(Boolean)));
});
