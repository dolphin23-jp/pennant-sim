// The 二軍成績 the squad screens show, read from the season's farm games.
import type { FarmLine, FarmStats } from './farmLeague';
import { calcOVR } from './ratings';
import type { Player, Team } from './types';

export interface FarmBatterLine {
  kind: 'bat';
  playerId: string;
  g: number;
  pa: number;
  ab: number;
  h: number;
  hr: number;
  rbi: number;
  sb: number;
  bb: number;
  k: number;
  avg: number;
  obp: number;
  slg: number;
  ops: number;
  isHotAppeal: boolean;
  appealLabel: string | null;
  promotionScore: number;
  compactLine: string;
}

export interface FarmPitcherLine {
  kind: 'pit';
  playerId: string;
  g: number;
  gs: number;
  w: number;
  l: number;
  sv: number;
  ip3: number;
  ipDisplay: string;
  er: number;
  h: number;
  bb: number;
  k: number;
  era: number;
  whip: number;
  isHotAppeal: boolean;
  appealLabel: string | null;
  promotionScore: number;
  compactLine: string;
}

export type FarmPlayerLine = FarmBatterLine | FarmPitcherLine;

const formatRate3 = (v: number): string => v.toFixed(3).replace(/^0/, '');

function formatIp3(ip3: number): string {
  const whole = Math.floor(ip3 / 3);
  const rem = ip3 % 3;
  return rem === 0 ? `${whole}.0` : `${whole}.${rem}`;
}

/**
 * A player's 二軍成績 this season, from the farm games played (engine/farmLeague.ts), with
 * the appeal and 昇格スコア the squad screens show. Null for a player with no farm games.
 */
export function farmPlayerLine(player: Player, line: FarmLine | undefined): FarmPlayerLine | null {
  if (!line || line.g <= 0) return null;
  const isCurrentlyFarm = player.activeRoster === false;
  const youthBonus = player.age <= 24 ? 12 : player.age <= 27 ? 6 : 0;
  if (line.type === 'bat') {
    if (player.isP) return null;
    const ab = line.ab;
    const avg = ab > 0 ? line.h / ab : 0;
    const obp = (line.h + line.bb + line.hbp) / Math.max(1, ab + line.bb + line.hbp + line.sf);
    const slg = ab > 0 ? (line.h + line.d + line.t * 2 + line.hr * 3) / ab : 0;
    const ops = obp + slg;
    const isHotAppeal =
      isCurrentlyFarm &&
      line.pa >= 40 &&
      (ops >= 0.86 || (avg >= 0.315 && line.pa >= 50) || (line.hr >= 6 && ops >= 0.8));
    const appealLabel = isHotAppeal
      ? line.hr >= 7 && slg >= 0.52
        ? '二軍長打爆発'
        : avg >= 0.325
          ? '二軍安打量産'
          : '二軍猛アピール'
      : null;
    const promotionScore = Math.round(
      calcOVR(player, player.pos) * 0.65 +
        (line.pa >= 20 ? (ops - 0.7) * 95 : 0) +
        youthBonus +
        (isHotAppeal ? 14 : 0),
    );
    return {
      kind: 'bat',
      playerId: player.id,
      g: line.g,
      pa: line.pa,
      ab,
      h: line.h,
      hr: line.hr,
      rbi: line.rbi,
      sb: line.sb,
      bb: line.bb,
      k: line.k,
      avg,
      obp,
      slg,
      ops,
      isHotAppeal,
      appealLabel,
      promotionScore,
      compactLine: `二軍 ${line.g}試 ${formatRate3(avg)} ${line.hr}本 ${line.rbi}点 OPS${formatRate3(ops)}`,
    };
  }
  if (!player.isP) return null;
  const ip = line.ip3 / 3;
  const era = line.ip3 > 0 ? (line.er * 27) / line.ip3 : 0;
  const whip = ip > 0 ? (line.h + line.bb) / ip : 0;
  const isStarter = line.gs * 2 >= line.g;
  const isHotAppeal =
    isCurrentlyFarm &&
    line.ip3 >= (isStarter ? 45 : 24) &&
    (era <= 2.2 || (era <= 2.7 && line.k >= Math.round(ip)));
  const appealLabel = isHotAppeal
    ? line.k >= Math.round(ip * 1.05)
      ? '二軍奪三振無双'
      : era <= 1.85
        ? '二軍防御率1点台'
        : '二軍好投アピール'
    : null;
  const promotionScore = Math.round(
    calcOVR(player) * 0.65 +
      (line.ip3 >= 15 ? (3.6 - era) * 12 : 0) +
      youthBonus +
      (isHotAppeal ? 14 : 0),
  );
  return {
    kind: 'pit',
    playerId: player.id,
    g: line.g,
    gs: line.gs,
    w: line.w,
    l: line.l,
    sv: line.sv,
    ip3: line.ip3,
    ipDisplay: formatIp3(line.ip3),
    er: line.er,
    h: line.h,
    bb: line.bb,
    k: line.k,
    era,
    whip,
    isHotAppeal,
    appealLabel,
    promotionScore,
    compactLine: isStarter
      ? `二軍 ${line.g}登 ${line.w}勝${line.l}敗 防${era.toFixed(2)} ${line.k}奪三振`
      : `二軍 ${line.g}登 ${line.w}勝${line.sv > 0 ? `${line.sv}S ` : ''}防${era.toFixed(2)} WHIP${whip.toFixed(2)}`,
  };
}

export interface FarmPromotionCandidate {
  player: Player;
  line: FarmPlayerLine;
}

/** The farm's standouts (healthy players in the farm with the best 二軍成績), for the
 * manager's recommendations. */
export function selectFarmPromotionCandidates(
  team: Team,
  farmStats: FarmStats,
  limit = 3,
): FarmPromotionCandidate[] {
  const scored: FarmPromotionCandidate[] = [];
  for (const player of [...team.pitchers, ...team.fielders]) {
    if (player.activeRoster !== false || (player.injuryDays ?? 0) > 0) continue;
    const line = farmPlayerLine(player, farmStats[player.id]);
    if (line) scored.push({ player, line });
  }
  return scored
    .sort((a, b) => {
      if (a.line.isHotAppeal !== b.line.isHotAppeal) return a.line.isHotAppeal ? -1 : 1;
      return b.line.promotionScore - a.line.promotionScore;
    })
    .slice(0, limit);
}
