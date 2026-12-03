import { CENTRAL, PACIFIC, PLAYER_DEVELOPMENT_BALANCE } from '../data';
import { hashSeed, seededRandom } from './random';
import { playerCeilingOVR } from './teamAnalysis';
import type { AccumulatedStats, GrowthChange, Player, PlayerParams, TeamKey, Teams } from './types';

export interface BreakthroughEventRecord {
  playerId: string;
  playerName: string;
  teamKey: TeamKey;
  isPitcher: boolean;
  age: number;
  oldCeilingOvr: number;
  newCeilingOvr: number;
  changes: GrowthChange[];
  summary: string;
}

const PARAM_LABELS: Partial<Record<keyof PlayerParams, string>> = {
  vel: '球速',
  ctrl: '制球',
  stam: 'スタミナ',
  nobi: '球威',
  fld: '守備',
  cf: '対右ミート',
  cb: '対左ミート',
  pw: 'パワー',
  dc: '選球眼',
  sp: '走力',
  df: '守備力',
  arm: '肩力',
};

/**
 * Young/mid-career players (aged 20..27) with modest initial ceilings (< 77) who logged
 * real reps have a ~5% annual chance to experience a dramatic "大覚醒（ブレイクスルー）",
 * lifting both their potential ceiling (`pot` +8..+14) and current ability (`p` +4..+7).
 * Uses `seededRandom(hashSeed(...))` so main RNG stream is completely untouched.
 */
export function applyPlayingTimeBreakthroughs(
  teams: Teams,
  seasonStats: AccumulatedStats,
  year: number,
): { teams: Teams; breakthroughs: BreakthroughEventRecord[] } {
  const nextTeams: Teams = { ...teams };
  const breakthroughs: BreakthroughEventRecord[] = [];
  const maxRating = PLAYER_DEVELOPMENT_BALANCE.annualRandomVariation.maximumRating;
  const eliteCap = PLAYER_DEVELOPMENT_BALANCE.potentialCeiling.elite;

  for (const teamKey of [...CENTRAL, ...PACIFIC]) {
    const team = nextTeams[teamKey];
    let teamChanged = false;

    const processPlayer = (player: Player): Player => {
      if (player.age < 20 || player.age > 27) return player;
      const oldCeiling = playerCeilingOVR(player);
      if (oldCeiling >= 77) return player;

      const stat = seasonStats[player.id];
      const topTeamReps =
        stat?.type === 'pit' ? stat.ip3 >= 18 : stat?.type === 'bat' ? stat.pa >= 24 : false;
      const farmEligible = player.age <= 25;
      if (!topTeamReps && !farmEligible) return player;

      const rng = seededRandom(hashSeed(`breakthrough-v1:${year}:${teamKey}:${player.id}`));
      const triggerChance = topTeamReps ? 0.055 : 0.032;
      if (rng() >= triggerChance) return player;

      const pool: Array<Exclude<keyof PlayerParams, 'pitches'>> = player.isP
        ? ['vel', 'ctrl', 'stam', 'nobi']
        : ['cf', 'cb', 'pw', 'dc', 'sp', 'df'];
      const chosen = [...pool].sort(() => rng() - 0.5).slice(0, 2 + (rng() < 0.45 ? 1 : 0));

      const nextP = { ...player.p };
      const nextPot = { ...player.pot };
      const changes: GrowthChange[] = [];

      for (const param of chosen) {
        const oldVal = Number(nextP[param] ?? 45);
        const oldPot = Number(nextPot[param] ?? oldVal);
        const potGain = 8 + Math.floor(rng() * 7); // +8..+14
        const pGain = 4 + Math.floor(rng() * 4); // +4..+7
        const updatedPot = Math.min(eliteCap, Math.max(oldVal + pGain, oldPot + potGain));
        const updatedVal = Math.min(maxRating, updatedPot, oldVal + pGain);
        nextPot[param] = updatedPot;
        nextP[param] = updatedVal;
        if (updatedVal > oldVal) {
          changes.push({
            param,
            before: oldVal,
            after: updatedVal,
            diff: updatedVal - oldVal,
          });
        }
      }

      if (!changes.length) return player;
      const upgraded: Player = {
        ...player,
        p: nextP,
        pot: nextPot,
        awakeCount: (player.awakeCount ?? 0) + 1,
        growthLog: [
          ...(player.growthLog ?? []),
          {
            year,
            type: 'awakening',
            isBreakthrough: true,
            changes,
            events: changes.map((c) => ({ param: c.param, boost: c.diff })),
          },
        ],
      };
      const newCeiling = Math.max(oldCeiling + 3, playerCeilingOVR(upgraded));
      const boostedText = changes
        .map((c) => `${PARAM_LABELS[c.param] ?? c.param}+${c.diff}`)
        .join('・');
      breakthroughs.push({
        playerId: player.id,
        playerName: player.name,
        teamKey,
        isPitcher: player.isP,
        age: player.age,
        oldCeilingOvr: oldCeiling,
        newCeilingOvr: newCeiling,
        changes,
        summary: `実戦と鍛錬が劇的に噛み合い大覚醒！（${boostedText}／潜在上限 ${oldCeiling}→${newCeiling}）`,
      });
      teamChanged = true;
      return upgraded;
    };

    const pitchers = team.pitchers.map(processPlayer);
    const fielders = team.fielders.map(processPlayer);
    if (teamChanged) {
      nextTeams[teamKey] = { ...team, pitchers, fielders };
    }
  }

  return { teams: nextTeams, breakthroughs };
}
