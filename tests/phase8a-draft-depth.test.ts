// 8a: 二軍の構成. A CPU club's draft weighed only its starter's need at a position, which a
// draftee seldom fills at once, so the same position was taken year after year (a farm of
// 19 fielders with 14 中堅手). A position already deep now weighs against another pick
// from the second round on.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  configureRandom,
  cpuDraftPick,
  generateBatter,
  initTeams,
  resetRandom,
  type FieldPosition,
  type Player,
  type Teams,
} from '../src/engine';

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

/** The same prospect at two positions: only the crowd at each can tell them apart. */
function twins(): [Player, Player] {
  const base = generateBatter('tigers', 22, '遊撃手', 0.6);
  const at = (pos: FieldPosition, id: string): Player => ({ ...base, id, pos, positions: [] });
  return [at('中堅手', 'twin-cf'), at('遊撃手', 'twin-ss')];
}

/** The league, with nine of the club's fielders moved to `crowded`. */
function crowd(teams: Teams, crowded: FieldPosition): Teams {
  const team = teams.tigers;
  let moved = 0;
  const fielders = team.fielders.map((player) => {
    if (moved >= 9 || player.pos === crowded || player.pos === '捕手') return player;
    moved += 1;
    return { ...player, pos: crowded };
  });
  return { ...teams, tigers: { ...team, fielders } };
}

test('a crowded position gives way to another of the same talent', () => {
  configureRandom(mulberry32(8601), () => Date.UTC(2026, 0, 1));
  try {
    const league = initTeams();
    const prospects = twins();
    // From the second round: the first takes the best talent wherever he plays.
    for (const round of [2, 4]) {
      const deepInCenter = crowd(league, '中堅手');
      assert.equal(
        cpuDraftPick(deepInCenter.tigers, prospects, { teams: deepInCenter, round })?.id,
        'twin-ss',
        `round ${round}: 中堅手 is crowded`,
      );
      const deepAtShort = crowd(league, '遊撃手');
      assert.equal(
        cpuDraftPick(deepAtShort.tigers, prospects, { teams: deepAtShort, round })?.id,
        'twin-cf',
        `round ${round}: 遊撃手 is crowded`,
      );
    }
  } finally {
    resetRandom();
  }
});
