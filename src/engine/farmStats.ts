import { calcOVR } from './ratings';
import { clamp, hashSeed, seededRandom } from './random';
import type { AccumulatedStats, Player, PlayerStats, Team } from './types';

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
 * Deterministically computes realistic 二軍 (farm) official game stats for a player.
 * Uses an isolated `seededRandom(hashSeed(...))` stream so main game RNG is never touched.
 */
export function computeFarmPlayerLine(
  player: Player,
  year: number,
  teamGamesPlayed: number,
  firstTeamStats?: PlayerStats,
): FarmPlayerLine | null {
  const effectiveTeamGames = clamp(teamGamesPlayed, 0, 143);
  if (effectiveTeamGames <= 0) return null;

  const firstTeamGames = firstTeamStats?.g ?? 0;
  const isCurrentlyFarm = player.activeRoster === false;

  // Players who spent nearly the entire schedule in 一軍 have 0 farm games.
  const firstTeamShare =
    !player.isP && firstTeamStats?.type === 'bat'
      ? Math.max(
          firstTeamGames / Math.max(1, effectiveTeamGames),
          firstTeamStats.pa / (effectiveTeamGames * 3.5),
        )
      : player.isP && firstTeamStats?.type === 'pit'
        ? Math.max(
            firstTeamGames / Math.max(1, effectiveTeamGames * 0.42),
            firstTeamStats.ip3 / Math.max(1, effectiveTeamGames * 2.8),
          )
        : 0;

  if (!isCurrentlyFarm && firstTeamShare >= 0.72) return null;

  const rng = seededRandom(
    hashSeed(`farm:v1:${year}:${player.id}:${Math.floor(effectiveTeamGames / 5)}`),
  );

  // Farm schedule is ~125 games over a 143-game NPB calendar (~0.87 ratio).
  const maxFarmCalendar = Math.max(1, Math.round(effectiveTeamGames * 0.88));
  const injuryPenalty = Math.min(0.45, (player.injuryDays ?? 0) / 80);
  const availability = clamp((1 - clamp(firstTeamShare, 0, 0.92)) * (1 - injuryPenalty), 0, 1);

  if (!player.isP) {
    const playRate = 0.68 + rng() * 0.26;
    const g = Math.max(0, Math.round(maxFarmCalendar * availability * playRate));
    if (g <= 0) return null;

    const paPerG = 3.2 + rng() * 0.85;
    const pa = Math.max(g, Math.round(g * paPerG));
    const cf = Number(player.p.cf ?? 50);
    const cb = Number(player.p.cb ?? 50);
    const pw = Number(player.p.pw ?? 50);
    const dc = Number(player.p.dc ?? 50);
    const sp = Number(player.p.sp ?? 50);

    // Against farm pitching (~OVR 52 level), skill above 52 shines clearly.
    const contactScore = cf * 0.52 + cb * 0.48;
    const hotRoll = (rng() - 0.48) * 0.058;
    const walkRate = clamp(0.055 + (dc - 50) * 0.0014 + (rng() - 0.5) * 0.02, 0.03, 0.17);
    const bb = Math.round(pa * walkRate);
    const sf = Math.max(0, Math.round(pa * 0.012));
    const ab = Math.max(1, pa - bb - sf);

    const trueAvg = clamp(0.242 + (contactScore - 50) * 0.0021 + hotRoll, 0.165, 0.385);
    const h = clamp(Math.round(ab * trueAvg), 0, ab);
    const hrPerAb = clamp(
      0.012 + Math.max(0, pw - 42) * 0.00105 + (rng() - 0.45) * 0.014,
      0.002,
      0.095,
    );
    const hr = Math.min(h, Math.max(0, Math.round(ab * hrPerAb)));
    const doubles = Math.min(
      Math.max(0, h - hr),
      Math.round(h * clamp(0.16 + (pw - 48) * 0.0015, 0.1, 0.28)),
    );
    const triples = Math.min(
      Math.max(0, h - hr - doubles),
      sp >= 68 && rng() < 0.55 ? Math.max(1, Math.round((g / 45) * (sp / 80))) : 0,
    );
    const totalBases = h + doubles + triples * 2 + hr * 3;
    const avg = h / ab;
    const obp = (h + bb) / Math.max(1, ab + bb + sf);
    const slg = totalBases / ab;
    const ops = obp + slg;

    const kRate = clamp(0.21 - (contactScore - 50) * 0.0016 + (pw - 60) * 0.0007, 0.07, 0.34);
    const k = Math.round(pa * kRate);
    const rbi = Math.max(hr, Math.round(hr * 2.15 + (h - hr) * (0.28 + rng() * 0.14)));
    const sb =
      sp >= 58 ? Math.max(0, Math.round((g / 30) * ((sp - 52) / 14) * (0.6 + rng() * 0.7))) : 0;

    const ovr = calcOVR(player, player.pos);
    const youthBonus = player.age <= 24 ? 12 : player.age <= 27 ? 6 : 0;
    const isHotAppeal =
      isCurrentlyFarm &&
      pa >= 24 &&
      (ops >= 0.845 || (avg >= 0.312 && pa >= 30) || (hr >= 6 && ops >= 0.8));
    const appealLabel = isHotAppeal
      ? hr >= 7 && slg >= 0.52
        ? '二軍長打爆発'
        : avg >= 0.325
          ? '二軍安打量産'
          : '二軍猛アピール'
      : null;
    const promotionScore = Math.round(
      ovr * 0.65 + (ops - 0.7) * 95 + youthBonus + (isHotAppeal ? 14 : 0),
    );

    return {
      kind: 'bat',
      playerId: player.id,
      g,
      pa,
      ab,
      h,
      hr,
      rbi,
      sb,
      bb,
      k,
      avg,
      obp,
      slg,
      ops,
      isHotAppeal,
      appealLabel,
      promotionScore,
      compactLine: `二軍 ${g}試 ${formatRate3(avg)} ${hr}本 ${rbi}点 OPS${formatRate3(ops)}`,
    };
  }

  // Pitcher farm line
  const isStarter = player.role === '先発';
  const rawAppearances = isStarter
    ? Math.round((maxFarmCalendar / 6.2) * availability * (0.78 + rng() * 0.32))
    : Math.round(maxFarmCalendar * 0.36 * availability * (0.72 + rng() * 0.36));
  const g = Math.max(0, rawAppearances);
  if (g <= 0) return null;

  const gs = isStarter ? Math.max(1, Math.round(g * 0.88)) : 0;
  const ipPerG = isStarter ? 5.1 + rng() * 1.3 : 0.95 + rng() * 0.35;
  const ip3 = Math.max(3, Math.round(g * ipPerG * 3));
  const ip = ip3 / 3;

  const vel = Number(player.p.vel ?? 143);
  const ctrl = Number(player.p.ctrl ?? 50);
  const nobi = Number(player.p.nobi ?? 50);
  const bestPitch = (player.p.pitches ?? []).reduce(
    (best, p) => Math.max(best, (p.shr + p.brk) * 0.5),
    48,
  );
  const stuffScore = (vel - 138) * 1.45 + nobi * 0.35 + bestPitch * 0.42 + ctrl * 0.38;
  const hotRoll = (rng() - 0.48) * 0.95;

  const trueEra = clamp(3.65 - (stuffScore - 58) * 0.042 + hotRoll, 1.05, 6.45);
  const er = Math.max(0, Math.round((trueEra * ip) / 9));
  const era = ip > 0 ? (er * 9) / ip : 0;

  const bbPer9 = clamp(3.7 - (ctrl - 50) * 0.048 + (rng() - 0.5) * 0.7, 1.1, 6.5);
  const hPer9 = clamp(8.8 - (stuffScore - 55) * 0.045 + (era - 3.3) * 0.45, 5.2, 12.4);
  const kPer9 = clamp(6.8 + (stuffScore - 54) * 0.072 + (rng() - 0.45) * 1.1, 4.2, 12.8);

  const bb = Math.max(0, Math.round((bbPer9 * ip) / 9));
  const h = Math.max(0, Math.round((hPer9 * ip) / 9));
  const k = Math.max(0, Math.round((kPer9 * ip) / 9));
  const whip = ip > 0 ? (h + bb) / ip : 0;

  const decisions = isStarter ? Math.round(gs * 0.68) : Math.round(g * 0.16);
  const winShare = clamp(0.54 + (3.5 - era) * 0.11, 0.18, 0.85);
  const w = Math.max(0, Math.round(decisions * winShare));
  const l = Math.max(0, decisions - w);
  const sv =
    player.role === 'クローザー'
      ? Math.max(0, Math.round(g * clamp(0.42 + (3.2 - era) * 0.08, 0.12, 0.62)))
      : !isStarter && rng() < 0.28
        ? Math.max(0, Math.round(g * 0.08))
        : 0;

  const ovr = calcOVR(player);
  const youthBonus = player.age <= 24 ? 12 : player.age <= 27 ? 6 : 0;
  const minIp3 = isStarter ? 36 : 18;
  const isHotAppeal =
    isCurrentlyFarm &&
    ip3 >= minIp3 &&
    (era <= 2.35 || (era <= 2.75 && k >= Math.round(ip * 0.98)));
  const appealLabel = isHotAppeal
    ? k >= Math.round(ip * 1.05)
      ? '二軍奪三振無双'
      : era <= 1.85
        ? '二軍防御率1点台'
        : '二軍好投アピール'
    : null;
  const promotionScore = Math.round(
    ovr * 0.65 + (3.6 - era) * 12 + youthBonus + (isHotAppeal ? 14 : 0),
  );

  return {
    kind: 'pit',
    playerId: player.id,
    g,
    gs,
    w,
    l,
    sv,
    ip3,
    ipDisplay: formatIp3(ip3),
    er,
    h,
    bb,
    k,
    era,
    whip,
    isHotAppeal,
    appealLabel,
    promotionScore,
    compactLine: isStarter
      ? `二軍 ${g}登 ${w}勝${l}敗 防${era.toFixed(2)} ${k}奪三振`
      : `二軍 ${g}登 ${w}勝${sv > 0 ? `${sv}S ` : ''}防${era.toFixed(2)} WHIP${whip.toFixed(2)}`,
  };
}

export interface FarmPromotionCandidate {
  player: Player;
  line: FarmPlayerLine;
}

/** Returns top farm standouts (inactive roster players with strong 二軍 numbers) for manager recommendations. */
export function selectFarmPromotionCandidates(
  team: Team,
  year: number,
  teamGamesPlayed: number,
  firstTeamStats: AccumulatedStats,
  limit = 3,
): FarmPromotionCandidate[] {
  if (teamGamesPlayed < 8) return [];
  const inactive = [...team.pitchers, ...team.fielders].filter(
    (p) => p.activeRoster === false && (p.injuryDays ?? 0) === 0,
  );
  const scored: FarmPromotionCandidate[] = [];
  for (const player of inactive) {
    const line = computeFarmPlayerLine(player, year, teamGamesPlayed, firstTeamStats[player.id]);
    if (!line) continue;
    scored.push({ player, line });
  }
  return scored
    .sort((a, b) => {
      if (a.line.isHotAppeal !== b.line.isHotAppeal) return a.line.isHotAppeal ? -1 : 1;
      return b.line.promotionScore - a.line.promotionScore;
    })
    .slice(0, limit);
}
