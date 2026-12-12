import type { BatterLine, GameBoxScore, GamePlayLog, PlayLogDecision } from '../../../engine';
import type { LiveGame } from '../liveTimeline';
import { isFieldSlot, type FieldSlot } from './fieldGeometry';
import { planRunners } from './playScript';

/*
 * Who is who in each play. The play log names the batter and the pitcher but not the
 * fielders behind the pitcher or the runners on base; the box score has each side's
 * starters by position and every substitute (代打, 代走, 守備) under the slot they came in
 * for, and the play log says when each substitute came in. Put together, every play gets
 * its fielders by position, and the runners are followed round the bases play by play (as
 * the broadcast's own base running moves them: planRunners). Whoever cannot be told stays
 * unknown, and the broadcast falls back to a figure of the team and the position.
 */

export interface PlayPeople {
  /** The fielding side's players by position (the pitcher from the play). */
  fielders: Partial<Record<FieldSlot, string>>;
  /** Who is on first, second and third as the play begins (null: nobody, or not known). */
  runners: [string | null, string | null, string | null];
}

type Side = 'home' | 'away';

const SUBSTITUTION: Record<string, BatterLine['substitution']> = {
  pinchHitter: 'PH',
  pinchRunner: 'PR',
  defensiveSub: 'DEF',
};

/** Each play's people, aligned with `game.frames` (built from the same log). Without a
 * box score only the pitchers are known (and the runners who reached as batters). */
export function peopleOnField(
  log: GamePlayLog,
  game: Pick<LiveGame, 'frames'>,
  box: Pick<GameBoxScore, 'batterLines'> | null,
): PlayPeople[] {
  const lines = box?.batterLines ?? [];
  const sideOf = (team: string): Side => (team === log.homeKey ? 'home' : 'away');
  const order = new Map(lines.map((line) => [line.playerId, line.battingOrder]));
  const alignment: Record<Side, Map<FieldSlot, string>> = { home: new Map(), away: new Map() };
  const take = (side: Side, line: BatterLine) => {
    if (!isFieldSlot(line.position ?? undefined)) return;
    alignment[side].set(line.position as FieldSlot, line.playerId);
  };
  for (const line of lines) if (!line.substitution) take(sideOf(line.teamKey), line);

  // Substitutes by team and name, taken in the order the box score lists them.
  const unused = lines.filter((line) => line.substitution);
  const substitute = (decision: PlayLogDecision): BatterLine | null => {
    const kind = SUBSTITUTION[decision.type];
    const fits = (line: BatterLine) =>
      line.teamKey === decision.teamKey && line.name === decision.playerName;
    const index = unused.findIndex((line) => fits(line) && line.substitution === kind);
    const found = index >= 0 ? index : unused.findIndex(fits);
    return found >= 0 ? unused.splice(found, 1)[0]! : null;
  };
  // A pinch hitter or runner who stays in takes the field when the side next does.
  const pending: Record<Side, BatterLine[]> = { home: [], away: [] };

  const people: PlayPeople[] = [];
  let index = 0;
  for (const half of log.halves) {
    const fielding: Side = half.isBot ? 'away' : 'home';
    for (const line of pending[fielding]) take(fielding, line);
    pending[fielding] = [];
    let bases: Array<string | null> = [null, null, null];
    for (const event of half.events) {
      if ('decision' in event) {
        const { decision } = event;
        if (!SUBSTITUTION[decision.type]) continue;
        const line = substitute(decision);
        if (!line) continue;
        if (decision.type === 'defensiveSub') take(sideOf(decision.teamKey), line);
        else {
          pending[sideOf(decision.teamKey)].push(line);
          // A pinch runner takes the base of the player whose turn in the order is theirs.
          if (decision.type === 'pinchRunner') {
            const base = bases.findIndex(
              (id) => id !== null && order.get(id) === line.battingOrder,
            );
            if (base >= 0) bases[base] = line.playerId;
          }
        }
        continue;
      }
      const frame = game.frames[index];
      index += 1;
      if (!frame) continue;
      // The record says which bases are taken: a base it has empty is empty.
      const runners = bases.map((id, base) => (frame.basesBefore[base] ? id : null)) as [
        string | null,
        string | null,
        string | null,
      ];
      const fielders: PlayPeople['fielders'] = Object.fromEntries(alignment[fielding]);
      if (frame.pitcherId) fielders.投手 = frame.pitcherId;
      people.push({ fielders, runners });
      // Round the bases as the broadcast runs them.
      const after: Array<string | null> = [null, null, null];
      if (frame.outs < 3)
        for (const plan of planRunners(frame).plans) {
          if (plan.lost || plan.to === null || plan.to < 1 || plan.to > 3) continue;
          after[plan.to - 1] = plan.from === 0 ? frame.batterId : runners[plan.from - 1]!;
        }
      bases = after;
    }
  }
  return people;
}
